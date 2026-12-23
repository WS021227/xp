import crypto from 'crypto';

const DEFAULT_TTL_MS = 10 * 60 * 1000; // 10 分钟
const MAX_STATES = 20000;

// state -> { openId, chatId, expiresAt, timer }
const stateStore = new Map();

export function createOauthState({ openId, chatId }, ttlMs = DEFAULT_TTL_MS) {
  if (stateStore.size >= MAX_STATES) {
    // 极端情况下淘汰最早插入的一条，防止内存无限涨
    const oldestKey = stateStore.keys().next().value;
    if (oldestKey) consumeOauthState(oldestKey);
  }

  const state = crypto.randomBytes(16).toString('hex');
  const expiresAt = Date.now() + ttlMs;

  const timer = setTimeout(() => {
    stateStore.delete(state);
  }, ttlMs);
  timer.unref?.(); // 不阻塞 Node 进程正常退出

  stateStore.set(state, { openId, chatId, expiresAt, timer });
  return state;
}

/**
 * 校验并一次性消费 state（命中即删除，防重放）
 */
export function consumeOauthState(state) {
  if (!state) return null;
  const record = stateStore.get(state);
  if (!record) return null;

  clearTimeout(record.timer);
  stateStore.delete(state);

  if (Date.now() > record.expiresAt) {
    return null;
  }

  return {
    openId: record.openId,
    chatId: record.chatId,
    expiresAt: record.expiresAt,
  };
}