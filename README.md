# xp
飞书智能体

## 启动服务

```bash
npm start
```

Express 服务将在 `http://localhost:3003` 启动。

## 使用 PM2

先全局安装 PM2：

```bash
npm install -g pm2
```

使用 PM2 启动和停止服务：

```bash
npm run pm2:start
npm run pm2:stop
```

也可以使用 `pm2 logs jarvis` 查看服务日志。
