import pino from 'pino';

// 开发环境输出易读日志，其他环境使用机器友好的 JSON 格式。
const transport = process.env.NODE_ENV === 'development' 
  ? { target: 'pino-pretty', options: { colorize: true } } 
  : undefined;
export const logger = pino({ transport });