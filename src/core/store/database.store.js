import { MongoClient } from 'mongodb';
import config from '../../config/index.js';
import { logger } from '../../utils/logger.js';

class DatabaseStore {
  constructor() {
    this.client = new MongoClient(config.db.uri);
    this.db = null;
    this.collection = null;
  }

  async init() {
    await this.client.connect();
    this.db = this.client.db(config.db.dbName);
    this.collection = this.db.collection('sync_records');
    await this.collection.createIndex({ key: 1 }, { unique: true });
    await this.collection.createIndex({ expires_at: 1 }, { expireAfterSeconds: 0 });
    logger.info('[DatabaseStore] MongoDB 连接成功并初始化索引');
  }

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

  async get(key) {
    const now = new Date();
    const doc = await this.collection.findOne({
      key,
      $or: [{ expires_at: { $gt: now } }, { expires_at: { $exists: false } }]
    });
    return doc ? doc.value : null;
  }

  async has(key) {
    const now = new Date();
    const doc = await this.collection.findOne({
      key,
      $or: [{ expires_at: { $gt: now } }, { expires_at: { $exists: false } }]
    }, { projection: { _id: 1 } });
    return !!doc;
  }

  async del(key) {
    await this.collection.deleteOne({ key });
  }

  async close() {
    if (this.client) await this.client.close();
  }
}
export default DatabaseStore;