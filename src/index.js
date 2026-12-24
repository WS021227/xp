/**
 * 项目启动模块
 */

import { registerProcessErrorHandlers } from "./utils/processErrorHandler.js";
import { startServer } from "./server.js";

registerProcessErrorHandlers();

await startServer();