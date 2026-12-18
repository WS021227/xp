import { logger } from '../utils/logger.js';

/**
 * 基于令牌桶的 API 限流器
 * 用于防止瞬间大量请求打挂外部 API（如飞书、采购平台、资管平台）
 */
class RateLimiter {
    /**
     * @param {string} name - 限流器名称（用于日志）
     * @param {number} maxQPS - 允许的最大每秒请求数
     * @param {number} maxQueueSize - 最大等待队列长度（超过则直接拒绝）
     */
    constructor(name, maxQPS, maxQueueSize = 100) {
        this.name = name;
        this.maxQPS = maxQPS;
        this.interval = 1000 / maxQPS; // 每个请求之间的最小间隔(毫秒)
        this.maxQueueSize = maxQueueSize;

        this.lastRun = 0;
        this.queue = [];
        this.queueHead = 0;
        this.isProcessing = false;

        this.stats = {
            totalRejected: 0
        };
    }

    /**
     * 获取执行令牌
     * 如果当前 QPS 过高，会自动等待；如果队列满了，会直接拒绝
     * @returns {Promise<boolean>} - true 表示获取成功，false 表示被拒绝
     */
    async acquire() {
        // 背压保护：队列太长直接拒绝，防止内存撑爆
        if (this._queueLength() >= this.maxQueueSize) {
            this.stats.totalRejected++;
            if (this.stats.totalRejected === 1 || this.stats.totalRejected % 100 === 0) {
                logger.warn(`[RateLimiter:${this.name}] 等待队列已满，累计拒绝: ${this.stats.totalRejected}`);
            }
            return false;
        }

        const startTime = Date.now();
        const queuePosition = this._queueLength() + 1;

        if (queuePosition > 1) {
            logger.debug(`[RateLimiter:${this.name}] 请求进入队列，当前位置: ${queuePosition}`);
        }

        return new Promise((resolve) => {
            this.queue.push({ resolve, startTime });
            this._processQueue();
        });
    }

    _processQueue() {
        if (this.isProcessing || this._queueLength() === 0) return;

        this.isProcessing = true;
        const now = Date.now();
        const waitTime = Math.max(0, this.lastRun + this.interval - now);

        const execute = () => {
            const item = this.queue[this.queueHead++];
            if (this.queueHead >= 128 && this.queueHead * 2 >= this.queue.length) {
                this.queue = this.queue.slice(this.queueHead);
                this.queueHead = 0;
            }
            this.lastRun = Date.now();

            const actualWait = Date.now() - item.startTime;
            if (actualWait > 50) { // 只打印等待超过50ms的请求
                logger.debug(`[RateLimiter:${this.name}] 请求放行，等待时间: ${actualWait}ms`);
            }

            item.resolve(true);
            this.isProcessing = false;

            // 处理下一个
            if (this._queueLength() > 0) {
                setImmediate(() => this._processQueue());
            }
        };

        if (waitTime > 0) {
            setTimeout(execute, waitTime);
        } else {
            execute();
        }
    }

    _queueLength() {
        return this.queue.length - this.queueHead;
    }

}

// 飞书消息发送按 2 QPS 限流，并限制等待队列长度。
export const feishuLimiter = new RateLimiter('feishu', 2, 200);