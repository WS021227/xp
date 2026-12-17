/**
 * @file dual-mode/src/core/store/index.js
 * @description 存储层统一接口，支持 dual-mode 模式下的内存存储和数据库存储
 * @author dual-mode
 * @license MIT
 * @see {@link 
 */
import config from '../../config/index.js';
import MemoryStore from './memory.store.js';
import DatabaseStore from './database.store.js';

let storeInstance;
if (config.storageMode === 'database') {
  console.log('[Store] 初始化模式: MongoDB 数据库');
  storeInstance = new DatabaseStore();
} else {
  console.log('[Store] 初始化模式: 纯内存 + 本地 WAL');
  storeInstance = new MemoryStore();
}
export default storeInstance;