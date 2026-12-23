import express from "express";
import path from "path";
import { errorHandler } from "./middleware/errorHandler.js";
import { notFoundHandler } from "./middleware/notFoundHandler.js";
import { registerProcessErrorHandlers } from "./utils/processErrorHandler.js";
import { startFeishuBot } from "./services/feishu.js";
import routes from "./routes/index.js";
import env from "./config/env.js";

/**
 * 捕获进程级异常
 */
registerProcessErrorHandlers();

const app = express();

// 静态托管
app.use("/feishu", express.static(path.resolve(process.cwd(), "src/views")));
// 1. 解析 JSON 格式数据 (Content-Type: application/json)
app.use(express.json());
// 2. 解析表单数据 (Content-Type: application/x-www-form-urlencoded)
// extended: true 允许解析嵌套对象和数组（基于 qs 库）
app.use(express.urlencoded({ extended: true }));

app.use("/", routes);

/**
 * 404处理
 */
app.use(notFoundHandler);
/**
 * 路由级异常捕获
 */
app.use(errorHandler);

/**
 * HTTP 服务开始监听后输出访问地址。
 * @returns {void} 无返回值。
 */
function logServerStarted() {
  console.log(`Server is listening on http://localhost:${env.port}`);
}

/**
 * 启动飞书长连接和 Express HTTP 服务。
 * @returns {Promise<import("node:http").Server>} 已启动的 HTTP 服务实例。
 */
async function startServer() {
  await startFeishuBot();
  return app.listen(env.port, logServerStarted);
}

await startServer();
