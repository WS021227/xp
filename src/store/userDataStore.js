export class LRUCache {
  constructor(maxEntries = 200) {
    this.maxEntries = maxEntries;
    this.cache = new Map();
  }

  get(key) {
    const item = this.cache.get(key);
    if (!item) return undefined;
    if (item.expiresAt && Date.now() > item.expiresAt) {
      this.cache.delete(key);
      return undefined;
    }
    this.cache.delete(key);
    this.cache.set(key, item);
    return item.value;
  }

  consume(key) {
    const val = this.get(key);
    this.cache.delete(key);
    return val;
  }

  // 第三个参数直接传毫秒 TTL，可选
  set(key, value, ttl = 0) {
    this.cache.delete(key);
    this.cache.set(key, {
      value,
      expiresAt: ttl > 0 ? Date.now() + ttl : 0,
    });
    if (this.cache.size > this.maxEntries) {
      this.cache.delete(this.cache.keys().next().value);
    }
  }

  delete(key) {
    return this.cache.delete(key);
  }
}

export const memory = new LRUCache(2000);
const timer = setInterval(() => {
  const now = Date.now();
  for (const [key, item] of memory.cache) {
    if (item.expiresAt && now > item.expiresAt) {
      memory.cache.delete(key);
    }
  }
}, 60_000);
timer.unref();