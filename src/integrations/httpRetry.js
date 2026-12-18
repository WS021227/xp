import axiosRetry from 'axios-retry';

const idempotentMethods = new Set(['get', 'head', 'options', 'put', 'delete']);

export const retryIdempotentRequest = (error) => {
  const method = error.config?.method?.toLowerCase();
  return idempotentMethods.has(method) &&
    axiosRetry.isNetworkOrIdempotentRequestError(error);
};
