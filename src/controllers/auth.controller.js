/**
 * 飞书授权回调处理器
 * 1. 接收飞书回调请求，获取 code 和 state
 * 2. 用 code 换取 user_access_token
 * 3. 仅将 Token 缓存到进程内存
 * 4. 给浏览器返回一个友好的提示页面
 */
import tokenManager from '../integrations/feishu/tokenManager.js';
import messageSender from '../integrations/feishu/messageSender.js';
import {
  decodeOAuthState,
  encodeOAuthState,
  OAUTH_STATE_TTL_MS
} from '../integrations/feishu/oauthState.js';
import { completeAuthorizationCard } from '../services/asset.service.js';
import config from '../config/index.js';
import { logger } from '../utils/logger.js';
import {
  alreadyAuthorizedPage,
  authorizationSuccessPage,
  invalidStatePage
} from '../views/authPages.js';

// state 无法验证时，向浏览器显示统一的失效页面。
const sendInvalidStatePage = (res) => res.status(400).type('html').send(invalidStatePage);

// 解开授权 state，并确认其中包含有效的用户 ID。
const getIntent = (state, allowExpired = false) => {
  try {
    const intent = decodeOAuthState(state, { allowExpired });
    if (typeof intent?.openId !== 'string' || !intent.openId) return null;
    return intent;
  } catch {
    return null;
  }
};

// 根据授权 state 生成飞书登录地址。
const createFeishuOAuthUrl = (state) => {
  const authUrl = new URL(config.feishu.oauthUrl);
  authUrl.searchParams.set('app_id', config.feishu.appId);
  authUrl.searchParams.set('redirect_uri', config.feishu.redirectUri);
  authUrl.searchParams.set('state', state);
  authUrl.searchParams.set('response_type', 'code');
  return authUrl.toString();
};

// 为过期的授权流程生成一个新的有效 state。
const createFreshOAuthState = (openId) =>
  encodeOAuthState({ openId, issuedAt: Date.now() });

/** 检查用户是否已授权；未授权时跳转到飞书登录。 */
export const handleFeishuAuthorize = async (req, res) => {
  try {
    const intent = getIntent(req.query.state, true);
    if (!intent) return sendInvalidStatePage(res);

    const cachedToken = await tokenManager.getCachedUserToken(intent.openId);
    if (cachedToken) {
      await completeAuthorizationCard(req.query.state);
      await messageSender.sendText(intent.openId, '您已经授权过了', 'open_id');
      return res.type('html').send(alreadyAuthorizedPage);
    }

    const state = Date.now() - intent.issuedAt > OAUTH_STATE_TTL_MS
      ? createFreshOAuthState(intent.openId)
      : req.query.state;
    return res.redirect(createFeishuOAuthUrl(state));
  } catch (err) {
    logger.error(`[Auth] 授权入口处理失败: ${err.message}`);
    return res.status(500).send('授权失败');
  }
};

/** 用飞书返回的 code 换取并缓存用户凭证。 */
export const handleFeishuCallback = async (req, res) => {
  try {
    const { code, state } = req.query;
    const intent = getIntent(state, true);
    if (!intent) return sendInvalidStatePage(res);
    const { openId } = intent;

    const cachedToken = await tokenManager.getCachedUserToken(openId);
    if (cachedToken) {
      await completeAuthorizationCard(req.query.state);
      await messageSender.sendText(openId, '您已经授权过了', 'open_id');
      return res.type('html').send(alreadyAuthorizedPage);
    }

    if (Date.now() - intent.issuedAt > OAUTH_STATE_TTL_MS) {
      return res.redirect(createFeishuOAuthUrl(createFreshOAuthState(openId)));
    }

    // 1. 用 code 换取 user_access_token (调用飞书 API)
    const { token, expire } = await tokenManager.getUserTokenByCode(code);

    // 2. 将 Token 缓存到进程内存，有效期通常为 2 小时
    await tokenManager.cacheUserToken(openId, token, expire);
    await completeAuthorizationCard(state);
    
    logger.info('[Auth] 用户授权成功，Token 已缓存');

    // 3. 给浏览器返回一个友好的提示页面
    res.type('html').send(authorizationSuccessPage);

    // 4. (可选) 主动触发查询逻辑，把结果发给用户
    // await queryAndReplyAsset(openId, state_keyword);

  } catch (err) {
    logger.error(`[Auth] 回调处理失败: ${err.message}`);
    res.status(500).send('授权失败');
  }
};