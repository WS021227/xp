import axiosRetry from 'axios-retry';

const idempotentMethods = new Set(['get', 'head', 'options', 'put', 'delete']);

// 只重试可安全重复执行的请求，避免重复创建订单等副作用。
export const retryIdempotentRequest = (error) => {
  const method = error.config?.method?.toLowerCase();
  return idempotentMethods.has(method) &&
    axiosRetry.isNetworkOrIdempotentRequestError(error);
};
