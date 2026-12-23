/**
 * 记录未捕获异常，并退出进程以便 PM2 重启。
 * @param {Error} error 未捕获的同步异常。
 * @param {string} origin 异常来源。
 * @returns {never} 此处理函数不会正常返回。
 */
function handleUncaughtException(error, origin) {
  console.error(`未捕获异常 (${origin})，进程即将退出：`, error);
  process.exit(1);
}

/**
 * 记录未处理的 Promise 拒绝，并退出进程以便 PM2 重启。
 * @param {unknown} reason Promise 拒绝原因。
 * @returns {never} 此处理函数不会正常返回。
 */
function handleUnhandledRejection(reason) {
  console.error("未处理的 Promise 拒绝，进程即将退出：", reason);
  process.exit(1);
}

/**
 * 注册进程级异常处理器。
 * @returns {void}
 */
function registerProcessErrorHandlers() {
  process.on("uncaughtException", handleUncaughtException);
  process.on("unhandledRejection", handleUnhandledRejection);
}

export { registerProcessErrorHandlers };
