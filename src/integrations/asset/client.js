/**
 * 资管平台 API 客户端
 */
import axios from 'axios';
import axiosRetry from 'axios-retry';
import tokenManager from '../feishu/tokenManager.js';
import config from '../../config/index.js';
import { logger } from '../../utils/logger.js';

const assetClient = axios.create({
  baseURL: config.asset.baseUrl, // 读取 .env 中的 ASSET_API_BASE
  timeout: 10000,
});

// 配置请求失败自动重试
axiosRetry(assetClient, { retries: 2 });

// 核心拦截器：自动注入飞书 Token 以通过资管平台的 SSO 鉴权
assetClient.interceptors.request.use(async (reqConfig) => {
  const feishuToken = await tokenManager.getTenantToken();
  const headerName = config.authHeaderName || 'Authorization';
  reqConfig.headers[headerName] = `Bearer ${feishuToken}`;
  
  logger.info(`[Asset] 发起请求: ${reqConfig.method.toUpperCase()} ${reqConfig.url}`);
  return reqConfig;
});

assetClient.interceptors.response.use(
  (res) => res.data,
  (err) => {
    logger.error(`[Asset] 请求失败: ${err.message}`);
    return Promise.reject(err);
  }
);

export default assetClient;