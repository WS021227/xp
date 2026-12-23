/**
 * 飞书环境变量配置
 */
import { existsSync } from "node:fs";
import { join } from "node:path";
import lark from "@larksuiteoapi/node-sdk";

const envFilePath = join(import.meta.dirname, "../../.env");

// .env 是可选的；存在时使用 Node.js 内置方法加载。
if (existsSync(envFilePath)) {
    process.loadEnvFile(envFilePath);
}

const feishuConfig = {
    feishuBaseUrl: process.env.FEISHU_BASE_URL,
    feishuAppId: process.env.FEISHU_APP_ID,
    feishuAppSecret: process.env.FEISHU_APP_SECRET,
    feishucallback: process.env.FEISHU_REDIRECT_URI,
};

// 飞书长连接实例
const feishuWsClient = new lark.WSClient({
    appId: feishuConfig.feishuAppId,
    appSecret: feishuConfig.feishuAppSecret,
});

export { feishuConfig, feishuWsClient };
