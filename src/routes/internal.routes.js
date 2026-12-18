/**
 * @file dual-mode/src/routes/internal.routes.js
 * @description 内部路由，提供系统内部使用的接口，如 WebSocket 连接状态检查
 * @author dual-mode
 * @license MIT
 * @see {@link https://open.larksuite.com/document/uAjLw4CM/ukTMukTMukTM/reference/im-v1/message/receive
 */
import express from 'express';
import config from '../config/index.js';
import store from '../core/store/index.js';
import feishuWSClient from '../integrations/feishu/wsClient.js';
import { getBearerToken, requireRequestToken } from '../utils/requestAuth.js';

const router = express.Router();

// 查询已接收的采购订单同步状态。
router.get('/order/:orderId', requireRequestToken({
  expectedToken: config.internalApiToken,
  getToken: getBearerToken,
  name: 'Internal API'
}), async (req, res) => {
  const key = `synced_order_${req.params.orderId}`;
  const data = await store.get(key);
  if (!data) return res.status(404).json({ error: 'Order not found' });
  res.json({ orderId: req.params.orderId, data });
});

// WebSocket连接状态检查接口
// 返回飞书长连接的当前状态，方便排查连接问题。
router.get('/health/feishu', (req, res) => {
  const status = feishuWSClient.getStatus();
  
  res.json({
    service: 'feishu-websocket',
    status: status.isConnected ? 'healthy' : 'unhealthy',
    details: status,
    timestamp: new Date().toISOString()
  });
});

export default router;