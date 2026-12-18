/**
 * 飞书 API 客户端
 */
import axios from 'axios';
import axiosRetry from 'axios-retry';
import tokenManager from './tokenManager.js';
import config from '../../config/index.js';
import { logger } from '../../utils/logger.js';
import { retryIdempotentRequest } from '../httpRetry.js';

const feishuClient = axios.create({
  baseURL: config.feishu.apiBase,
  timeout: 5000,
});

// 配置重试
axiosRetry(feishuClient, {
  retries: 3,
  retryDelay: axiosRetry.exponentialDelay,
  retryCondition: retryIdempotentRequest
});

// 请求前加入飞书应用凭证。
feishuClient.interceptors.request.use(async (config) => {
  const token = await tokenManager.getTenantToken();
  config.headers.Authorization = `Bearer ${token}`;
  return config;
});

// 检查飞书业务状态码，并统一返回响应正文。
feishuClient.interceptors.response.use(
  (response) => {
    if (response.data.code !== 0) {
      logger.error(`[Feishu API] 业务错误: ${response.data.msg}`);
      throw new Error(`Feishu API error (${response.data.code}): ${response.data.msg}`);
    }
    return response.data;
  },
  (error) => {
    logger.error(`[Feishu API] 网络错误: ${error.message}`);
    return Promise.reject(error);
  }
);

export default feishuClient;