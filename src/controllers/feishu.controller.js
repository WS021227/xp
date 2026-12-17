/**
 * 飞书 Webhook 处理器（接收消息）
 */
import MemoryQueue from '../core/memoryQueue.js';
import feishuMessageWorker from '../workers/feishuMessage.worker.js';
import { logger } from '../utils/logger.js';
import crypto from 'crypto';
import config from '../config/index.js';

// 初始化飞书消息处理队列 (并发 10，最大堆积 1000)
const feishuQueue = new MemoryQueue('feishu_msg_queue', feishuMessageWorker, 10, 1000);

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

        logger.info(`[Feishu] 收到消息: "${textContent}" from ${senderId}`);

        // 5. 扔进异步队列 (核心：必须在 3 秒内返回 200，否则飞书会重试)
        const added = feishuQueue.add('process_message', {
          eventId,
          chatId,
          senderId,
          textContent,
          messageId: message.message_id
        });

        if (!added) {
          logger.warn('[Feishu] 队列已满，丢弃消息');
        }
      }
    }

    // 6. 秒回 200，告诉飞书“我收到了”
    res.status(200).json({ code: 0 });
  } catch (error) {
    logger.error(`[Feishu] Webhook 处理异常: ${error.message}`);
    next(error);
  }
};