/**
 * 采购平台回调接口
 */
import MemoryQueue from '../core/memoryQueue.js';
import store from '../core/store/index.js';
import syncWorker from '../workers/sync.worker.js';
import { logger } from '../utils/logger.js';

const syncQueue = new MemoryQueue('sync_queue', syncWorker, 20, 1000);

export const handleCallback = async (req, res, next) => {
  try {
    const { orderId } = req.body;
    if (!orderId) return res.status(400).json({ error: 'Missing orderId' });

    const key = `synced_order_${orderId}`;
    const isSynced = await store.has(key);
    if (isSynced) return res.json({ success: true, msg: 'duplicate' });

    const added = syncQueue.add('sync_asset', { orderId });
    if (!added) return res.status(503).json({ error: 'System busy' });

    await store.set(key, { status: 'processing' });
    res.json({ success: true });
  } catch (error) {
    next(error);
  }
};