import { timingSafeEqual } from 'crypto';

const tokensMatch = (expected, received) => {
  if (typeof expected !== 'string' || typeof received !== 'string') return false;
  const expectedBuffer = Buffer.from(expected);
  const receivedBuffer = Buffer.from(received);
  return expectedBuffer.length === receivedBuffer.length &&
    timingSafeEqual(expectedBuffer, receivedBuffer);
};

export const requireRequestToken = ({ expectedToken, getToken, name }) => (req, res, next) => {
  if (typeof expectedToken !== 'string' || expectedToken.length === 0) {
    return res.status(503).json({ error: `${name} authentication is not configured` });
  }
  if (!tokensMatch(expectedToken, getToken(req))) {
    return res.status(401).json({ error: 'Unauthorized' });
  }
  return next();
};

export const getBearerToken = (req) => {
  const authorization = req.get('authorization') || '';
  const match = authorization.match(/^Bearer\s+(.+)$/i);
  return match ? match[1] : null;
};
