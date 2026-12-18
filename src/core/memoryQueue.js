import { logger } from '../utils/logger.js';

class MemoryQueue {
  // 保存队列配置，并初始化等待中的任务和统计数据。
  constructor(name, handler, options = {}) {
    this.name = name;
    this.handler = handler;
    this.maxConcurrent = options.maxConcurrent || 20;
    this.maxLength = options.maxLength || 1000;
    this.taskTimeout = options.taskTimeout || 60 * 1000;

    this.running = 0;
    this.queue = [];
    this.queueHead = 0;
    this.closed = false;

    this.stats = {
      totalAdded: 0,
      totalCompleted: 0,
      totalFailed: 0,
      totalTimeout: 0,
      totalRejected: 0
    };
  }

  // 新增一个任务；队列已关闭或已满时返回 false。
  add(jobName, data) {
    if (this.closed || this._queueLength() >= this.maxLength) {
      this.stats.totalRejected++;
      if (this.stats.totalRejected === 1 || this.stats.totalRejected % 100 === 0) {
        logger.warn(`[Queue:${this.name}] 拒绝入队，等待队列长度: ${this._queueLength()}，累计拒绝: ${this.stats.totalRejected}`);
      }
      return false;
    }

    const job = {
      id: `${Date.now()}_${Math.random().toString(36).substr(2, 5)}`,
      name: jobName,
      data
    };

    this.queue.push(job);
    this.stats.totalAdded++;
    this._process();
    return job.id;
  }

  // 返回当前还未开始处理的任务数。
  _queueLength() {
    return this.queue.length - this.queueHead;
  }

  // 从队头取出一个任务，并在必要时压缩已处理的数组空间。
  _dequeue() {
    const job = this.queue[this.queueHead++];
    if (this.queueHead >= 1024 && this.queueHead * 2 >= this.queue.length) {
      this.queue = this.queue.slice(this.queueHead);
      this.queueHead = 0;
    }
    return job;
  }

  // 在并发数量允许时持续启动等待任务。
  _process() {
    while (this.running < this.maxConcurrent && this._queueLength() > 0) {
      const job = this._dequeue();
      this.running++;

      const timeoutId = setTimeout(() => {
        this.stats.totalTimeout++;
        logger.error(`[Queue:${this.name}] 任务超时(${this.taskTimeout}ms): ${job.id}`);
      }, this.taskTimeout);

      Promise.resolve()
        .then(() => this.handler(job))
        .then(() => {
          this.stats.totalCompleted++;
        })
        .catch(err => {
          this.stats.totalFailed++;
          logger.error(`[Queue:${this.name}] 任务失败: ${job.id}`, err);
        })
        .finally(() => {
          clearTimeout(timeoutId);
          this.running--;
          this._process();
        });
    }
  }

  // 返回队列长度、运行数和累计处理结果。
  getStats() {
    return {
      name: this.name,
      queueLength: this._queueLength(),
      running: this.running,
      maxLength: this.maxLength,
      maxConcurrent: this.maxConcurrent,
      stats: { ...this.stats }
    };
  }

  // 停止接收新任务，并等待当前任务处理完毕。
  async close() {
    this.closed = true;
    const deadline = Date.now() + 30000;

    while (this.running > 0 || this._queueLength() > 0) {
      if (Date.now() >= deadline) {
        logger.error(`[Queue:${this.name}] 关闭等待超时，剩余运行中任务: ${this.running}，排队任务: ${this._queueLength()}`);
        return false;
      }
      await new Promise(resolve => setTimeout(resolve, 100));
    }

    logger.info(`[Queue:${this.name}] 已安全关闭，统计: ${JSON.stringify(this.stats)}`);
    return true;
  }
}

export default MemoryQueue;