/**
 * @file dual-mode/src/services/dispatcher.service.js
 * @description 消息分发器，负责解析用户消息并调用相应的服务
 * @author dual-mode
 * @license MIT
 */
import { handleAuthorizationCardAction, queryMyAssets } from './asset.service.js';
import { createOrder } from './procurement.service.js';
import messageSender from '../integrations/feishu/messageSender.js';
import { logger } from '../utils/logger.js';

/**
 * @typedef {object} FeishuTextMessagePayload
 * @property {string} eventId Unique inbound event ID.
 * @property {string} chatId Feishu chat ID.
 * @property {string} senderId Feishu open_id.
 * @property {string} textContent Message text.
 *
 * @typedef {object} FeishuCardActionPayload
 * @property {string} eventId Unique inbound event ID.
 * @property {object} cardAction Card callback payload.
 *
 * @typedef {FeishuTextMessagePayload|FeishuCardActionPayload} FeishuMessagePayload
 */

/**
 * 按消息类型和文本内容选择对应的业务处理流程。
 * @param {FeishuMessagePayload} payload
 */
export const dispatchMessage = async (payload) => {
  if (payload.cardAction) {
    return handleAuthorizationCardAction(payload.cardAction);
  }

  const { chatId, senderId, textContent } = payload;

  // 去除消息中 @机器人的部分
  const cleanText = textContent.replace(/@_user_\d+\s*/g, '').trim();
  logger.debug('[Dispatcher] 已解析消息指令');

  // 场景 1：查询名下资产（支持多种自然表达，允许不带关键词）
  const assetMatch = cleanText.match(
    /^(?:我的资产|名下资产|查询资产|查资产|资产查询|资产|设备)(?:\s+(.*))?$/
  );

  if (assetMatch) {
    // 允许 keyword 为空，为空代表查询全部
    const keyword = assetMatch[1]?.trim() || '';
    logger.debug('[Dispatcher] 命中查询资产意图');

    // 调用完整入口：内部会自动判断是否已授权，未授权则发卡片，已授权则直接查
    return queryMyAssets({ chatId, senderId, keyword });
  }

  // 场景 2：下单采购
  const orderMatch = cleanText.match(/^(?:下单|采购|申请)\s+(.+?)\s+(\d+)$/);
  if (orderMatch) {
    const itemName = orderMatch[1].trim();
    const quantity = orderMatch[2];
    return createOrder({ chatId, senderId, itemName, quantity });
  }

  // 场景 3：帮助指令
  if (/^(帮助|help|\?|\？)$/i.test(cleanText)) {
    return messageSender.sendText(chatId, getHelpText());
  }

  // 场景 4：未识别的指令
  await messageSender.sendText(chatId, getHelpText());
};

// 生成机器人支持的指令清单。
function getHelpText() {
  return [
    '🤖 **您好！我是智能助手，目前支持以下指令：**\n',
    '📦 **查询资产**',
    '   • `我的资产` - 查询名下所有资产',
    '   • `查询资产 电脑` - 按关键词搜索',
    '',
    '🛒 **采购下单**',
    '   • `下单 鼠标 5` - 申请采购 5 个鼠标',
    '',
    '💡 输入"帮助"查看本菜单'
  ].join('\n');
}