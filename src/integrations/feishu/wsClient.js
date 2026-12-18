/**
 * @file dual-mode/src/integrations/feishu/wsClient.js
 * @description 飞书 WebSocket 客户端，负责接收飞书推送的事件消息
 * @author dual-mode
 * @license MIT
 * @see {@link https://open.larksuite.com/document/uAjLw4CM/ukTMukTMukTM/reference/im-v1/message/receive
 */
import * as lark from '@larksuiteoapi/node-sdk';
import config from '../../config/index.js';
import { logger } from '../../utils/logger.js';
import { enqueueFeishuMessage } from '../../core/feishuMessageQueue.js';

class FeishuWSClient {
  // 创建唯一的飞书 WebSocket 客户端并初始化连接状态。
  constructor() {
    // 1. 初始化官方 SDK 的 WebSocket 客户端
    this.wsClient = new lark.WSClient({
      appId: config.feishu.appId,
      appSecret: config.feishu.appSecret,
      loggerLevel: lark.LoggerLevel.info, // 可选：debug, info, warn, error
    });

    // 2. 连接状态监控
    this.connectionStatus = {
      isConnected: false,
      lastConnectedAt: null,
      lastDisconnectedAt: null,
      reconnectCount: 0
    };
  }

  // 启动长连接，并把收到的消息事件放入处理队列。
  async start() {
    logger.info('[Feishu WS] 正在建立 WebSocket 长连接...');

    // 创建事件分发器
    const eventDispatcher = new lark.EventDispatcher({}).register({
      // 处理普通文本消息。
      'im.message.receive_v1': async (data) => {
        try {
          // 官方 SDK 解析后的数据结构非常干净，直接提取核心信息
          const message = data.message;
          const sender = data.sender;

          // 增加防御性判断，防止非文本消息或结构异常导致崩溃
          if (!message || !sender) return;

          // 仅处理文本消息
          if (message.message_type === 'text') {
            const textContent = JSON.parse(message.content).text;
            const chatId = message.chat_id;
            const senderId = sender.sender_id.open_id;

            // 使用 message.message_id 作为唯一标识
            const eventId = message.message_id;

            logger.debug(`[Feishu WS] 收到消息事件: ${eventId}`);

            // 3. 扔进我们之前写好的内存队列 (复用原有的异步处理逻辑)
            const added = enqueueFeishuMessage({
              eventId,
              chatId,
              senderId,
              textContent,
              messageId: message.message_id
            });

            if (added === false) {
              logger.warn('[Feishu WS] 消息队列已满，消息未入队');
            }
          }
        } catch (err) {
          logger.error(`[Feishu WS] 事件处理异常: ${err.message}`);
        }
      },
      // 处理用户点击交互卡片产生的回调。
      'card.action.trigger': async (data) => {
        try {
          const eventId = data.header?.event_id;
          const added = enqueueFeishuMessage({
            eventId,
            messageId: eventId,
            cardAction: {
              chatId: data.context?.open_chat_id || data.open_chat_id,
              messageId: data.context?.open_message_id || data.open_message_id,
              senderId: data.operator?.open_id,
              value: data.action?.value
            }
          });

          if (added === false) {
            logger.warn('[Feishu WS] 卡片操作队列已满，操作未入队');
          }
        } catch (err) {
          logger.error(`[Feishu WS] 卡片操作处理异常: ${err.message}`);
        }
      }
    });

    // 启动 WebSocket 客户端
    await this.wsClient.start({ eventDispatcher });

    // 连接状态更新
    this.connectionStatus.isConnected = true;
    this.connectionStatus.lastConnectedAt = new Date();
    logger.info('[Feishu WS] WebSocket 长连接已建立');
  }

  // 返回最近一次记录的连接状态。
  getStatus() {
    return this.connectionStatus;
  }

  // 主动断开 WebSocket 并记录断开时间。
  stop() {
    this.wsClient.close({ force: true });
    this.connectionStatus.isConnected = false;
    this.connectionStatus.lastDisconnectedAt = new Date();
  }
}

export default new FeishuWSClient();