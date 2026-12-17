/**
 * 采购服务
 * 负责处理采购相关的业务逻辑，包括下单、查询订单等
 */
import procurementClient from '../integrations/procurement/client.js';
import messageSender from '../integrations/feishu/messageSender.js';
import { logger } from '../utils/logger.js';

export const createOrder = async (chatId, senderId, itemName, quantity) => {
  logger.info(`[ProcurementService] 开始下单，物品: ${itemName}, 数量: ${quantity}`);
  
  try {
    // 1. 调用采购平台 API 下单
    // 假设接口是 POST /api/orders，需要传入操作人(open_id)、物品、数量
    const res = await procurementClient.post('/api/orders', {
      operator_id: senderId, // 将飞书 open_id 传给采购平台，用于识别是谁下的单
      item_name: itemName,
      quantity: parseInt(quantity)
    });

    // 2. 回复下单结果
    if (res.code === 0 || res.success) {
      await messageSender.sendText(chatId, `下单成功！订单号：${res.data.orderId}，物品：${itemName} x ${quantity}`);
    } else {
      await messageSender.sendText(chatId, `下单失败：${res.msg || '未知错误'}`);
    }
  } catch (err) {
    logger.error(`[ProcurementService] 下单失败: ${err.message}`);
    await messageSender.sendText(chatId, '采购平台下单异常，请稍后再试。');
  }
};