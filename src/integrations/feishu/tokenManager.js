/**
 * 飞书 Token 管理器
 * 1. 应用身份 Token (tenant_access_token)
 *    用于机器人主动发消息、调用不需要用户身份的 API
 * 2. 用户身份 Token (user_access_token)
 *    用于代表具体员工调用资产平台等强校验系统
 */
import axios from 'axios';
import { createHmac } from 'crypto';
import config from '../../config/index.js';
import store from '../../core/store/index.js';
import { logger } from '../../utils/logger.js';

const FEISHU_TENANT_TOKEN_KEY = 'feishu_tenant_token';

class FeishuTokenManager {
  // 初始化 Token 缓存和并发刷新状态。
  constructor() {
    this.tenantTokenRefresh = null;
    this.tokenCache = new Map();
    this.lastUserTokenPruneAt = 0;
  }

  // ==========================================
  // 1. 应用身份 Token (tenant_access_token)
  // 用于机器人主动发消息、调用不需要用户身份的 API
  // ==========================================
  // 返回有效的应用 Token；多个并发请求会共用一次刷新。
  async getTenantToken() {
    const cached = this.tokenCache.get(FEISHU_TENANT_TOKEN_KEY);
    if (cached && cached.expireAt > Date.now()) {
      logger.debug('[Feishu] 命中应用 Token 缓存');
      return cached.token;
    }

    if (!this.tenantTokenRefresh) {
      this.tenantTokenRefresh = this._refreshTenantToken()
        .finally(() => {
          this.tenantTokenRefresh = null;
        });
    }

    return this.tenantTokenRefresh;
  }

  // 向飞书申请新的应用 Token，并缓存到当前进程。
  async _refreshTenantToken() {
    if (!config.feishu.appId || !config.feishu.appSecret) {
      throw new Error('FEISHU_APP_ID 或 FEISHU_APP_SECRET 未配置，请检查 .env 文件！');
    }

    try {
      const tokenUrl = `${config.feishu.apiBase}/auth/v3/tenant_access_token/internal`;

      const res = await axios.post(tokenUrl, {
        app_id: config.feishu.appId,
        app_secret: config.feishu.appSecret
      }, {
        headers: { 'Content-Type': 'application/json' }
      });

      logger.info('[Feishu] 已收到应用 Token 响应');

      if (res.data.code !== 0) {
        throw new Error(`飞书应用 Token 获取失败: ${res.data.msg} (code: ${res.data.code})`);
      }

      // 🌟 兼容处理：飞书有时返回 tenant_access_token，有时返回 app_access_token
      const token = res.data.tenant_access_token || res.data.app_access_token;

      if (!token) {
        logger.error('[Feishu] 飞书返回成功状态但没有 Token 字段');
        throw new Error('飞书返回数据异常，未找到 token 字段');
      }

      const expire = res.data.expire || 7200;

      const expireAt = Date.now() + (expire - 300) * 1000;
      await store.set('feishu_tenant_token_expiry', { expireAt }, expire);
      this.tokenCache.set(FEISHU_TENANT_TOKEN_KEY, { token, expireAt });

      logger.debug('[Feishu] 应用 Token 已刷新');
      return token;

    } catch (err) {
      logger.error('[Feishu] getTenantToken 捕获到异常:', {
        message: err.message,
        status: err.response?.status
      });
      throw err;
    }
  }

  // ==========================================
  // 2. 获取用户身份 Token (user_access_token)
  // 用于代表具体员工调用资产平台等强校验系统
  // ==========================================

  /**
   * 根据飞书回调的 code 获取当前用户的访问凭证。
   * @param {string} code - 飞书回调传回来的授权码
   */
  async getUserTokenByCode(code) {
    if (typeof code !== 'string' || code.length === 0) {
      throw new Error('缺少有效的飞书授权码');
    }

    try {
      // 1. 复用已有的 tenant_access_token (它就是 app_access_token)
      const appAccessToken = await this.getTenantToken();

      // 2. 使用标准的 user_access_token 接口 (直接写死，杜绝配置干扰)
      const requestUrl = 'https://open.feishu.cn/open-apis/authen/v1/access_token';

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
      const expire = Number(data?.expires_in);
      if (!data?.access_token || !Number.isFinite(expire) || expire <= 0) {
        throw new Error('飞书用户 Token 响应缺少有效凭证或过期时间');
      }

      return {
        token: data.access_token,
        expire,
        refresh_token: data.refresh_token
      };

    } catch (err) {
      logger.error('[Feishu] 换取 Token 失败:', {
        message: err.message,
        status: err.response?.status,
        requestUrl: err.config?.url
      });
      throw err;
    }
  }

  /**
   * 返回未过期的用户凭证；没有凭证或已过期时返回 null。
   * @param {string} openId - 用户的飞书 open_id
   * @returns {string|null} - 返回 token 字符串，如果不存在或过期则返回 null
   */
  async getCachedUserToken(openId) {
    this._pruneExpiredUserTokens();
    const cached = this.tokenCache.get(`user_token_${openId}`);

    if (cached && cached.expireAt > Date.now()) {
      return cached.token;
    }

    this.tokenCache.delete(`user_token_${openId}`);
    return null; // 返回 null 表示未授权或已过期
  }

  /**
   * 只把凭证放在内存中，并单独保存其过期时间。
   * @param {string} openId - 用户的飞书 open_id
   * @param {string} token - user_access_token
   * @param {number} expireSeconds - 过期时间(秒)
   */
  async cacheUserToken(openId, token, expireSeconds) {
    if (typeof openId !== 'string' || !openId || typeof token !== 'string' || !token) {
      throw new Error('用户 ID 和 Token 均不能为空');
    }
    if (!Number.isFinite(expireSeconds) || expireSeconds <= 0) {
      throw new Error('用户 Token 过期时间无效');
    }

    this._pruneExpiredUserTokens();
    const expireAt = Date.now() + expireSeconds * 1000;

    // 仅持久化过期时间；对用户 ID 做摘要，避免将其写入本地缓存键。
    const userKeyHash = createHmac('sha256', config.feishu.appSecret).update(openId).digest('hex');
    await store.set(`feishu_user_token_expiry_${userKeyHash}`, { expireAt }, expireSeconds);
    this.tokenCache.set(`user_token_${openId}`, { token, expireAt });

    logger.info(`[Feishu] 用户 Token 已缓存，有效期 ${expireSeconds} 秒`);
  }

  // 定期清除内存中已经过期的用户凭证。
  _pruneExpiredUserTokens() {
    const now = Date.now();
    if (now - this.lastUserTokenPruneAt < 5 * 60 * 1000) return;
    this.lastUserTokenPruneAt = now;

    for (const [key, cached] of this.tokenCache.entries()) {
      if (key.startsWith('user_token_') && cached.expireAt <= now) {
        this.tokenCache.delete(key);
      }
    }
  }
}

export default new FeishuTokenManager();