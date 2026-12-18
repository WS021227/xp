export const toolContracts = {
  'assets.search': {
    description: "Search the authenticated user's assets by an optional keyword.",
    requiresConfirmation: false,
    input: {
      type: 'object',
      properties: {
        keyword: { type: 'string', maxLength: 200 }
      },
      additionalProperties: false
    },
    output: {
      type: 'object',
      properties: {
        assets: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              name: { type: ['string', 'null'] },
              status: { type: ['string', 'null'] },
              code: { type: ['string', 'null'] }
            },
            required: ['name', 'status', 'code'],
            additionalProperties: false
          }
        },
        count: { type: 'integer', minimum: 0 }
      },
      required: ['assets', 'count'],
      additionalProperties: false
    }
  },
  'procurement.create_order': {
    description: 'Create a procurement order for the authenticated user.',
    requiresConfirmation: true,
    input: {
      type: 'object',
      properties: {
        itemName: { type: 'string', minLength: 1, maxLength: 200 },
        quantity: { type: 'integer', minimum: 1 }
      },
      required: ['itemName', 'quantity'],
      additionalProperties: false
    },
    output: {
      type: 'object',
      properties: {
        status: { type: 'string', enum: ['created', 'rejected'] },
        orderId: { type: ['string', 'null'] },
        itemName: { type: 'string' },
        quantity: { type: 'integer', minimum: 1 },
        message: { type: 'string' }
      },
      required: ['status', 'orderId', 'itemName', 'quantity', 'message'],
      additionalProperties: false
    }
  }
};

export const toolResultSchema = {
  oneOf: [
    {
      type: 'object',
      properties: {
        ok: { const: true },
        data: {}
      },
      required: ['ok', 'data'],
      additionalProperties: false
    },
    {
      type: 'object',
      properties: {
        ok: { const: false },
        error: {
          type: 'object',
          properties: {
            code: { type: 'string' },
            message: { type: 'string' },
            details: { type: 'array', items: { type: 'object' } }
          },
          required: ['code', 'message'],
          additionalProperties: false
        }
      },
      required: ['ok', 'error'],
      additionalProperties: false
    }
  ]
};
