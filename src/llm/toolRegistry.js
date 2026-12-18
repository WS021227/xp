import Ajv from 'ajv';
import { createProcurementOrder, searchAssets } from '../application/index.js';
import { ApplicationError } from '../application/errors.js';
import { logger } from '../utils/logger.js';
import { toolContracts, toolResultSchema } from './contracts.js';

const ajv = new Ajv({ allErrors: true, strict: false });
const validateToolResult = ajv.compile(toolResultSchema);

// 返回一份独立的数据，避免调用方修改注册表里的原始定义。
const clone = (value) => JSON.parse(JSON.stringify(value));

// 把 Ajv 的错误整理成模型和调用方都容易理解的格式。
const formatValidationErrors = (errors = []) => errors.map(({ instancePath, message }) => ({
  path: instancePath || '/',
  message: message || '输入不符合契约'
}));

// 按统一格式构造工具失败结果。
const createErrorResult = (code, message, details) => ({
  ok: false,
  error: {
    code,
    message,
    ...(details ? { details } : {})
  }
});

/**
 * 按工具契约创建注册表，负责校验参数、权限上下文和执行结果。
 * @param {Record<string, Function>} handlers
 */
export const createToolRegistry = (handlers, toolLogger = logger) => {
  // 检查成功或失败结果是否符合统一返回格式。
  const validateResultEnvelope = (result) => {
    if (validateToolResult(result)) return result;

    const details = formatValidationErrors(validateToolResult.errors);
    toolLogger.error({ details }, '工具结果封装不符合契约');
    return {
      ok: false,
      error: {
        code: 'TOOL_RESULT_CONTRACT_VIOLATION',
        message: '工具结果封装不符合契约'
      }
    };
  };

  const entries = Object.entries(toolContracts).map(([name, contract]) => {
    const handler = handlers[name];
    if (typeof handler !== 'function') {
      throw new Error(`缺少工具处理器: ${name}`);
    }

    return {
      name,
      description: contract.description,
      requiresConfirmation: contract.requiresConfirmation,
      inputSchema: contract.input,
      outputSchema: contract.output,
      validateInput: ajv.compile(contract.input),
      validateOutput: ajv.compile(contract.output),
      handler
    };
  });
  const tools = new Map(entries.map(entry => [entry.name, entry]));

  return {
    // 返回不含内部处理器的工具说明，供模型适配层使用。
    listTools() {
      return entries.map(({ name, description, requiresConfirmation, inputSchema, outputSchema }) => ({
        name,
        description,
        requiresConfirmation,
        inputSchema: clone(inputSchema),
        outputSchema: clone(outputSchema)
      }));
    },

    // 校验模型参数和可信上下文后执行指定工具。
    async execute(name, input, context = {}) {
      const tool = tools.get(name);
      if (!tool) {
        return validateResultEnvelope(createErrorResult('TOOL_NOT_FOUND', `未注册工具: ${name}`));
      }

      if (!tool.validateInput(input)) {
        return validateResultEnvelope(createErrorResult(
          'INVALID_INPUT',
          '工具参数不符合输入契约',
          formatValidationErrors(tool.validateInput.errors)
        ));
      }

      if (typeof context.userId !== 'string' || !context.userId) {
        return validateResultEnvelope(
          createErrorResult('USER_CONTEXT_REQUIRED', '缺少已验证的用户身份')
        );
      }
      if (tool.requiresConfirmation && context.confirmed !== true) {
        return validateResultEnvelope(
          createErrorResult('CONFIRMATION_REQUIRED', '该操作需要用户明确确认')
        );
      }

      try {
        const data = await tool.handler(input, { userId: context.userId });
        if (!tool.validateOutput(data)) {
          const details = formatValidationErrors(tool.validateOutput.errors);
          toolLogger.error({ toolName: name, details }, '工具输出不符合契约');
          return validateResultEnvelope(
            createErrorResult('OUTPUT_CONTRACT_VIOLATION', '工具输出不符合契约', details)
          );
        }

        return validateResultEnvelope({ ok: true, data });
      } catch (error) {
        toolLogger.error({ toolName: name, errorMessage: error.message }, '工具执行失败');
        if (error instanceof ApplicationError) {
          return validateResultEnvelope(createErrorResult(error.code, error.message));
        }
        return validateResultEnvelope(
          createErrorResult('TOOL_EXECUTION_FAILED', '工具执行失败，请稍后重试')
        );
      }
    }
  };
};

// 把公开工具名称对应到业务用例，并从可信上下文注入用户身份。
const defaultRegistry = createToolRegistry({
  'assets.search': async (input, context) =>
    searchAssets({ userId: context.userId, keyword: input.keyword ?? '' }),
  'procurement.create_order': async (input, context) =>
    createProcurementOrder({ ...input, userId: context.userId })
});

// 列出默认注册的工具定义。
export const listTools = () => defaultRegistry.listTools();

// 使用默认注册表执行一个工具调用。
export const executeTool = (name, input, context) =>
  defaultRegistry.execute(name, input, context);

export { toolResultSchema };
