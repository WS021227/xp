import express from 'express';
import procurementRoutes from './procurement.routes.js';
import internalRoutes from './internal.routes.js';
import feishuRoutes from './feishu.routes.js'; // 引入飞书路由

const router = express.Router();

router.use('/procurement', procurementRoutes);
router.use('/internal', internalRoutes);
router.use('/feishu', feishuRoutes); // 挂载飞书路由

router.get('/health', (req, res) => {
  res.json({ status: 'ok', time: new Date().toISOString() });
});

export default router;