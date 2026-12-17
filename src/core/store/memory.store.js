/**
 * @file dual-mode/src/core/store/memory.store.js
 * @description 内存存储 + 本地 WAL 日志 + 快照机制
 * @author dual-mode
 * @license MIT
 * @see {@link
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { logger } from '../../utils/logger.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

/**
 * @class MemoryStore
 * @description 内存存储 + 本地 WAL 日志 + 快照机制
 * 1. 数据存储在内存中，支持 TTL 过期
 * 2. 所有写操作都会追加到本地 WAL 日志文件 (memory_wal.log)
 * 3. 定时快照内存数据到 memory_snapshot.json，防止 WAL 文件过大
 * 4. 启动时会从快照和 WAL 恢复数据，并过滤掉已过期的数据
 * 5. 定时清理过期数据，避免内存泄漏
 * 6. 提供 getStats() 方法获取当前内存使用情况
 * @example
 * const store = new MemoryStore();
 * await store.init();
 * await store.set('key', 'value', 3600); // 设置 key，有效期 1 小时
 * const value = await store.get('key'); // 获取 key
 * await store.del('key'); // 删除 key
 * const stats = store.getStats(); // 获取内存使用情况 
 */
class MemoryStore {
  constructor() {
    // 使用 Map 代替普通对象，避免 key 冲突和原型链问题
    this.store = new Map();
    // 数据目录和 WAL/快照文件路径
    this.dataDir = path.join(__dirname, '../../../data');
    this.walFile = path.join(this.dataDir, 'memory_wal.log');
    this.snapshotFile = path.join(this.dataDir, 'memory_snapshot.json');
    // 初始化 WAL 文件流和大小
    if (!fs.existsSync(this.dataDir)) fs.mkdirSync(this.dataDir, { recursive: true });
    // 追加模式打开 WAL 文件，避免覆盖历史日志
    this.walStream = fs.createWriteStream(this.walFile, { flags: 'a' });
    this.walSize = 0;
    
    // 定时清理过期数据（每 5 分钟一次）
    this.cleanupInterval = setInterval(() => {
      this._cleanup();
    }, 5 * 60 * 1000);
    
    // 定时快照（每 30 分钟一次，防止 WAL 过大）
    this.snapshotInterval = setInterval(() => {
      this._takeSnapshot();
    }, 30 * 60 * 1000);
    
    // 避免定时器阻止 Node.js 退出
    if (this.cleanupInterval.unref) this.cleanupInterval.unref();
    if (this.snapshotInterval.unref) this.snapshotInterval.unref();
  }

  // 初始化方法，恢复数据
  async init() { 
    this._recover(); 
  }

  // 恢复数据：先从快照恢复，再从 WAL 恢复，过滤掉已过期的数据
  _recover() {
    try {
      let recoveredCount = 0;
      
      // 从快照恢复数据，过滤掉已过期的数据
      if (fs.existsSync(this.snapshotFile)) {
        const data = JSON.parse(fs.readFileSync(this.snapshotFile, 'utf-8'));
        const now = Date.now();
        Object.entries(data).forEach(([k, v]) => {
          // 恢复时也过滤掉已过期的数据
          if (v && v.expireAt && v.expireAt > now) {
            this.store.set(k, v);
            recoveredCount++;
          }
        });
      }
      
      // 从 WAL 恢复数据，过滤掉已过期的数据
      if (fs.existsSync(this.walFile)) {
        const lines = fs.readFileSync(this.walFile, 'utf-8').trim().split('\n');
        const now = Date.now();
        lines.forEach(line => {
          if (!line) return;
          try {
            const { op, key, value } = JSON.parse(line);
            if (op === 'SET') {
              // 恢复时也过滤过期数据
              if (value && value.expireAt && value.expireAt > now) {
                this.store.set(key, value);
                recoveredCount++;
              }
            }
            if (op === 'DEL') this.store.delete(key);
          } catch (e) {}
        });
      }
      
      logger.info(`[MemoryStore] 恢复完成，有效数据量: ${this.store.size} (跳过 ${recoveredCount} 条过期数据)`);
    } catch (err) { 
      logger.error('[MemoryStore] 恢复失败', err); 
    }
  }

  // 设置键值对，支持 TTL（秒），默认 1 天
  async set(key, value, ttlSeconds = 86400) {
    const item = {
      data: value,
      expireAt: Date.now() + ttlSeconds * 1000
    };
    this.store.set(key, item);
    
    const log = JSON.stringify({ op: 'SET', key, value: item, t: Date.now() }) + '\n';
    this.walStream.write(log);
    this.walSize += Buffer.byteLength(log);
    
    if (this.walSize > 10 * 1024 * 1024) this._takeSnapshot();
  }

  // 获取键值对，如果过期则返回 null
  async get(key) {
    const item = this.store.get(key);
    if (!item) return null;
    if (Date.now() > item.expireAt) {
      this.store.delete(key);
      return null;
    }
    return item.data;
  }

  // 检查键是否存在且未过期
  async has(key) {
    const item = this.store.get(key);
    if (!item) return false;
    if (Date.now() > item.expireAt) {
      this.store.delete(key);
      return false;
    }
    return true;
  }

  // 删除键值对
  async del(key) {
    this.store.delete(key);
    this.walStream.write(JSON.stringify({ op: 'DEL', key, t: Date.now() }) + '\n');
  }

  // 定时扫描并清理所有过期数据
  _cleanup() {
    const now = Date.now();
    let deletedCount = 0;
    
    for (const [key, item] of this.store.entries()) {
      if (item.expireAt && now > item.expireAt) {
        this.store.delete(key);
        deletedCount++;
      }
    }
    
    if (deletedCount > 0) {
      logger.info(`[MemoryStore] 定时清理：删除 ${deletedCount} 条过期数据，剩余 ${this.store.size} 条`);
    }
  }

  // 清理卡住的超时任务
  _takeSnapshot() {
    if (this.store.size === 0) return;
    
    // 快照前也做一次清理
    this._cleanup();
    
    if (this.store.size === 0) return;
    
    const temp = this.snapshotFile + '.tmp';
    const obj = {};
    for (const [k, v] of this.store.entries()) {
      obj[k] = v;
    }
    fs.writeFileSync(temp, JSON.stringify(obj));
    fs.renameSync(temp, this.snapshotFile);
    
    this.walStream.end();
    this.walStream = fs.createWriteStream(this.walFile, { flags: 'w' });
    this.walSize = 0;
    
    logger.info(`[MemoryStore] 触发全量快照，数据量: ${this.store.size}`);
  }

  // 优雅关闭
  async close() {
    // 清理定时器
    if (this.cleanupInterval) clearInterval(this.cleanupInterval);
    if (this.snapshotInterval) clearInterval(this.snapshotInterval);
    
    // 关闭文件流前做一次最终快照
    this._takeSnapshot();
    
    if (this.walStream) this.walStream.end();
    logger.info('[MemoryStore] 已安全关闭');
  }

  // 调试用：获取当前内存使用情况
  getStats() {
    return {
      size: this.store.size,
      memoryUsage: process.memoryUsage()
    };
  }
}

export default MemoryStore;