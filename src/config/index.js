// 注意：ESM 模式下，dotenv 已在 server.js 顶部引入，这里直接使用 process.env
export default {
  // 端口号，默认 3000
  port: process.env.PORT || 3000,
  // dual-mode 模式下的存储模式，支持 'memory' 或 'database'
  storageMode: process.env.STORAGE_MODE || 'memory',
  // MongoDB 数据库配置，仅在 storageMode 为 'database' 时生效
  db: {
    uri: process.env.MONGO_URI || 'mongodb://localhost:27017',
    dbName: process.env.MONGO_DB_NAME || 'asset_sync_db'
  },
  // 采购平台配置
  procurement: {
    baseUrl: process.env.PROCUREMENT_API_BASE,
    webhookToken: process.env.PROCUREMENT_WEBHOOK_TOKEN
  },
  internalApiToken: process.env.INTERNAL_API_TOKEN,
  // 资管平台配置
  asset: {
    baseUrl: process.env.ASSET_API_BASE || 'https://api.asset.mock'
  },
  // 飞书配置
  feishu: {
    appId: process.env.FEISHU_APP_ID,
    appSecret: process.env.FEISHU_APP_SECRET,
    verificationToken: process.env.FEISHU_VERIFICATION_TOKEN,
    apiBase: process.env.FEISHU_API_BASE || 'https://open.feishu.cn/open-apis',
    redirectUri: process.env.FEISHU_REDIRECT_URI || 'http://localhost:3000/api/feishu/callback',
    oauthUrl: process.env.FEISHU_AUTH_URL || 'https://open.feishu.cn/open-apis/authen/v1/index'
  }
};