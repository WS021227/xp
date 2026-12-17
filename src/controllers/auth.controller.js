/**
 * 飞书授权回调处理器
 * 1. 接收飞书回调请求，获取 code 和 state
 * 2. 用 code 换取 user_access_token
 * 3. 将 Token 缓存到本地 (内存/MongoDB)
 * 4. 给浏览器返回一个友好的提示页面
 */
import tokenManager from '../integrations/feishu/tokenManager.js';
import { logger } from '../utils/logger.js';

export const handleFeishuCallback = async (req, res) => {
  try {
    const { code, state } = req.query;
    const openId = state; // state 里存的是用户的 open_id

    // 1. 用 code 换取 user_access_token (调用飞书 API)
    const { token, expire } = await tokenManager.getUserTokenByCode(code);

    // 2. 将 Token 缓存到本地 (内存/MongoDB)，有效期通常为 2 小时
    await tokenManager.cacheUserToken(openId, token, expire);
    
    logger.info(`[Auth] 用户 ${openId} 授权成功，Token 已缓存`);

    // 3. 给浏览器返回一个友好的提示页面
    res.send(`
      <html><body style="text-align:center; padding:50px; font-family:sans-serif;">
        <h2>✅ 授权成功！</h2>
        <p>请返回飞书聊天界面，机器人正在为您查询资产...</p>
      </body></html>
    `);

    // 4. (可选) 主动触发查询逻辑，把结果发给用户
    // await queryAndReplyAsset(openId, state_keyword);

  } catch (err) {
    logger.error(`[Auth] 回调处理失败: ${err.message}`);
    res.status(500).send('授权失败');
  }
};