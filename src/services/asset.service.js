/**
 * @file dual-mode/src/services/asset.service.js
 * @description 资产服务，负责处理用户查询资产的请求，包括授权检查和资产查询
 * @author dual-mode
 * @license MIT
 */
import assetClient from '../integrations/asset/client.js';
import messageSender from '../integrations/feishu/messageSender.js';
import tokenManager from '../integrations/feishu/tokenManager.js';
import config from '../config/index.js';
import { logger } from '../utils/logger.js';

/**
 * 核心入口：处理用户查询资产的请求
 * 逻辑：检查用户是否已授权 -> 未授权发卡片 / 已授权直接查
 */
export const queryMyAssets = async (chatId, senderId, keyword) => {
  logger.info(`[AssetService] 收到查询请求，用户: ${senderId}, 关键词: ${keyword || '全部'}`);

  // 1. 检查该用户是否已经授权过 (有无 user_access_token)
  const userToken = await tokenManager.getCachedUserToken(senderId);

  if (!userToken) {
    // 分支 A：未授权，发送授权卡片
    logger.info(`[AssetService] 用户 ${senderId} 未授权，发送授权卡片`);
    await sendAuthCard(chatId, senderId, keyword);
    return; // 终止执行，等待用户点击卡片授权
  }

  // 分支 B：已授权，直接查询资产并回复
  logger.info(`[AssetService] 用户已授权，开始查询资产`);
  await fetchAndReplyAssets(chatId, senderId, keyword);
};

/**
 * 构造并发送飞书授权卡片
 */
async function sendAuthCard(chatId, openId, keyword) {
  // 关键：把用户的意图编码到 state 参数中 (Base64 编码)
  // 这样授权回调时，Node 端就能知道是谁、想查什么、回复到哪里
  const intent = {
    openId,
    chatId,
    keyword: keyword || '',
    timestamp: Date.now()
  };
  const stateBase64 = Buffer.from(JSON.stringify(intent)).toString('base64');

  // 构造飞书 OAuth 授权 URL
  const authUrl = [
    config.feishu.oauthUrl,
    `?app_id=${config.feishu.appId}`,
    `&redirect_uri=${encodeURIComponent(config.feishu.redirectUri)}`,
    `&state=${stateBase64}`,
    `&response_type=code`
  ].join('');

  logger.info(`[AssetService] 授权 URL: ${authUrl}`);

  // 构造飞书消息卡片 JSON (经过验证的安全结构)
  const cardJson = {
    header: {
      title: {
        tag: "plain_text",
        content: "需要您的身份授权"
      },
      template: "blue"
    },
    elements: [
      {
        tag: "div",
        text: {
          tag: "lark_md",
          content: "为了查询您名下的资产，在下需要获取您的飞书身份授权。\n\n**授权说明：**\n- 仅用于识别您的身份\n- Token 有效期 2 小时\n- 放心，拿了也没什么用"
        }
      },
      {
        tag: "hr"
      },
      {
        tag: "action",
        actions: [
          {
            tag: "button",
            text: {
              tag: "plain_text",
              content: "点击一键授权"
            },
            type: "primary",
            url: authUrl // 点击后跳转到飞书授权页
          }
        ]
      }
    ]
  };

  await messageSender.sendCard(chatId, cardJson);
  logger.info(`[AssetService] 授权卡片已发送给用户 ${openId}`);
}

/**
 * 调用资产平台 API 查询资产，并将结果回复给用户
 * 这个方法会被两个地方调用：
 * 1. 用户发消息时，如果已授权，直接调用
 * 2. OAuth 回调成功后，自动调用
 */
export const fetchAndReplyAssets = async (chatId, openId, keyword) => {
  try {
    // 1. 获取用户的 Token (必须存在，否则调用方逻辑有问题)
    const userToken = await tokenManager.getCachedUserToken(openId);
    if (!userToken) {
      throw new Error('用户 Token 不存在，请重新授权');
    }

    // 2. 调用资产平台 API (拦截器会自动注入 user_access_token)
    logger.info(`[AssetService] 调用资产平台 API，关键词: ${keyword || '全部'}`);

    const res = await assetClient.get('/api/assets/my-list', {
      params: { keyword: keyword || undefined },
      openId: openId // 👈 关键：告诉拦截器使用这个用户的 Token
    });

    // 3. 格式化结果并回复
    const assets = res.data?.data || res.data || [];

    if (!Array.isArray(assets) || assets.length === 0) {
      const msg = keyword
        ? `😅 您名下没有找到与"${keyword}"相关的资产。`
        : `😅 您名下暂时没有登记任何资产。`;
      await messageSender.sendText(chatId, msg);
      return;
    }

    // 4. 构造美观的回复消息
    const listText = assets
      .map((item, index) => {
        return `${index + 1}. **${item.name || '未命名'}**\n   状态：${item.status || '未知'} | 编号：${item.code || '无'}`;
      })
      .join('\n\n');

    const replyText = [
      `🔍 **您名下的资产列表**（共 ${assets.length} 项）：\n`,
      listText,
      `\n\n💡 如需查看详情，请联系资产管理员。`
    ].join('');

    await messageSender.sendText(chatId, replyText);
    logger.info(`[AssetService] 成功回复 ${assets.length} 条资产信息给用户 ${openId}`);

  } catch (err) {
    logger.error(`[AssetService] 查询资产失败: ${err.message}`);

    // 根据错误类型给出不同的提示
    let errorMsg = '❌ 查询资产时出现异常，请稍后再试。';
    if (err.response?.status === 401) {
      errorMsg = '❌ 您的授权已过期，请重新发送"查询资产"进行授权。';
    } else if (err.response?.status === 403) {
      errorMsg = '❌ 您没有权限查询资产，请联系管理员。';
    } else if (err.code === 'ECONNABORTED') {
      errorMsg = '❌ 资产平台响应超时，请稍后再试。';
    }

    await messageSender.sendText(chatId, errorMsg);
    throw err; // 继续向上抛，让调用方知道失败了
  }
};