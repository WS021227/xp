# Architecture and module contracts

The runtime is split into an HTTP composition root, transport adapters, application use cases, and external integrations. New business use cases are placed under `src/application/`; they return data and do not send Feishu messages. The existing `src/services/` modules remain Feishu channel adapters that preserve current chat responses.

## Layers

- `src/app.js` configures Express middleware and HTTP routes; `server.js` only handles process startup and shutdown.
- `src/routes/` maps transport paths to controllers.
- `src/controllers/` validates transport events and hands work to queues or use-case adapters.
- `src/services/` adapts application results to current Feishu messages and cards.
- `src/application/` contains reusable business use cases with object-shaped inputs and outputs.
- `src/integrations/` communicates with Feishu, the asset platform, and the procurement platform.
- `src/core/` contains storage, queues, and rate limiting; queue instances are separate from HTTP controllers.
- `src/views/` contains browser-facing OAuth pages.
- `src/llm/` exposes provider-neutral tool definitions and validates tool inputs, outputs, and result envelopes.

## Application use cases

`searchAssets({ userId, keyword? })` returns `{ assets, count }`; each asset is normalized to `{ name, status, code }` and does not expose arbitrary upstream fields. `userId` is trusted context supplied by the caller, not a model argument. Missing authorization and invalid upstream data throw an `ApplicationError` with a stable `code`.

`createProcurementOrder({ userId, itemName, quantity })` returns `{ status, orderId, itemName, quantity, message }`, where `status` is `created` or `rejected`.

## LLM tool boundary

```js
import { executeTool, listTools } from '../src/llm/toolRegistry.js';

const definitions = listTools();
const result = await executeTool(
  'assets.search',
  { keyword: 'laptop' },
  { userId: authenticatedOpenId }
);
```

Tool arguments, use-case outputs, and result envelopes are validated against JSON Schema. `userId` and `confirmed` must come from trusted application context; they are never model-controlled arguments.

Every tool returns one of:

```json
{ "ok": true, "data": {} }
```

```json
{ "ok": false, "error": { "code": "INVALID_INPUT", "message": "..." } }
```

`procurement.create_order` requires `context.confirmed === true`; a model call alone cannot submit an order.

The tool registry deliberately has no model-provider dependency. A future adapter can translate `listTools()` into a provider's function/tool format and pass validated tool calls to `executeTool()`.
