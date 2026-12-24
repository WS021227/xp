export class LRUCache {
  constructor(maxEntries = 2000) {
    this.maxEntries = maxEntries;
    this.cache = new Map();
  }

  get(key) {
    const item = this.cache.get(key);
    if (!item) return undefined;
    if (item.expiresAt && Date.now() > item.expiresAt) {
      console.log("此数据已过期");
      this.cache.delete(key);
      return undefined;
    }
    this.cache.delete(key);
    this.cache.set(key, item);
    return item.value;
  }

  //消费，使用一次即删除
  consume(key) {
    const item = this.cache.get(key);
    this.cache.delete(key);
    return item.value;
  }

  // 第三个参数直接传毫秒 TTL，可选
  set(key, value, ttl = 0) {
    this.cache.delete(key);
    this.cache.set(key, {
      value,
      expiresAt: ttl > 0 ? Date.now() + ttl : 0,
    });
    if (this.cache.size > this.maxEntries) {
      // 缓存队列满，删除最旧的数据
      this.cache.delete(this.cache.keys().next().value);
    }
  }

  /**
   * 根据 key 查找缓存项；若 value 为对象则合并写入，否则直接覆盖
   * @param {string} key
   * @param {any} patchValue
   * @param {number} [ttl] 不传则默认保留原剩余 TTL（若已过期或不存在则按 0/新 TTL 处理）
   * @param {{ keepTtl?: boolean, deep?: boolean }} [options]
   */
  merge(key, patchValue, ttl, options = {}) {
    const { keepTtl = true, deep = false } = options;
    const now = Date.now();
    const entry = this.cache.get(key);

    const isExpired = entry && entry.expiresAt > 0 && entry.expiresAt <= now;
    const current = entry && !isExpired ? entry.value : undefined;

    let nextValue;
    if (isPlainObject(current) && isPlainObject(patchValue)) {
      nextValue = deep
        ? deepMerge(current, patchValue)
        : { ...current, ...patchValue };
    } else {
      nextValue = patchValue;
    }

    // 计算最终 TTL：显式传了 ttl 用新值；否则按 keepTtl 保留原剩余时间
    let nextTtl = 0;
    if (typeof ttl === 'number') {
      nextTtl = ttl;
    } else if (keepTtl && entry && !isExpired && entry.expiresAt > 0) {
      nextTtl = Math.max(entry.expiresAt - now, 1);
    }

    this.set(key, nextValue, nextTtl);
    return nextValue;
  }

  delete(key) {
    return this.cache.delete(key);
  }
}

export const userDataMemory = new LRUCache(2000);

let cleanupTimer = null;

export function startMemoryCleanup(intervalMs = 60_000) {
  if (cleanupTimer) return;
  cleanupTimer = setInterval(() => {
    const now = Date.now();
    for (const [key, item] of userDataMemory.cache) {
      if (item.expiresAt && now > item.expiresAt) {
        userDataMemory.cache.delete(key);
      }
    }
  }, intervalMs);
  cleanupTimer.unref?.();
}

export function stopMemoryCleanup() {
  if (!cleanupTimer) return;
  clearInterval(cleanupTimer);
  cleanupTimer = null;
}
