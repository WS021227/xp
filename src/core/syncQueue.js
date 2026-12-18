import MemoryQueue from './memoryQueue.js';
import syncWorker from '../workers/sync.worker.js';

const syncQueue = new MemoryQueue('sync_queue', syncWorker, {
  maxConcurrent: 20,
  maxLength: 1000
});

export default syncQueue;
