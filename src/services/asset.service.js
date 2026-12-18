/**
 * @file dual-mode/src/services/asset.service.js
 * @description 资产服务，负责处理用户查询资产的请求，包括授权检查和资产查询
 * @author dual-mode
 * @license MIT
 */
import { searchAssets } from '../application/index.js';
import messageSender from '../integrations/feishu/messageSender.js';
import tokenManager from '../integrations/feishu/tokenManager.js';
import {
  decodeOAuthState,
  encodeOAuthState,
  OAUTH_STATE_TTL_MS
} from '../integrations/feishu/oauthState.js';
import config from '../config/index.js';
import { logger } from '../utils/logger.js';

/**
 * @typedef {object} AssetQueryInput
 * @property {string} chatId Feishu chat used for the user-facing response.
 * @property {string} senderId Feishu open_id of the requester.
 * @property {string} [keyword] Optional asset search term.
 */

/**
 * 处理用户资产查询，并在需要时发送授权卡片。
 * @param {AssetQueryInput} input
 * @returns {Promise<void>}
 */
export const queryMyAssets = async ({ chatId, senderId, keyword = '' }) => {
  logger.debug('[AssetService] 收到资产查询请求');

  // 1. 检查该用户是否已经授权过 (有无 user_access_token)
  const userToken = await tokenManager.getCachedUserToken(senderId);

  if (!userToken) {
    // 分支 A：未授权，发送授权卡片
    logger.debug('[AssetService] 用户未授权，发送授权卡片');
    await sendAuthCard(chatId, senderId);
    return; // 终止执行，等待用户点击卡片授权
  }

  // 分支 B：已授权，直接查询资产并回复
  logger.debug('[AssetService] 用户已授权，开始查询资产');
  await fetchAndReplyAssets({ chatId, openId: senderId, keyword });
};

// 把本机回调地址和加密后的授权 state 组合成链接。
const buildOAuthUrl = (state) => {
  const authUrl = new URL('/api/feishu/authorize', config.feishu.redirectUri);
  authUrl.searchParams.set('state', state);
  return authUrl.toString();
};

// 根据当前授权状态生成可点击授权卡片或登录链接卡片。
const buildAuthCard = (state, withOAuthLink = false) => ({
  config: {
    update_multi: true
  },
  header: {
    title: {
      tag: 'plain_text',
      content: '需要您的身份授权'
    },
    template: 'blue'
  },
  elements: [
    {
      tag: 'div',
      text: {
        tag: 'lark_md',
        content: '为了查询您名下的资产，在下需要获取您的飞书身份授权。\n\n**授权说明：**\n- 仅用于识别您的身份\n- Token 有效期 2 小时\n- 放心，拿了也没什么用'
      }
    },
    { tag: 'hr' },
    {
      tag: 'action',
      actions: [
        {
          tag: 'button',
          text: {
            tag: 'plain_text',
            content: withOAuthLink ? '前往飞书重新授权' : '点击一键授权'
          },
          type: 'primary',
          ...(withOAuthLink
            ? { url: buildOAuthUrl(state) }
            : { value: { action: 'authorize', state } })
        }
      ]
    }
  ]
});

const pendingAuthorizationCards = new Map();

// 记录尚未完成授权的卡片，方便授权后更新原卡片。
const rememberAuthorizationCard = (state, messageId) => {
  const now = Date.now();
  for (const [pendingState, card] of pendingAuthorizationCards) {
    if (card.expiresAt <= now) pendingAuthorizationCards.delete(pendingState);
  }
  if (pendingAuthorizationCards.size >= 1000) {
    pendingAuthorizationCards.delete(pendingAuthorizationCards.keys().next().value);
  }
  pendingAuthorizationCards.set(state, { messageId, expiresAt: now + 10 * 60 * 1000 });
};

/** 授权完成后，把原卡片改成不会再次触发登录的状态。 */
export const completeAuthorizationCard = async (state) => {
  const pendingCard = pendingAuthorizationCards.get(state);
  if (!pendingCard) return;

  try {
    await messageSender.updateCard(pendingCard.messageId, buildAuthCard(state));
    pendingAuthorizationCards.delete(state);
    logger.info('[AssetService] 已将授权卡片更新为免跳转状态卡片');
  } catch (err) {
    logger.error(`[AssetService] 更新授权卡片失败: ${err.message}`);
  }
};

// 创建带加密 state 的授权卡片并发送到聊天窗口。
async function sendAuthCard(chatId, openId) {
  const state = encodeOAuthState({ openId, issuedAt: Date.now() });
  await messageSender.sendCard(chatId, buildAuthCard(state));
  logger.debug('[AssetService] 授权卡片已发送');
}

/** 处理用户点击授权卡片的动作，并更新原卡片为登录链接。 */
export const handleAuthorizationCardAction = async ({ chatId, messageId, senderId, value }) => {
  const actionValue = typeof value === 'string'
    ? (() => {
        try {
          return JSON.parse(value);
        } catch {
          return null;
        }
      })()
    : value;

  if (actionValue?.action !== 'authorize') return;

  const receiveId = chatId || senderId;
  const receiveIdType = chatId ? 'chat_id' : 'open_id';
  let intent;
  try {
    intent = decodeOAuthState(actionValue.state, { allowExpired: true });
  } catch {
    await messageSender.sendText(receiveId, '此授权卡片已过期，请重新发送“查询资产”。', receiveIdType);
    return;
  }

  if (intent.openId !== senderId) {
    await messageSender.sendText(receiveId, '此授权卡片仅供发起查询的用户使用。', receiveIdType);
    return;
  }

  const userToken = await tokenManager.getCachedUserToken(senderId);
  if (userToken) {
    await messageSender.sendText(receiveId, '您已经授权过了', receiveIdType);
    return;
  }

  const renewedState = Date.now() - intent.issuedAt > OAUTH_STATE_TTL_MS
    ? encodeOAuthState({ openId: senderId, issuedAt: Date.now() })
    : actionValue.state;
  if (!messageId) {
    logger.error('[AssetService] 卡片回调缺少消息 ID，无法更新原授权卡片');
    await messageSender.sendText(
      receiveId,
      `授权已过期，请重新授权：${buildOAuthUrl(renewedState)}`,
      receiveIdType
    );
    return;
  }

  await messageSender.updateCard(messageId, buildAuthCard(renewedState, true));
  rememberAuthorizationCard(renewedState, messageId);
}

/**
 * 查询资产并把整理后的结果发送回飞书聊天。
 * 这个方法由用户查询和授权完成后的流程调用。
 * @param {{ chatId: string, openId: string, keyword?: string }} input
 * @returns {Promise<void>}
 */
export const fetchAndReplyAssets = async ({ chatId, openId, keyword = '' }) => {
  try {
    // 1. 查询资产；应用层负责授权检查和上游响应归一化
    logger.debug('[AssetService] 调用资产平台 API');

    const { assets } = await searchAssets({ userId: openId, keyword: keyword || '' });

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
    logger.debug(`[AssetService] 已回复 ${assets.length} 条资产信息`);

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