/**
 * 启动飞书WS服务
 */

import { createApp } from "./app.js";
import { startFeishuBot } from "./services/feishu.js";
import env from "./config/env.js";
import { userDataMemory, startMemoryCleanup, stopMemoryCleanup } from "./store/userDataStore.js";

export async function startServer() {
    const app = createApp();

    // 启动过期清理定时器
    startMemoryCleanup(60_000);

    // 如果飞书长连接支持失败回滚或返回 stop/close，建议拿到句柄便于退出时关闭
    const feishuBot = await startFeishuBot();

    const server = app.listen(env.port, () => {
        console.log(`Server is listening on http://localhost:${env.port}`);
    });

    let shuttingDown = false;

    const shutdown = async (signal) => {
        if (shuttingDown) return;
        shuttingDown = true;
        console.log(`Received ${signal}, shutting down...`);

        // 1. 停止接收新 HTTP 连接
        await new Promise((resolve) => server.close(resolve));

        // 2. 清理后台定时器 / 长连接（按你实际暴露的方法补上）
        stopMemoryCleanup();
        // await feishuBot?.close?.();

        process.exit(0);
    };

    process.on("SIGINT", () => shutdown("SIGINT"));
    process.on("SIGTERM", () => shutdown("SIGTERM"));

    return { app, server, feishuBot };
}