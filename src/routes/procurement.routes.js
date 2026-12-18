import express from 'express';
import config from '../config/index.js';
import { handleCallback } from '../controllers/procurement.controller.js';
import { getBearerToken, requireRequestToken } from '../utils/requestAuth.js';

const router = express.Router();
const verifyWebhook = requireRequestToken({
  expectedToken: config.procurement.webhookToken,
  getToken: (req) => req.get('x-webhook-token') || getBearerToken(req),
  name: 'Procurement webhook'
});

router.post('/webhook', verifyWebhook, handleCallback);

export default router;