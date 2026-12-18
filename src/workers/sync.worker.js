import store from '../core/store/index.js';
import { logger } from '../utils/logger.js';

// 处理采购平台回调，并记录订单同步完成状态。
export default async (job) => {
  const { orderId } = job.data;
  logger.info(`[Worker] 开始处理采购单: ${orderId}`);
  await new Promise(resolve => setTimeout(resolve, 200));
  await store.set(`synced_order_${orderId}`, { status: 'success', time: new Date().toISOString() });
  logger.info(`[Worker] 采购单处理完成: ${orderId}`);
};