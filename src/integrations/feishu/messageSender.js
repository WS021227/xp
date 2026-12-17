/**
 * 飞书消息发送器
 * 负责向飞书发送消息，包括文本消息和卡片消息
 */
import feishuClient from './client.js';
import { logger } from '../../utils/logger.js';
import { feishuLimiter } from '../../core/rateLimiter.js';

class MessageSender {
  // 发送纯文本消息
  async sendText(receiveId, text, idType = 'chat_id') {

    // 限流保护：获取令牌（如果 QPS 过高会自动等待）
    const acquired = await feishuLimiter.acquire();
    if (!acquired) {
      logger.warn(`[Feishu] 限流器拒绝请求，消息未发送: ${receiveId}`);
      return false;
    }

    try {
      await feishuClient.post('/im/v1/messages', {
        receive_id: receiveId,
        msg_type: 'text',
        content: JSON.stringify({ text })
      }, {
        params: { receive_id_type: idType } // 动态传入
      });
      logger.info(`[Feishu] 文本消息发送成功: ${receiveId}`);
    } catch (err) {
      logger.error(`[Feishu] 文本消息发送失败: ${err.message}`);
    }
  }

  // 发送卡片消息
  async sendCard(receiveId, cardJson, idType = 'chat_id') {
    try {
      await feishuClient.post('/im/v1/messages', {
        receive_id: receiveId,
        msg_type: 'interactive',
        content: JSON.stringify(cardJson)
      }, {
        params: { receive_id_type: idType }
      });
    } catch (err) {
      logger.error(`[Feishu] 卡片发送失败: ${err.message}`);
    }
  }
}

export default new MessageSender();