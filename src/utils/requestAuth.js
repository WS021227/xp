import { timingSafeEqual } from 'crypto';

// 用恒定时间比较两个令牌，避免比较过程泄露匹配长度信息。
const tokensMatch = (expected, received) => {
  if (typeof expected !== 'string' || typeof received !== 'string') return false;
  const expectedBuffer = Buffer.from(expected);
  const receivedBuffer = Buffer.from(received);
  return expectedBuffer.length === receivedBuffer.length &&
    timingSafeEqual(expectedBuffer, receivedBuffer);
};

/**
 * 创建请求校验中间件，只有令牌正确时才继续处理请求。
 * @param {{ expectedToken: string, getToken: Function, name: string }} options
 */
export const requireRequestToken = ({ expectedToken, getToken, name }) => (req, res, next) => {
  if (typeof expectedToken !== 'string' || expectedToken.length === 0) {
    return res.status(503).json({ error: `${name} authentication is not configured` });
  }
  if (!tokensMatch(expectedToken, getToken(req))) {
    return res.status(401).json({ error: 'Unauthorized' });
  }
  return next();
};

// 从 Authorization 请求头中取出 Bearer 后面的令牌。
export const getBearerToken = (req) => {
  const authorization = req.get('authorization') || '';
  const match = authorization.match(/^Bearer\s+(.+)$/i);
  return match ? match[1] : null;
};
