/**
 * 飞书消息处理 Worker
 * 负责接收飞书消息事件，并调用调度器进行处理  
 */
import { dispatchMessage } from '../services/dispatcher.service.js';
import { logger } from '../utils/logger.js';

// 把队列中的飞书事件交给消息分发器处理。
export default async (job) => {
  logger.debug(`[Worker] 开始处理飞书消息事件: ${job.data.eventId}`);
  await dispatchMessage(job.data);
};