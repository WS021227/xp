/**
 * 飞书授权回调处理器
 * 1. 接收飞书回调请求，获取 code 和 state
 * 2. 用 code 换取 user_access_token
 * 3. 仅将 Token 缓存到进程内存
 * 4. 给浏览器返回一个友好的提示页面
 */
import tokenManager from '../integrations/feishu/tokenManager.js';
import messageSender from '../integrations/feishu/messageSender.js';
import { decodeOAuthState } from '../integrations/feishu/oauthState.js';
import { completeAuthorizationCard } from '../services/asset.service.js';
import config from '../config/index.js';
import { logger } from '../utils/logger.js';

const renderAuthPage = ({ title, icon, iconClass, description, steps, note }) => `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${title}</title>
  <style>
    * { box-sizing: border-box; }
    body {
      margin: 0;
      min-height: 100vh;
      display: grid;
      place-items: center;
      padding: 24px;
      background: #f3f6fb;
      color: #1f2937;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "Microsoft YaHei", sans-serif;
    }
    main {
      width: 100%;
      max-width: 440px;
      padding: 36px 32px;
      border: 1px solid #e8edf4;
      border-radius: 20px;
      background: #fff;
      box-shadow: 0 16px 48px rgba(31, 41, 55, .08);
      text-align: center;
    }
    .icon {
      width: 56px;
      height: 56px;
      display: grid;
      place-items: center;
      margin: 0 auto 20px;
      border-radius: 50%;
      font-size: 28px;
      font-weight: 700;
    }
    .icon--warning { background: #fff4e5; color: #c77700; }
    .icon--success { background: #e8f7ee; color: #16834a; }
    h1 { margin: 0 0 12px; font-size: 23px; }
    p { margin: 0; color: #5b6472; line-height: 1.7; }
    ol {
      margin: 24px 0 0;
      padding: 16px 18px 16px 42px;
      border-radius: 12px;
      background: #f7f9fc;
      color: #374151;
      text-align: left;
      line-height: 1.9;
    }
    .note { margin-top: 20px; color: #87909e; font-size: 13px; }
    @media (max-width: 480px) {
      main { padding: 30px 22px; }
      h1 { font-size: 21px; }
    }
  </style>
</head>
<body>
  <main>
    <div class="icon ${iconClass}" aria-hidden="true">${icon}</div>
    <h1>${title}</h1>
    <p>${description}</p>
    <ol>${steps.map(step => `<li>${step}</li>`).join('')}</ol>
    <p class="note">${note}</p>
  </main>
</body>
</html>`;

const invalidStatePage = renderAuthPage({
  title: '授权链接已失效',
  icon: '!',
  iconClass: 'icon--warning',
  description: '为了保护你的账号，此授权链接已过期或无法验证。',
  steps: ['返回飞书聊天', '重新发送“查询资产”', '点击新生成的授权卡片'],
  note: '请使用最新的授权卡片完成操作。'
});
const authorizationSuccessPage = renderAuthPage({
  title: '授权成功',
  icon: '&#10003;',
  iconClass: 'icon--success',
  description: '你的飞书身份已完成授权，可以返回聊天继续使用资产查询服务。',
  steps: ['返回飞书聊天', '再次发送“查询资产”', '机器人将为你查询名下资产'],
  note: '授权完成，可以关闭此页面。'
});
const alreadyAuthorizedPage = renderAuthPage({
  title: '您已经授权过了',
  icon: '&#10003;',
  iconClass: 'icon--success',
  description: '你的飞书身份授权仍然有效，无需重复授权。',
  steps: ['返回飞书聊天', '再次发送“查询资产”', '机器人将为你查询名下资产'],
  note: '授权状态有效，可以关闭此页面。'
});

const sendInvalidStatePage = (res) => res.status(400).type('html').send(invalidStatePage);

const getValidIntent = (state) => {
  try {
    const intent = decodeOAuthState(state);
    if (typeof intent?.openId !== 'string' || !intent.openId) return null;
    return intent;
  } catch {
    return null;
  }
};

export const handleFeishuAuthorize = async (req, res) => {
  try {
    const intent = getValidIntent(req.query.state);
    if (!intent) return sendInvalidStatePage(res);

    const cachedToken = await tokenManager.getCachedUserToken(intent.openId);
    if (cachedToken) {
      await completeAuthorizationCard(req.query.state);
      await messageSender.sendText(intent.openId, '您已经授权过了', 'open_id');
      return res.type('html').send(alreadyAuthorizedPage);
    }

    const authUrl = new URL(config.feishu.oauthUrl);
    authUrl.searchParams.set('app_id', config.feishu.appId);
    authUrl.searchParams.set('redirect_uri', config.feishu.redirectUri);
    authUrl.searchParams.set('state', req.query.state);
    authUrl.searchParams.set('response_type', 'code');
    return res.redirect(authUrl.toString());
  } catch (err) {
    logger.error(`[Auth] 授权入口处理失败: ${err.message}`);
    return res.status(500).send('授权失败');
  }
};

export const handleFeishuCallback = async (req, res) => {
  try {
    const { code, state } = req.query;
    const intent = getValidIntent(state);
    if (!intent) return sendInvalidStatePage(res);
    const { openId } = intent;

    const cachedToken = await tokenManager.getCachedUserToken(openId);
    if (cachedToken) {
      await completeAuthorizationCard(req.query.state);
      await messageSender.sendText(openId, '您已经授权过了', 'open_id');
      return res.type('html').send(alreadyAuthorizedPage);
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