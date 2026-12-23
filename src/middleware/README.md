# middleware

存放 Express 中间件，例如身份验证、请求日志、参数校验和统一错误处理。
中间件用于多个路由共享的请求处理逻辑。

`errorHandler.js` 统一记录请求异常并返回 HTTP 500 响应。
`notFoundHandler.js` 在所有路由之后处理未匹配的请求并返回 HTTP 404。
