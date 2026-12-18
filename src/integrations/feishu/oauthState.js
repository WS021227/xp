import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'crypto';
import config from '../../config/index.js';

const getStateKey = () => {
  if (!config.feishu.appSecret) {
    throw new Error('FEISHU_APP_SECRET 未配置，无法处理 OAuth state');
  }
  return createHash('sha256').update(config.feishu.appSecret).digest();
};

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

export const decodeOAuthState = (state) => {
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
    now - value.issuedAt > 10 * 60 * 1000
  ) {
    throw new Error('无效的 OAuth state');
  }

  return value;
};
