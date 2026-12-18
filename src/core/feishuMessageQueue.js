import MemoryQueue from './memoryQueue.js';
import feishuMessageWorker from '../workers/feishuMessage.worker.js';

const feishuMessageQueue = new MemoryQueue('feishu_msg_queue', feishuMessageWorker, {
  maxConcurrent: 20,
  maxLength: 1000
});

const recentMessageIds = new Map();
const dedupeWindowMs = 10 * 60 * 1000;
const maxRememberedMessages = 10000;
let enqueueCount = 0;

// 对重复事件去重后入队，避免飞书重试导致同一消息处理多次。
export const enqueueFeishuMessage = (data) => {
  const messageId = data.messageId;
  const now = Date.now();
  const expiresAt = recentMessageIds.get(messageId);

  if (expiresAt && expiresAt > now) return 'duplicate';
  if (expiresAt) recentMessageIds.delete(messageId);

  if (++enqueueCount % 256 === 0 || recentMessageIds.size >= maxRememberedMessages) {
    for (const [id, expiry] of recentMessageIds) {
      if (expiry > now) break;
      recentMessageIds.delete(id);
    }
  }

  if (recentMessageIds.size >= maxRememberedMessages) {
    recentMessageIds.delete(recentMessageIds.keys().next().value);
  }

  const result = feishuMessageQueue.add('process_message', data);
  if (result !== false && messageId) {
    recentMessageIds.set(messageId, now + dedupeWindowMs);
  }
  return result;
};

export default feishuMessageQueue;
