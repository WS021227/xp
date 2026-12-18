import { ApplicationError } from '../errors.js';

/**
 * @typedef {object} SearchAssetsInput
 * @property {string} userId Trusted Feishu open_id from the caller context.
 * @property {string} [keyword] Optional asset search term.
 *
 * @typedef {object} SearchAssetsOutput
 * @property {Array<{name: string|null, status: string|null, code: string|null}>} assets
 * Matching assets with only the fields used by the application.
 * @property {number} count Number of matching assets.
 */

// 只保留可安全显示和传给模型的字符串或数字。
const normalizeAssetField = (value) =>
  typeof value === 'string' || typeof value === 'number' ? String(value) : null;

/**
 * 检查用户授权后查询资产，并把接口返回内容整理成固定格式。
 * @param {{ userId: string, keyword?: string }} input
 * @returns {Promise<SearchAssetsOutput>}
 */
export const createSearchAssets = ({ assetClient, tokenManager }) => async ({ userId, keyword = '' }) => {
  if (typeof userId !== 'string' || !userId) {
    throw new ApplicationError('USER_CONTEXT_REQUIRED', '缺少有效的用户身份');
  }
  if (typeof keyword !== 'string') {
    throw new ApplicationError('INVALID_INPUT', '资产关键词必须是字符串');
  }

  const userToken = await tokenManager.getCachedUserToken(userId);
  if (!userToken) {
    throw new ApplicationError('AUTH_REQUIRED', '用户尚未授权或授权已过期');
  }

  const response = await assetClient.get('/api/assets/my-list', {
    params: { keyword: keyword || undefined },
    openId: userId
  });
  const assets = Array.isArray(response)
    ? response
    : Array.isArray(response?.data)
      ? response.data
      : response?.data?.data;
  if (!Array.isArray(assets)) {
    throw new ApplicationError('INVALID_UPSTREAM_RESPONSE', '资管平台返回的资产数据格式无效');
  }
  if (assets.some(asset => !asset || typeof asset !== 'object' || Array.isArray(asset))) {
    throw new ApplicationError('INVALID_UPSTREAM_RESPONSE', '资管平台返回的资产数据格式无效');
  }

  const normalizedAssets = assets.map(asset => ({
    name: normalizeAssetField(asset.name),
    status: normalizeAssetField(asset.status),
    code: normalizeAssetField(asset.code)
  }));
  return { assets: normalizedAssets, count: normalizedAssets.length };
};
