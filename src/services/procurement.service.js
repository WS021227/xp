/**
 * 采购服务
 * 负责处理采购相关的业务逻辑，包括下单、查询订单等
 */
import { createProcurementOrder } from '../application/index.js';
import messageSender from '../integrations/feishu/messageSender.js';
import { logger } from '../utils/logger.js';

/**
 * @typedef {object} CreateOrderCommand
 * @property {string} chatId Feishu chat used for the user-facing response.
 * @property {string} senderId Feishu open_id of the requester.
 * @property {string} itemName Item to procure.
 * @property {string|number} quantity Requested quantity.
 */

/** 创建采购订单，并把成功或失败结果回复给用户。 */
export const createOrder = async ({ chatId, senderId, itemName, quantity }) => {
  logger.info(`[ProcurementService] 开始下单，物品: ${itemName}, 数量: ${quantity}`);
  
  try {
    const result = await createProcurementOrder({
      userId: senderId,
      itemName,
      quantity: Number.parseInt(quantity, 10)
    });

    if (result.status === 'created') {
      await messageSender.sendText(
        chatId,
        `下单成功！订单号：${result.orderId ?? '未知'}，物品：${result.itemName} x ${result.quantity}`
      );
    } else {
      await messageSender.sendText(chatId, `下单失败：${result.message}`);
    }
  } catch (err) {
    logger.error(`[ProcurementService] 下单失败: ${err.message}`);
    await messageSender.sendText(chatId, '采购平台下单异常，请稍后再试。');
  }
};