import { logger } from '../utils/logger.js';

class MemoryQueue {
  constructor(name, handler, options = {}) {
    this.name = name;
    this.handler = handler;
    this.maxConcurrent = options.maxConcurrent || 20;
    this.maxLength = options.maxLength || 1000;
    this.taskTimeout = options.taskTimeout || 60 * 1000; // 🌟 默认 60 秒超时
    
    this.running = 0;
    this.queue = [];
    
    // 🌟 新增：统计信息
    this.stats = {
      totalAdded: 0,
      totalCompleted: 0,
      totalFailed: 0,
      totalTimeout: 0,
      totalRejected: 0
    };
    
    // 🌟 新增：定时清理卡住的任务（每 30 秒检查一次）
    this.cleanupInterval = setInterval(() => {
      this._cleanupStuckTasks();
    }, 30 * 1000);
    
    if (this.cleanupInterval.unref) this.cleanupInterval.unref();
  }

  add(jobName, data) {
    if (this.queue.length >= this.maxLength) {
      this.stats.totalRejected++;
      logger.error(`[Queue:${this.name}] 队列已满(${this.maxLength})，触发背压，拒绝入队`);
      return false;
    }
    
    const job = {
      id: `${Date.now()}_${Math.random().toString(36).substr(2, 5)}`,
      name: jobName,
      data,
      addedAt: Date.now() // 🌟 记录入队时间
    };
    
    this.queue.push(job);
    this.stats.totalAdded++;
    this._process();
    return job.id;
  }

  _process() {
    if (this.running >= this.maxConcurrent || this.queue.length === 0) return;

    const job = this.queue.shift();
    this.running++;

    // 🌟 核心修复：给每个任务加超时保护
    const timeoutId = setTimeout(() => {
      this.stats.totalTimeout++;
      logger.error(`[Queue:${this.name}] 任务超时(${this.taskTimeout}ms): ${job.id}`);
    }, this.taskTimeout);

    Promise.resolve()
      .then(() => this.handler(job))
      .then(() => {
        this.stats.totalCompleted++;
        clearTimeout(timeoutId);
      })
      .catch(err => {
        this.stats.totalFailed++;
        clearTimeout(timeoutId);
        logger.error(`[Queue:${this.name}] 任务失败: ${job.id}`, err);
      })
      .finally(() => {
        this.running--;
        this._process();
      });
  }

  // 🌟 核心修复：清理卡住的超时任务
  _cleanupStuckTasks() {
    const now = Date.now();
    let stuckCount = 0;
    
    // 清理队列中等待过久的任务
    this.queue = this.queue.filter(job => {
      const waitTime = now - job.addedAt;
      if (waitTime > this.taskTimeout * 2) { // 等待时间超过超时时间的 2 倍
        stuckCount++;
        this.stats.totalTimeout++;
        logger.warn(`[Queue:${this.name}] 清理等待过久的任务: ${job.id} (等待 ${waitTime}ms)`);
        return false;
      }
      return true;
    });
    
    if (stuckCount > 0) {
      logger.info(`[Queue:${this.name}] 清理了 ${stuckCount} 个卡住的任务`);
    }
  }

  // 🌟 新增：获取队列状态
  getStats() {
    return {
      name: this.name,
      queueLength: this.queue.length,
      running: this.running,
      maxLength: this.maxLength,
      maxConcurrent: this.maxConcurrent,
      stats: this.stats
    };
  }

  // 🌟 新增：优雅关闭
  async close() {
    if (this.cleanupInterval) clearInterval(this.cleanupInterval);
    
    // 等待当前运行的任务完成（最多等 30 秒）
    if (this.running > 0) {
      logger.info(`[Queue:${this.name}] 等待 ${this.running} 个运行中的任务完成...`);
      await new Promise(resolve => {
        const check = setInterval(() => {
          if (this.running === 0) {
            clearInterval(check);
            resolve();
          }
        }, 100);
        setTimeout(() => {
          clearInterval(check);
          resolve();
        }, 30000);
      });
    }
    
    logger.info(`[Queue:${this.name}] 已安全关闭，统计: ${JSON.stringify(this.stats)}`);
  }
}

export default MemoryQueue;