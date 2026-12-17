import express from 'express';
import { handleWebhook } from '../controllers/feishu.controller.js';
import { handleFeishuCallback } from '../controllers/auth.controller.js';
import { logger } from '../utils/logger.js';

const router = express.Router();

// 飞书机器人接收消息的 Webhook 地址
// 最终完整路径: POST /api/feishu/webhook
router.post('/webhook', handleWebhook);

router.get('/callback', (req, res) => {
    // 1. 记录收到的回调请求
    logger.info('[Feishu] 收到 OAuth 回调请求，查询参数:', JSON.stringify(req.query));

    //  2. 正确解构
    const { code, state } = req.query;

    //  3. 校验参数是否存在
    if (!code || !state) {
        logger.error('[Feishu] 回调缺少 code 或 state 参数！');
        return res.status(400).send('授权参数缺失，请重新发起授权');
    }

    logger.info(`[Feishu] 成功提取 -> code: ${code}, state: ${state}`);

    // 这里可以处理 OAuth 回调逻辑，例如解析 code、state 等参数
    // 然后调用相应的服务进行授权处理
    // 最后返回一个简单的响应给用户
    handleFeishuCallback(req, res).catch(err => {
        logger.error(`[Feishu] 处理回调时发生错误: ${err.message}`);
        res.status(500).send('授权处理失败，请稍后重试');
    });
});

export default router;