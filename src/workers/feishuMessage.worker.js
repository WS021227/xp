/**
 * 飞书消息处理 Worker
 * 负责接收飞书消息事件，并调用调度器进行处理  
 */
import { dispatchMessage } from '../services/dispatcher.service.js';
import { logger } from '../utils/logger.js';

export default async (job) => {
  const { eventId, textContent } = job.data;
  logger.info(`[Worker] 开始处理飞书消息事件: ${eventId}, 内容: ${textContent}`);
  
  try {
    // 调用分发器，路由到具体的业务 Service
    await dispatchMessage(job.data);
    logger.info(`[Worker] 飞书消息处理完成: ${eventId}`);
  } catch (err) {
    logger.error(`[Worker] 飞书消息处理失败: ${err.message}`);
    // 注意：这里如果失败，飞书用户不会收到回复。
    // 可以在 catch 里调用 messageSender 发送一条“系统繁忙”的兜底消息。
  }
};