/**
 * 采购平台回调接口
 */
import syncQueue from '../core/syncQueue.js';
import store from '../core/store/index.js';

const pendingOrderClaims = new Map();

// 避免同一订单的并发回调重复入队。
const claimAndEnqueueOrder = async (key, orderId) => {
  let pending = pendingOrderClaims.get(key);
  if (!pending) {
    pending = (async () => {
      const claimed = await store.setIfAbsent(key, { status: 'processing' });
      if (!claimed) return 'duplicate';

      const added = syncQueue.add('sync_asset', { orderId });
      if (!added) {
        await store.del(key);
        return 'busy';
      }
      return 'accepted';
    })();
    pendingOrderClaims.set(key, pending);
  }

  try {
    return await pending;
  } finally {
    if (pendingOrderClaims.get(key) === pending) pendingOrderClaims.delete(key);
  }
};

/** 校验采购回调，并确保同一订单只进入一次同步队列。 */
export const handleCallback = async (req, res, next) => {
  try {
    const { orderId } = req.body;
    if (!orderId) return res.status(400).json({ error: 'Missing orderId' });

    const key = `synced_order_${orderId}`;
    const result = await claimAndEnqueueOrder(key, orderId);
    if (result === 'duplicate') return res.json({ success: true, msg: 'duplicate' });
    if (result === 'busy') return res.status(503).json({ error: 'System busy' });
    res.json({ success: true });
  } catch (error) {
    next(error);
  }
};