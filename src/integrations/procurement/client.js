/**
 * 采购平台 API 客户端
 */
import axios from 'axios';
import axiosRetry from 'axios-retry';
import tokenManager from '../feishu/tokenManager.js';
import config from '../../config/index.js';
import { logger } from '../../utils/logger.js';
import { retryIdempotentRequest } from '../httpRetry.js';

const procurementClient = axios.create({
  baseURL: config.procurement.baseUrl, // 读取 .env 中的 PROCUREMENT_API_BASE
  timeout: 10000,
});

axiosRetry(procurementClient, { retries: 2, retryCondition: retryIdempotentRequest });

// 每次请求前加入飞书应用凭证，供采购平台识别机器人身份。
procurementClient.interceptors.request.use(async (reqConfig) => {
  const feishuToken = await tokenManager.getTenantToken();
  const headerName = config.authHeaderName || 'Authorization';
  reqConfig.headers[headerName] = `Bearer ${feishuToken}`;
  
  logger.info(`[Procurement] 发起请求: ${reqConfig.method.toUpperCase()} ${reqConfig.url}`);
  return reqConfig;
});

// 成功时只返回接口正文，失败时记录日志并继续抛出错误。
procurementClient.interceptors.response.use(
  (res) => res.data,
  (err) => {
    logger.error(`[Procurement] 请求失败: ${err.message}`);
    return Promise.reject(err);
  }
);

export default procurementClient;