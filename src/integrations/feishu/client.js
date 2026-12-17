/**
 * 飞书 API 客户端
 */
import axios from 'axios';
import axiosRetry from 'axios-retry';
import tokenManager from './tokenManager.js';
import config from '../../config/index.js';
import { logger } from '../../utils/logger.js';

const feishuClient = axios.create({
  baseURL: config.feishu.apiBase,
  timeout: 5000,
});

// 配置重试
axiosRetry(feishuClient, { retries: 3, retryDelay: axiosRetry.exponentialDelay });

// 请求拦截器：自动注入飞书 Token
feishuClient.interceptors.request.use(async (config) => {
  const token = await tokenManager.getTenantToken();
  config.headers.Authorization = `Bearer ${token}`;
  return config;
});

// 响应拦截器：统一处理飞书业务错误
feishuClient.interceptors.response.use(
  (response) => {
    if (response.data.code !== 0) {
      logger.error(`[Feishu API] 业务错误: ${response.data.msg}`);
    }
    return response.data;
  },
  (error) => {
    logger.error(`[Feishu API] 网络错误: ${error.message}`);
    return Promise.reject(error);
  }
);

export default feishuClient;