import express from 'express';
import config from '../config/index.js';
import { handleWebhook } from '../controllers/feishu.controller.js';
import { handleFeishuAuthorize, handleFeishuCallback } from '../controllers/auth.controller.js';
import { requireRequestToken } from '../utils/requestAuth.js';

const router = express.Router();
const verifyWebhook = requireRequestToken({
    expectedToken: config.feishu.verificationToken,
    // URL 验证和普通事件的 token 字段位置不同。
    getToken: (req) => req.body?.type === 'url_verification'
      ? req.body.token
      : req.body?.header?.token,
    name: 'Feishu webhook'
});

// 飞书机器人接收消息的 Webhook 地址
// 最终完整路径: POST /api/feishu/webhook
router.post('/webhook', verifyWebhook, handleWebhook);

router.get('/authorize', handleFeishuAuthorize);
router.get('/callback', handleFeishuCallback);

export default router;