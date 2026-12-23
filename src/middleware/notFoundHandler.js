/**
 * 为未匹配的请求返回 HTTP 404。
 * @param {object} req Express 请求对象。
 * @param {object} res Express 响应对象。
 * @returns {void}
 */
function notFoundHandler(req, res) {
  res.status(404).json({ error: "Not Found" });
}

export { notFoundHandler };
