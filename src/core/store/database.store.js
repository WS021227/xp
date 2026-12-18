import { MongoClient } from 'mongodb';
import config from '../../config/index.js';
import { logger } from '../../utils/logger.js';

class DatabaseStore {
  // 创建 MongoDB 客户端，连接和集合在 init 中准备。
  constructor() {
    this.client = new MongoClient(config.db.uri);
    this.db = null;
    this.collection = null;
  }

  // 连接数据库并建立读写需要的索引。
  async init() {
    await this.client.connect();
    this.db = this.client.db(config.db.dbName);
    this.collection = this.db.collection('sync_records');
    await this.collection.createIndex({ key: 1 }, { unique: true });
    await this.collection.createIndex({ expires_at: 1 }, { expireAfterSeconds: 0 });
    logger.info('[DatabaseStore] MongoDB 连接成功并初始化索引');
  }

  // 写入或覆盖一条带有效期的数据。
  async set(key, value, ttlSeconds = 86400) {
    if (typeof key !== 'string' || !key) {
      throw new Error('DatabaseStore 的 key 必须是非空字符串');
    }
    if (!Number.isFinite(ttlSeconds) || ttlSeconds <= 0) {
      throw new Error('DatabaseStore 的 TTL 必须是正数');
    }

    const now = new Date();
    await this.collection.updateOne(
      { key },
      { 
        $set: {
          value,
          expires_at: new Date(now.getTime() + ttlSeconds * 1000),
          updated_at: now
        },
        $setOnInsert: { created_at: now }
      },
      { upsert: true }
    );
  }

  // 仅在记录不存在或已过期时写入，用于防止重复处理。
  async setIfAbsent(key, value, ttlSeconds = 86400) {
    if (typeof key !== 'string' || !key) {
      throw new Error('DatabaseStore 的 key 必须是非空字符串');
    }
    if (!Number.isFinite(ttlSeconds) || ttlSeconds <= 0) {
      throw new Error('DatabaseStore 的 TTL 必须是正数');
    }

    const now = new Date();
    try {
      await this.collection.updateOne(
        { key, expires_at: { $lte: now } },
        {
          $set: {
            value,
            expires_at: new Date(now.getTime() + ttlSeconds * 1000),
            updated_at: now
          },
          $setOnInsert: { created_at: now }
        },
        { upsert: true }
      );
      return true;
    } catch (error) {
      if (error.code === 11000) return false;
      throw error;
    }
  }

  // 读取未过期的数据，不存在时返回 null。
  async get(key) {
    const now = new Date();
    const doc = await this.collection.findOne({
      key,
      $or: [{ expires_at: { $gt: now } }, { expires_at: { $exists: false } }]
    });
    return doc ? doc.value : null;
  }

  // 检查未过期的数据是否存在。
  async has(key) {
    const now = new Date();
    const doc = await this.collection.findOne({
      key,
      $or: [{ expires_at: { $gt: now } }, { expires_at: { $exists: false } }]
    }, { projection: { _id: 1 } });
    return !!doc;
  }

  // 删除指定键对应的记录。
  async del(key) {
    await this.collection.deleteOne({ key });
  }

  // 关闭 MongoDB 连接。
  async close() {
    if (this.client) await this.client.close();
  }
}
export default DatabaseStore;