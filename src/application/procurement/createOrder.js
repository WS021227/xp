import { ApplicationError } from '../errors.js';

/**
 * @typedef {object} CreateOrderInput
 * @property {string} userId Trusted Feishu open_id from the caller context.
 * @property {string} itemName Item to procure.
 * @property {number} quantity Positive integer quantity.
 *
 * @typedef {object} CreateOrderOutput
 * @property {'created'|'rejected'} status Order result.
 * @property {string|null} orderId Created order ID, if available.
 * @property {string} itemName Requested item.
 * @property {number} quantity Requested quantity.
 * @property {string} message Upstream message for rejected orders.
 */

/**
 * 校验采购信息后调用采购平台，并返回统一的订单结果。
 * @param {{ userId: string, itemName: string, quantity: number }} input
 * @returns {Promise<CreateOrderOutput>}
 */
export const createCreateOrder = ({ procurementClient }) => async ({ userId, itemName, quantity }) => {
  if (typeof userId !== 'string' || !userId) {
    throw new ApplicationError('USER_CONTEXT_REQUIRED', '缺少有效的用户身份');
  }
  if (typeof itemName !== 'string' || !itemName.trim()) {
    throw new ApplicationError('INVALID_INPUT', '采购物品名称不能为空');
  }
  if (!Number.isSafeInteger(quantity) || quantity < 1) {
    throw new ApplicationError('INVALID_INPUT', '采购数量必须是正整数');
  }

  const normalizedItemName = itemName.trim();
  const response = await procurementClient.post('/api/orders', {
    operator_id: userId,
    item_name: normalizedItemName,
    quantity
  });
  const created = response?.code === 0 || response?.success === true;

  return {
    status: created ? 'created' : 'rejected',
    orderId: created ? response?.data?.orderId ?? null : null,
    itemName: normalizedItemName,
    quantity,
    message: created ? '' : response?.msg || '未知错误'
  };
};
