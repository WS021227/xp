/**
 * 统一记录 Express 请求错误，并向客户端返回通用错误响应。
 * @param {Error} error 请求处理过程中发生的错误。
 * @param {object} req Express 请求对象。
 * @param {object} res Express 响应对象。
 * @param {Function} next Express 后续错误处理函数。
 * @returns {void}
 */
function errorHandler(error, req, res, next) {
  console.error(`请求处理失败 (${req.method} ${req.originalUrl})：`, error);

  if (res.headersSent) {
    next(error);
    return;
  }

  res.status(500).json({ error: "Internal Server Error" });
}

export { errorHandler };
