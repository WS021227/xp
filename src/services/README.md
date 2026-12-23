# services

存放业务服务模块，负责实现应用的核心业务流程，以及协调模型和外部服务。
服务层不应直接依赖 Express 的请求或响应对象。

`feishu.js` 使用飞书官方 SDK 通过长连接接收文本消息，并在同一会话中回复。
配置 `FEISHU_APP_ID` 和 `FEISHU_APP_SECRET` 后，还需在飞书开放平台启用机器人、
订阅 `im.message.receive_v1` 事件并配置相应消息权限。
