import { existsSync } from "node:fs";
import { join } from "node:path";

const envFilePath = join(import.meta.dirname, "../../.env");

// .env 是可选的；存在时使用 Node.js 内置方法加载。
if (existsSync(envFilePath)) {
  process.loadEnvFile(envFilePath);
}

const env = {
  port: Number(process.env.PORT || 3003),
};

if (!Number.isInteger(env.port) || env.port < 1 || env.port > 65535) {
  throw new Error("PORT must be an integer between 1 and 65535");
}

export default env;
