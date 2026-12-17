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
import MemoryQueue from '../../core/memoryQueue.js';
import feishuMessageWorker from '../../workers/feishuMessage.worker.js';

// 复用我们之前写好的内存队列，保证消息不丢且削峰
const feishuQueue = new MemoryQueue('feishu_msg_queue', feishuMessageWorker, 10, 1000);

class FeishuWSClient {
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

  // 2. 启动长连接并注册事件监听
  async start() {
    logger.info('[Feishu WS] 正在建立 WebSocket 长连接...');

    // 创建事件分发器
    const eventDispatcher = new lark.EventDispatcher({}).register({
      // 监听“接收消息”事件 (对应之前的 im.message.receive_v1)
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

            logger.info(`[Feishu WS] 收到消息: "${textContent}" from ${senderId}`);

            // 3. 扔进我们之前写好的内存队列 (复用原有的异步处理逻辑)
            const added = feishuQueue.add('process_message', {
              eventId,
              chatId,
              senderId,
              textContent,
              messageId: message.message_id
            });

            if (!added) {
              logger.warn('[Feishu WS] 队列已满，丢弃消息');
            }
          }
        } catch (err) {
          logger.error(`[Feishu WS] 事件处理异常: ${err.message}`);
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

  // 获取连接状态
  getStatus() {
    return this.connectionStatus;
  }
}

export default new FeishuWSClient();