/**
 * 采购平台回调接口
 */
import MemoryQueue from '../core/memoryQueue.js';
import store from '../core/store/index.js';
import syncWorker from '../workers/sync.worker.js';

export const syncQueue = new MemoryQueue('sync_queue', syncWorker, {
  maxConcurrent: 20,
  maxLength: 1000
});

const pendingOrderClaims = new Map();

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