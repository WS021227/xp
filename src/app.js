import 'express-async-errors';
import express from 'express';
import cors from 'cors';
import router from './routes/index.js';
import { logger } from './utils/logger.js';

const app = express();

app.disable('x-powered-by');
app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: true, limit: '1mb' }));
app.use(cors());
app.use('/api', router);

// 统一把路由错误转换成简洁的 HTTP 错误响应。
app.use((err, req, res, next) => {
  if (res.headersSent) return next(err);

  const status = Number.isInteger(err.status) && err.status >= 400 && err.status <= 599
    ? err.status
    : 500;
  if (status >= 500) logger.error({ err }, 'Global request error');
  else logger.warn({ status }, 'Request rejected');

  res.status(status).json({
    error: status === 413 ? 'Payload Too Large' : 'Request failed'
  });
});

export default app;
