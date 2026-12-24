import * as Lark from "@larksuiteoapi/node-sdk";
import { feishuConfig } from "../config/feishu.env.js";
import { replyToMessage, sendAuthNoticeCard } from "./feishu-cardMessage.js"
import { userDataMemory } from "../store/userDataStore.js";

/**
 * 使用飞书官方 SDK 启动机器人长连接。
 * @returns {Promise<void>} 启动长连接初始化后结束。s
 */
async function startFeishuBot() {
  if (!feishuConfig.feishuAppId || !feishuConfig.feishuAppSecret) {
    console.info("飞书机器人未启动，请在 .env 中配置 FEISHU_APP_ID 和 FEISHU_APP_SECRET。");
    return;
  }

  const credentials = {
    appId: feishuConfig.feishuAppId,
    appSecret: feishuConfig.feishuAppSecret,
  };
  const client = new Lark.Client(credentials);
  const eventDispatcher = new Lark.EventDispatcher({}).register({
    // 接收用户消息
    "im.message.receive_v1": async (event) => {
      console.log("用户发送的消息内容", event)

      // 创建用户缓存 - key: feishu:userData:open_id
      const { sender } = event;
      const open_id = (sender.sender_id || {}).open_id || '';
      if (!open_id || open_id == '') throw new Error("open_id为空");

      const memory_openid = userDataMemory.get(`feishu:userData:${open_id}`);
      if (!memory_openid) {
        userDataMemory.set(`feishu:userData:${open_id}`, { open_id: open_id }, 24 * 60 * 60 * 1000);
      }

      // 此处可以接入大模型作用户意图判断
      // 此处简单判断
      // 向用户发送授权卡片
      if (event.message.content.includes('资产')) return sendAuthNoticeCard(event, client);
      // 向用户发送消息
      return replyToMessage(event, client);
    }
  });
  const wsClient = new Lark.WSClient({
    ...credentials,
    loggerLevel: Lark.LoggerLevel.info,
    onReady: () => console.info("飞书长连接已建立。"),
    onError: (error) => console.error("飞书长连接失败：", error.message),
  });

  try {
    await wsClient.start({ eventDispatcher });
  } catch (error) {
    console.error("启动飞书长连接失败：", error);
  }
}

export { startFeishuBot };
