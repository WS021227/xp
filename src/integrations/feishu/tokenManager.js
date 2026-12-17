/**
 * 飞书 Token 管理器
 * 1. 应用身份 Token (tenant_access_token)
 *    用于机器人主动发消息、调用不需要用户身份的 API
 * 2. 用户身份 Token (user_access_token)
 *    用于代表具体员工调用资产平台等强校验系统
 */
import axios from 'axios';
import config from '../../config/index.js';
import store from '../../core/store/index.js';
import { logger } from '../../utils/logger.js';

const FEISHU_TENANT_TOKEN_KEY = 'feishu_tenant_token';

class FeishuTokenManager {
  constructor() {
    this.isRefreshing = false;
  }

  // ==========================================
  // 1. 应用身份 Token (tenant_access_token)
  // 用于机器人主动发消息、调用不需要用户身份的 API
  // ==========================================
  async getTenantToken() {
    logger.info('[Feishu] getTenantToken: 开始获取应用 Token...');

    // 1. 检查缓存
    const cached = await store.get(FEISHU_TENANT_TOKEN_KEY);
    if (cached && cached.expireAt > Date.now()) {
      logger.info('[Feishu] getTenantToken: 命中缓存，直接返回');
      console.log(`[Feishu Debug] 缓存 Token: ${cached.token}`);
      return cached.token;
    }
    logger.info('[Feishu] getTenantToken: 缓存未命中或已过期，准备请求飞书 API');

    // 2. 打印配置，确认 .env 是否真的读进来了
    logger.info(`[Feishu Debug] appId: "${config.feishu.appId}"`);
    logger.info(`[Feishu Debug] appSecret 长度: ${config.feishu.appSecret ? config.feishu.appSecret.length : 0}`);

    if (!config.feishu.appId || !config.feishu.appSecret) {
      throw new Error('FEISHU_APP_ID 或 FEISHU_APP_SECRET 未配置，请检查 .env 文件！');
    }

    if (this.isRefreshing) {
      logger.info('[Feishu] getTenantToken: 正在刷新中，等待 100ms...');
      await new Promise(resolve => setTimeout(resolve, 100));
      return this.getTenantToken();
    }

    this.isRefreshing = true;
    try {
      const tokenUrl = `${config.feishu.apiBase}/auth/v3/tenant_access_token/internal`;
      logger.info(`[Feishu] 请求 URL: ${tokenUrl}`);

      const res = await axios.post(tokenUrl, {
        app_id: config.feishu.appId,
        app_secret: config.feishu.appSecret
      }, {
        headers: { 'Content-Type': 'application/json' }
      });

      // 🌟 核弹级日志：打印飞书返回的完整原始数据
      logger.info('[Feishu] 飞书 API 原始响应:', JSON.stringify(res.data, null, 2));

      if (res.data.code !== 0) {
        throw new Error(`飞书应用 Token 获取失败: ${res.data.msg} (code: ${res.data.code})`);
      }

      // 🌟 兼容处理：飞书有时返回 tenant_access_token，有时返回 app_access_token
      const token = res.data.tenant_access_token || res.data.app_access_token;

      if (!token) {
        logger.error('[Feishu] 致命错误：飞书返回了 code 0，但没有 token 字段！完整响应:', res.data);
        throw new Error('飞书返回数据异常，未找到 token 字段');
      }

      const expire = res.data.expire || 7200;

      await store.set(FEISHU_TENANT_TOKEN_KEY, {
        token,
        expireAt: Date.now() + (expire - 300) * 1000
      }, expire);

      logger.info(`[Feishu] ✅ 新应用 Token 获取并缓存成功，长度: ${token.length}`);
      return token;

    } catch (err) {
      logger.error('[Feishu] getTenantToken 捕获到异常:', {
        message: err.message,
        status: err.response?.status,
        responseData: err.response?.data
      });
      throw err;
    } finally {
      this.isRefreshing = false;
    }
  }

  // ==========================================
  // 2. 获取用户身份 Token (user_access_token)
  // 用于代表具体员工调用资产平台等强校验系统
  // ==========================================

  /**
   * 用 OAuth 授权码 (code) 换取用户的 user_access_token
   * @param {string} code - 飞书回调传回来的授权码
   */
  async getUserTokenByCode(code) {
    logger.info('[Feishu] 正在用 code 换取 user_access_token...');

    try {
      // 1. 复用已有的 tenant_access_token (它就是 app_access_token)
      const appAccessToken = await this.getTenantToken();
      logger.info('[Feishu] ✅ 已获取 app_access_token');

      // 2. 使用标准的 user_access_token 接口 (直接写死，杜绝配置干扰)
      const requestUrl = 'https://open.feishu.cn/open-apis/authen/v1/access_token';
      logger.info(`[Feishu] 请求 URL: ${requestUrl}`);

      // 3. 发起请求 (必须使用 Bearer 鉴权)
      const userTokenRes = await axios.post(
        requestUrl,
        {
          grant_type: 'authorization_code',
          code: code
        },
        {
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${appAccessToken}`
          }
        }
      );

      // 4. 校验结果
      if (userTokenRes.data.code !== 0) {
        throw new Error(`换取用户 Token 失败: ${userTokenRes.data.msg} (code: ${userTokenRes.data.code})`);
      }

      const data = userTokenRes.data.data;
      logger.info('[Feishu] ✅ user_access_token 获取成功');

      return {
        token: data.access_token,
        expire: data.expires_in,
        refresh_token: data.refresh_token
      };

    } catch (err) {
      logger.error('[Feishu] 换取 Token 失败:', {
        message: err.message,
        status: err.response?.status,
        responseData: err.response?.data,
        requestUrl: err.config?.url
      });
      throw err;
    }
  }

  /**
   * 从缓存中获取指定用户的 Token
   * @param {string} openId - 用户的飞书 open_id
   * @returns {string|null} - 返回 token 字符串，如果不存在或过期则返回 null
   */
  async getCachedUserToken(openId) {
    const cacheKey = `user_token_${openId}`;
    const cached = await store.get(cacheKey);

    if (cached && cached.expireAt > Date.now()) {
      return cached.token;
    }

    return null; // 返回 null 表示未授权或已过期
  }

  /**
   * 缓存用户的 Token
   * @param {string} openId - 用户的飞书 open_id
   * @param {string} token - user_access_token
   * @param {number} expireSeconds - 过期时间(秒)
   */
  async cacheUserToken(openId, token, expireSeconds) {
    const cacheKey = `user_token_${openId}`;
    await store.set(cacheKey, {
      token,
      expireAt: Date.now() + (expireSeconds - 300) * 1000 // 提前 5 分钟过期
    }, expireSeconds);

    logger.info(`[Feishu] 用户 ${openId} 的 Token 已缓存，有效期 ${expireSeconds} 秒`);
  }
}

export default new FeishuTokenManager();