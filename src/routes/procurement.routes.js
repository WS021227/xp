import express from 'express';
import config from '../config/index.js';
import { handleCallback } from '../controllers/procurement.controller.js';
import { getBearerToken, requireRequestToken } from '../utils/requestAuth.js';

const router = express.Router();
const verifyWebhook = requireRequestToken({
  expectedToken: config.procurement.webhookToken,
  // 支持专用请求头，也兼容标准 Bearer 请求头。
  getToken: (req) => req.get('x-webhook-token') || getBearerToken(req),
  name: 'Procurement webhook'
});

router.post('/webhook', verifyWebhook, handleCallback);

export default router;