/**
 * 飞书 Webhook 处理器（接收消息）
 */
import { enqueueFeishuMessage } from '../core/feishuMessageQueue.js';
import { logger } from '../utils/logger.js';

/** 接收飞书事件，并把需要处理的消息放入队列。 */
export const handleWebhook = async (req, res, next) => {
  try {
    const body = req.body;

    // 1. 处理飞书首次配置回调时的 URL 验证 (challenge)
    if (body.type === 'url_verification') {
      logger.info('[Feishu] 收到 URL 验证请求，返回 challenge');
      return res.json({ challenge: body.challenge });
    }

    // 2. 验签 (如果飞书后台开启了加密，这里需要解密，此处假设未开启或已解密)
    // 生产环境务必加上验签逻辑，防止伪造请求

    // 3. 提取核心事件数据
    const header = body.header;
    const event = body.event;
    
    if (!header || !event) {
      return res.status(400).json({ error: 'Invalid event structure' });
    }

    const eventType = header.event_type;
    const eventId = header.event_id;

    // 4. 只处理“接收消息”事件 (im.message.receive_v1)
    if (eventType === 'im.message.receive_v1') {
      const message = event.message;
      const sender = event.sender;

      // 仅处理文本消息 (如果是卡片交互回调，event_type 会是 card.action.trigger)
      if (message.message_type === 'text') {
        const textContent = JSON.parse(message.content).text;
        const chatId = message.chat_id; // 用于回复消息的 ID
        const senderId = sender.sender_id.open_id; // 发送者的 open_id

        logger.debug(`[Feishu] 收到消息事件: ${eventId}`);

        const added = enqueueFeishuMessage({
          eventId,
          chatId,
          senderId,
          textContent,
          messageId: message.message_id
        });

        if (added === false) {
          logger.warn('[Feishu] 消息队列已满，返回 503 等待平台重试');
          return res.set('Retry-After', '1').status(503).json({ error: 'Service busy' });
        }
      }
    }

    if (eventType === 'card.action.trigger') {
      const added = enqueueFeishuMessage({
        eventId,
        messageId: eventId,
        cardAction: {
          chatId: event.context?.open_chat_id || event.open_chat_id,
          messageId: event.context?.open_message_id || event.open_message_id,
          senderId: event.operator?.open_id,
          value: event.action?.value
        }
      });

      if (added === false) {
        logger.warn('[Feishu] 卡片操作队列已满，返回 503 等待平台重试');
        return res.set('Retry-After', '1').status(503).json({ error: 'Service busy' });
      }
    }

    // 6. 秒回 200，告诉飞书“我收到了”
    res.status(200).json({ code: 0 });
  } catch (error) {
    logger.error(`[Feishu] Webhook 处理异常: ${error.message}`);
    next(error);
  }
};