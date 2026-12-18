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
 * 2. 所有写操作都会追加到本地操作日志（WAL，memory_wal.log）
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
  // 准备内存 Map、WAL 文件路径和后台清理任务。
  constructor() {
    // 使用 Map 代替普通对象，避免 key 冲突和原型链问题
    this.store = new Map();
    // 数据目录和 WAL/快照文件路径
    this.dataDir = path.join(__dirname, '../../../data');
    this.walFile = path.join(this.dataDir, 'memory_wal.log');
    this.snapshotFile = path.join(this.dataDir, 'memory_snapshot.json');
    // 初始化 WAL 文件流和大小
    if (!fs.existsSync(this.dataDir)) fs.mkdirSync(this.dataDir, { recursive: true });
    this.walStream = null;
    this.walSize = 0;
    this.snapshotPromise = null;
    this.persistenceTail = Promise.resolve();
    this.closed = false;
    this.closing = false;
    this.closePromise = null;
    
    // 定时清理过期数据（每 5 分钟一次）
    this.cleanupInterval = setInterval(() => {
      this._cleanup();
    }, 5 * 60 * 1000);
    
    // 定时快照（每 30 分钟一次，防止 WAL 过大）
    this.snapshotInterval = setInterval(() => {
      this._takeSnapshot().catch(err => {
        logger.error('[MemoryStore] 定时快照失败', err);
      });
    }, 30 * 60 * 1000);
    
    // 避免定时器阻止 Node.js 退出
    if (this.cleanupInterval.unref) this.cleanupInterval.unref();
    if (this.snapshotInterval.unref) this.snapshotInterval.unref();
  }

  // 恢复快照和操作日志，然后打开日志文件继续追加记录。
  async init() {
    this._recover();
    // 恢复并清理旧记录后再以追加模式打开 WAL。
    this.walStream = fs.createWriteStream(this.walFile, { flags: 'a' });
    this.closed = false;
    this.closing = false;
    this.closePromise = null;
  }

  // 先读快照，再按顺序重放操作日志，并跳过过期或敏感凭证记录。
  _recover() {
    try {
      let skippedExpiredCount = 0;
      let malformedWalCount = 0;
      let legacyTokenFound = false;
      
      // 从快照恢复数据，过滤掉已过期的数据
      if (fs.existsSync(this.snapshotFile)) {
        const data = JSON.parse(fs.readFileSync(this.snapshotFile, 'utf-8'));
        const now = Date.now();
        Object.entries(data).forEach(([k, v]) => {
          if (this._isSensitiveTokenKey(k)) {
            legacyTokenFound = true;
            return;
          }
          // 恢复时也过滤掉已过期的数据
          if (v && Number.isFinite(v.expireAt) && v.expireAt > now) {
            this.store.set(k, v);
          } else {
            skippedExpiredCount++;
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
            if (this._isSensitiveTokenKey(key)) {
              legacyTokenFound = true;
              return;
            }
            if (op === 'SET') {
              // 恢复时也过滤过期数据
              if (value && Number.isFinite(value.expireAt) && value.expireAt > now) {
                this.store.set(key, value);
              } else {
                skippedExpiredCount++;
              }
            }
            if (op === 'DEL') this.store.delete(key);
          } catch (e) {
            malformedWalCount++;
          }
        });
      }

      if (malformedWalCount > 0) {
        logger.warn(`[MemoryStore] 忽略了 ${malformedWalCount} 条损坏的 WAL 记录`);
      }

      if (legacyTokenFound) {
        // 仅在迁移旧版本明文 Token 时重写文件，避免 nodemon 监视到每次启动产生的快照变化。
        const snapshot = {};
        for (const [key, value] of this.store.entries()) snapshot[key] = value;
        const temp = this.snapshotFile + '.tmp';
        fs.writeFileSync(temp, JSON.stringify(snapshot));
        fs.renameSync(temp, this.snapshotFile);
        fs.writeFileSync(this.walFile, '');
      }
      this.walSize = fs.existsSync(this.walFile) ? fs.statSync(this.walFile).size : 0;

      logger.info(`[MemoryStore] 恢复完成，有效数据量: ${this.store.size}，跳过过期记录: ${skippedExpiredCount}`);
    } catch (err) { 
      logger.error('[MemoryStore] 恢复失败', err); 
      throw err;
    }
  }

  // 判断这个键是否属于不应写入本地文件的飞书 Token。
  _isSensitiveTokenKey(key) {
    return typeof key === 'string' &&
      (key === 'feishu_tenant_token' || key.startsWith('user_token_'));
  }

  // 设置键值对并写入操作日志；有效期单位为秒，默认一天。
  async set(key, value, ttlSeconds = 86400) {
    if (typeof key !== 'string' || !key) {
      throw new Error('MemoryStore 的 key 必须是非空字符串');
    }
    if (!Number.isFinite(ttlSeconds) || ttlSeconds <= 0) {
      throw new Error('MemoryStore 的 TTL 必须是正数');
    }
    if (!this.walStream || this.closed || this.closing) {
      throw new Error('MemoryStore 未初始化或已关闭');
    }

    const item = {
      data: value,
      expireAt: Date.now() + ttlSeconds * 1000
    };
    this.store.set(key, item);
    
    const log = JSON.stringify({ op: 'SET', key, value: item, t: Date.now() }) + '\n';
    await this._appendWal(log);
    
    if (this.walSize > 10 * 1024 * 1024) await this._takeSnapshot();
  }

  // 只有键不存在或已过期时才写入，避免重复占用。
  async setIfAbsent(key, value, ttlSeconds = 86400) {
    if (typeof key !== 'string' || !key) {
      throw new Error('MemoryStore 的 key 必须是非空字符串');
    }
    if (!Number.isFinite(ttlSeconds) || ttlSeconds <= 0) {
      throw new Error('MemoryStore 的 TTL 必须是正数');
    }
    if (!this.walStream || this.closed || this.closing) {
      throw new Error('MemoryStore 未初始化或已关闭');
    }

    const existing = this.store.get(key);
    if (existing && existing.expireAt > Date.now()) return false;

    await this.set(key, value, ttlSeconds);
    return true;
  }

  // 读取未过期的数据；找不到或已过期时返回 null。
  async get(key) {
    const item = this.store.get(key);
    if (!item) return null;
    if (Date.now() > item.expireAt) {
      this.store.delete(key);
      return null;
    }
    return item.data;
  }

  // 检查键是否存在且仍在有效期内。
  async has(key) {
    const item = this.store.get(key);
    if (!item) return false;
    if (Date.now() > item.expireAt) {
      this.store.delete(key);
      return false;
    }
    return true;
  }

  // 从内存和 WAL 中删除指定键。
  async del(key) {
    if (!this.walStream || this.closed || this.closing) {
      throw new Error('MemoryStore 未初始化或已关闭');
    }
    this.store.delete(key);
    await this._appendWal(JSON.stringify({ op: 'DEL', key, t: Date.now() }) + '\n');
  }

  // 扫描内存并移除已经过期的数据。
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

  // 按顺序把一条操作记录追加到日志文件。
  async _appendWal(log) {
    return this._queuePersistence(async () => {
      if (!this.walStream) {
        throw new Error('WAL 文件流未打开');
      }

      const stream = this.walStream;
      await new Promise((resolve, reject) => {
        // 写入失败时先移除监听，再把错误交给调用方。
        const onError = (err) => {
          stream.removeListener('error', onError);
          reject(err);
        };
        stream.once('error', onError);
        // 等待当前这条 WAL 记录写完后再更新文件大小。
        stream.write(log, (err) => {
          stream.removeListener('error', onError);
          if (err) reject(err);
          else resolve();
        });
      });
      this.walSize += Buffer.byteLength(log);
    });
  }

  // 把文件写入操作串行执行，避免日志和快照互相覆盖。
  _queuePersistence(operation) {
    const operationPromise = this.persistenceTail.then(operation);
    this.persistenceTail = operationPromise.catch(() => {});
    return operationPromise;
  }

  // 创建一个快照任务；已有快照在执行时复用同一个 Promise。
  _takeSnapshot() {
    if (this.snapshotPromise) return this.snapshotPromise;
    const snapshotPromise = this._queuePersistence(() => this._writeSnapshot());
    const trackedSnapshot = snapshotPromise
      .finally(() => {
        if (this.snapshotPromise === trackedSnapshot) this.snapshotPromise = null;
      });
    this.snapshotPromise = trackedSnapshot;
    return trackedSnapshot;
  }

  // 写入完整快照后清空旧操作日志，再重新打开日志文件。
  async _writeSnapshot() {
    // 快照前也做一次清理
    this._cleanup();

    const temp = this.snapshotFile + '.tmp';
    const obj = Object.create(null);
    for (const [k, v] of this.store.entries()) {
      obj[k] = v;
    }
    fs.writeFileSync(temp, JSON.stringify(obj));
    fs.renameSync(temp, this.snapshotFile);

    const previousStream = this.walStream;
    this.walStream = null;
    await this._finishStream(previousStream);
    fs.writeFileSync(this.walFile, '');
    this.walStream = fs.createWriteStream(this.walFile, { flags: 'a' });
    this.walSize = 0;

    logger.info(`[MemoryStore] 触发全量快照，数据量: ${this.store.size}`);
  }

  // 等待文件流安全结束，并把写入错误传给调用方。
  _finishStream(stream) {
    if (!stream) return Promise.resolve();
    return new Promise((resolve, reject) => {
      // 文件流异常结束时解除完成监听并返回错误。
      const onError = (err) => {
        stream.removeListener('finish', onFinish);
        reject(err);
      };
      // 文件流正常结束时解除错误监听并完成等待。
      const onFinish = () => {
        stream.removeListener('error', onError);
        resolve();
      };
      stream.once('error', onError);
      stream.once('finish', onFinish);
      stream.end();
    });
  }

  // 清理定时器，保存最终快照并关闭 WAL 文件流。
  async close() {
    if (this.closePromise) return this.closePromise;
    if (this.closed && !this.walStream) return;

    // 清理定时器
    if (this.cleanupInterval) clearInterval(this.cleanupInterval);
    if (this.snapshotInterval) clearInterval(this.snapshotInterval);

    this.closing = true;
    this.closePromise = (async () => {
      // 关闭文件流前做一次最终快照
      await this._takeSnapshot();
      const stream = this.walStream;
      this.walStream = null;
      await this._finishStream(stream);
      this.closed = true;
      logger.info('[MemoryStore] 已安全关闭');
    })();
    return this.closePromise;
  }

  // 返回当前记录数量和 Node.js 进程的内存用量。
  getStats() {
    return {
      size: this.store.size,
      memoryUsage: process.memoryUsage()
    };
  }
}

export default MemoryStore;