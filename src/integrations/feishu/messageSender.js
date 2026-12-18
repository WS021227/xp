/**
 * 飞书消息发送器
 * 负责向飞书发送消息，包括文本消息和卡片消息
 */
import feishuClient from './client.js';
import { logger } from '../../utils/logger.js';
import { feishuLimiter } from '../../core/rateLimiter.js';

class MessageSender {
  // 向指定聊天或用户发送纯文本。
  async sendText(receiveId, text, idType = 'chat_id') {
    const acquired = await feishuLimiter.acquire();
    if (!acquired) {
      throw new Error('飞书消息限流队列已满，消息未发送');
    }

    try {
      await feishuClient.post('/im/v1/messages', {
        receive_id: receiveId,
        msg_type: 'text',
        content: JSON.stringify({ text })
      }, {
        params: { receive_id_type: idType } // 动态传入
      });
      logger.debug('[Feishu] 文本消息发送成功');
    } catch (err) {
      logger.error(`[Feishu] 文本消息发送失败: ${err.message}`);
      throw err;
    }
  }

  // 发送交互卡片，并返回飞书生成的消息 ID。
  async sendCard(receiveId, cardJson, idType = 'chat_id') {
    const acquired = await feishuLimiter.acquire();
    if (!acquired) {
      throw new Error('飞书消息限流队列已满，卡片未发送');
    }

    try {
      const response = await feishuClient.post('/im/v1/messages', {
        receive_id: receiveId,
        msg_type: 'interactive',
        content: JSON.stringify(cardJson)
      }, {
        params: { receive_id_type: idType }
      });
      return response.data?.message_id;
    } catch (err) {
      logger.error(`[Feishu] 卡片发送失败: ${err.message}`);
      throw err;
    }
  }

  // 用新的卡片内容替换指定消息中的旧卡片。
  async updateCard(messageId, cardJson) {
    const acquired = await feishuLimiter.acquire();
    if (!acquired) {
      throw new Error('飞书消息限流队列已满，卡片未更新');
    }

    try {
      await feishuClient.patch(`/im/v1/messages/${messageId}`, {
        content: JSON.stringify(cardJson)
      });
    } catch (err) {
      logger.error(`[Feishu] 卡片更新失败: ${err.message}`);
      throw err;
    }
  }
}

export default new MessageSender();