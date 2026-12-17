import { MongoClient } from 'mongodb';
import path from 'path';
import { fileURLToPath } from 'url';
import config from '../../config/index.js';
import { logger } from '../../utils/logger.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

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
    logger.info('[DatabaseStore] MongoDB 连接成功并初始化索引');
  }

  async set(key, value) {
    await this.collection.updateOne(
      { key },
      { 
        $set: { value: value, updated_at: new Date() }, 
        $setOnInsert: { created_at: new Date() } 
      },
      { upsert: true }
    );
  }

  async get(key) {
    const doc = await this.collection.findOne({ key });
    return doc ? doc.value : null;
  }

  async has(key) {
    const doc = await this.collection.findOne({ key }, { projection: { _id: 1 } });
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