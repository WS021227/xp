// 防乱码：在 Node.js 启动时，强制将 Windows 终端编码切换为 UTF-8
import { execSync } from 'child_process';
if (process.platform === 'win32') {
  try { execSync('chcp 65001', { stdio: 'ignore' }); } catch (e) { }
  try { execSync('[Console]::OutputEncoding = [System.Text.Encoding]::UTF8', { shell: 'powershell', stdio: 'ignore' }); } catch (e) { }
}
import 'dotenv/config'; // 加载环境变量
import 'express-async-errors'; // 捕获 async 错误
import express from 'express';// Express 框架
import cors from 'cors'; // 允许跨域请求
import router from './src/routes/index.js'; //路由
import config from './src/config/index.js'; // 配置
import store from './src/core/store/index.js'; // 存储层 (内存/MongoDB)
import { logger } from './src/utils/logger.js'; // 日志工具
import tokenManager from './src/integrations/feishu/tokenManager.js';// 飞书 Token 管理器
import feishuWSClient from './src/integrations/feishu/wsClient.js'; // 飞书 WebSocket 客户端
import feishuMessageQueue from './src/core/feishuMessageQueue.js';
import { syncQueue } from './src/controllers/procurement.controller.js';

import {getList} from './playwright/xpamApi.js'

const app = express();
let httpServer;
app.disable('x-powered-by');
app.use(express.json({ limit: '1mb' }));// 解析POST JSON 请求体
app.use(express.urlencoded({ extended: true, limit: '1mb' }));// 解析POST URL-encoded 请求体（表单）
app.use(cors());// 允许跨域请求

app.use('/api', router);// 注册路由

/**
 * 全局错误处理器
 * 捕获所有未处理的异常，返回 500 错误
 */
app.use((err, req, res, next) => {
  if (res.headersSent) return next(err);
  const status = Number.isInteger(err.status) && err.status >= 400 && err.status <= 599
    ? err.status
    : 500;
  if (status >= 500) logger.error({ err }, 'Global request error');
  else logger.warn({ status }, 'Request rejected');
  res.status(status).json({ error: status === 413 ? 'Payload Too Large' : 'Request failed' });
});

/**
 * 启动函数
 * 1. 初始化存储层 (内存/MongoDB)
 * 2. 预热飞书 Token (用于主动调用 API 发消息)
 * 3. 启动飞书 WebSocket 长连接
 * 4. 启动 Express HTTP 服务
 */
async function start() {
  // 1. 初始化存储层 (内存/MongoDB)
  await store.init();

  getList();

  // 2. 预热飞书 Token (用于主动调用 API 发消息)
  try {
    // 从内存或数据库中获取飞书 Token
    await tokenManager.getTenantToken();
    logger.info('飞书 Token 预热成功');
  } catch (err) {
    logger.error(`[FATAL] 飞书 Token 预热失败: ${err.message}`);
    logger.error('[FATAL] 请立刻检查 .env 中的 FEISHU_APP_ID 和 FEISHU_APP_SECRET 是否正确！');
    logger.error('[FATAL] 系统拒绝启动，请修复配置后重试。');

    // 致命错误：直接退出 Node.js 进程，返回错误码 1
    process.exit(1);
  }

  // 3. 启动飞书 WebSocket 长连接
  // WebSocket：由飞书SDK提供，NODE服务器主动连接飞书，建立全双工通道，接收飞书推送的事件消息
  // WebSocket是应用级别的长连接，整个项目中只有一个 WebSocket 客户端实例，所有事件都通过这个客户端接收
  try {
    await feishuWSClient.start();
  } catch (err) {
    logger.error(`飞书 WS 启动失败: ${err.message}`);
    process.exit(1); // WS 失败同样直接退出
  }

  // 4. 启动 Express HTTP 服务
  httpServer = app.listen(config.port, () => {
    logger.info(`Server running on http://localhost:${config.port}`);
    logger.info(`Storage Mode: ${config.storageMode.toUpperCase()}`);
    logger.info('[OK] 所有核心组件初始化完毕，系统已就绪！');
  });
}

/**
 * 启动应用
 */
start().catch(err => {
  logger.error({ err }, '应用启动失败');
  process.exit(1);
});

/**
 * 优雅退出处理器
 * 1. 捕获 SIGINT 信号 (Ctrl+C)
 * 2. 关闭所有队列和存储层
 * 3. 输出日志并退出进程
 */
let shuttingDown = false;
const shutdown = async (signal) => {
  if (shuttingDown) return;
  shuttingDown = true;
  logger.info({ signal }, '收到退出信号，开始优雅关闭...');

  try {
    feishuWSClient.stop();
    if (httpServer) {
      await new Promise((resolve, reject) => {
        httpServer.close(err => err ? reject(err) : resolve());
      });
    }

    const queuesClosed = await Promise.all([
      feishuMessageQueue.close(),
      syncQueue.close()
    ]);
    await store.close();

    const exitCode = queuesClosed.every(Boolean) ? 0 : 1;
    logger.info({ exitCode }, '所有组件已关闭');
    process.exit(exitCode);
  } catch (err) {
    logger.error({ err }, '关闭过程中出错');
    process.exit(1);
  }
};

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));