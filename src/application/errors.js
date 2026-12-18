export class ApplicationError extends Error {
  // 保存稳定错误码，供聊天入口和模型工具识别错误类型。
  constructor(code, message) {
    super(message);
    this.name = 'ApplicationError';
    this.code = code;
  }
}
