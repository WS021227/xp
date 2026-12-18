/**
 * 资管平台 API 客户端
 */
import axios from 'axios';
import axiosRetry from 'axios-retry';
import tokenManager from '../feishu/tokenManager.js';
import config from '../../config/index.js';
import { logger } from '../../utils/logger.js';
import { retryIdempotentRequest } from '../httpRetry.js';

const assetClient = axios.create({
  baseURL: config.asset.baseUrl, // 读取 .env 中的 ASSET_API_BASE
  timeout: 10000,
});

// 配置请求失败自动重试
axiosRetry(assetClient, { retries: 2, retryCondition: retryIdempotentRequest });

// 核心拦截器：自动注入飞书 Token 以通过资管平台的 SSO 鉴权
assetClient.interceptors.request.use(async (reqConfig) => {
  const openId = reqConfig.openId;
  delete reqConfig.openId;

  const feishuToken = openId
    ? await tokenManager.getCachedUserToken(openId)
    : await tokenManager.getTenantToken();
  if (!feishuToken) {
    throw new Error(openId ? '用户 Token 不存在，请重新授权' : '应用 Token 获取失败');
  }

  const headerName = config.authHeaderName || 'Authorization';
  reqConfig.headers[headerName] = `Bearer ${feishuToken}`;
  
  logger.debug(`[Asset] 发起请求: ${reqConfig.method.toUpperCase()} ${reqConfig.url}`);
  return reqConfig;
});

// 成功时只返回接口正文，失败时记录日志并继续抛出错误。
assetClient.interceptors.response.use(
  (res) => res.data,
  (err) => {
    logger.error(`[Asset] 请求失败: ${err.message}`);
    return Promise.reject(err);
  }
);

export default assetClient;