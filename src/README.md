# src 目录

这里存放应用源码。各子目录按职责划分，建议请求处理流程为：

`routes` → `controllers` → `services` → `models`

`middleware` 用于请求处理前后的通用逻辑，`config` 管理应用配置，`utils` 存放通用辅助函数。

应用入口位于 `src/index.js`，环境配置和路由分别位于 `src/config` 与 `src/routes`。
