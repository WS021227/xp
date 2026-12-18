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

        // 统计信息
        this.stats = {
            totalAcquired: 0,      // 成功获取令牌的次数
            totalRejected: 0,      // 被拒绝的次数（队列满）
            totalWaitTime: 0,      // 总等待时间(毫秒)
            maxWaitTime: 0         // 最大等待时间(毫秒)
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

            // 统计等待时间
            const actualWait = Date.now() - item.startTime;
            if (actualWait > 50) { // 只打印等待超过50ms的请求
                logger.debug(`[RateLimiter:${this.name}] 请求放行，等待时间: ${actualWait}ms`);
            }
            this.stats.totalAcquired++;
            this.stats.totalWaitTime += actualWait;
            if (actualWait > this.stats.maxWaitTime) {
                this.stats.maxWaitTime = actualWait;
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

    /**
     * 获取限流器状态（用于监控）
     */
    getStats() {
        const avgWaitTime = this.stats.totalAcquired > 0
            ? (this.stats.totalWaitTime / this.stats.totalAcquired).toFixed(2)
            : 0;

        return {
            name: this.name,
            maxQPS: this.maxQPS,
            currentQueueSize: this._queueLength(),
            isProcessing: this.isProcessing,
            stats: {
                ...this.stats,
                avgWaitTime: `${avgWaitTime}ms`
            }
        };
    }
}

// 导出预配置的限流器实例
// 根据飞书官方文档，API 限流通常是 50 QPS，我们保守设置为 30 QPS
export const feishuLimiter = new RateLimiter('feishu', 2, 200);

// 采购平台通常限流更严格，设置为 10 QPS
export const procurementLimiter = new RateLimiter('procurement', 10, 100);

// 资管平台设置为 20 QPS
export const assetLimiter = new RateLimiter('asset', 20, 100);

// 导出类本身，方便自定义
export { RateLimiter };