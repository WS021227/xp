import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'crypto';
import config from '../../config/index.js';

export const OAUTH_STATE_TTL_MS = 10 * 60 * 1000;

// 根据应用密钥生成固定长度的 AES 加密密钥。
const getStateKey = () => {
  if (!config.feishu.appSecret) {
    throw new Error('FEISHU_APP_SECRET 未配置，无法处理 OAuth state');
  }
  return createHash('sha256').update(config.feishu.appSecret).digest();
};

// 加密用户授权信息，生成可以安全放进回调链接的 state。
export const encodeOAuthState = (value) => {
  if (!value || typeof value.openId !== 'string' || !value.openId ||
      !Number.isSafeInteger(value.issuedAt)) {
    throw new Error('无效的 OAuth state 数据');
  }

  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', getStateKey(), iv);
  const encrypted = Buffer.concat([
    cipher.update(JSON.stringify(value), 'utf8'),
    cipher.final()
  ]);
  return [
    iv.toString('base64url'),
    cipher.getAuthTag().toString('base64url'),
    encrypted.toString('base64url')
  ].join('.');
};

// 解密并校验 state；调用方可选择允许已过期的数据通过签名校验。
export const decodeOAuthState = (state, { allowExpired = false } = {}) => {
  if (typeof state !== 'string') throw new Error('无效的 OAuth state');

  const parts = state.split('.');
  if (parts.length !== 3) throw new Error('无效的 OAuth state');

  const [encodedIv, encodedTag, encodedData] = parts;
  const iv = Buffer.from(encodedIv, 'base64url');
  const authTag = Buffer.from(encodedTag, 'base64url');
  const encrypted = Buffer.from(encodedData, 'base64url');
  if (iv.length !== 12 || authTag.length !== 16 || encrypted.length === 0) {
    throw new Error('无效的 OAuth state');
  }

  const decipher = createDecipheriv('aes-256-gcm', getStateKey(), iv);
  decipher.setAuthTag(authTag);
  const decoded = Buffer.concat([
    decipher.update(encrypted),
    decipher.final()
  ]).toString('utf8');
  const value = JSON.parse(decoded);
  const now = Date.now();
  if (
    !value ||
    typeof value.openId !== 'string' ||
    !value.openId ||
    !Number.isSafeInteger(value.issuedAt) ||
    value.issuedAt > now + 30000 ||
    (!allowExpired && now - value.issuedAt > OAUTH_STATE_TTL_MS)
  ) {
    throw new Error('无效的 OAuth state');
  }

  return value;
};
