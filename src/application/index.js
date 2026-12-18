import assetClient from '../integrations/asset/client.js';
import procurementClient from '../integrations/procurement/client.js';
import tokenManager from '../integrations/feishu/tokenManager.js';
import { createSearchAssets } from './assets/searchAssets.js';
import { createCreateOrder } from './procurement/createOrder.js';

export const searchAssets = createSearchAssets({ assetClient, tokenManager });
export const createProcurementOrder = createCreateOrder({ procurementClient });
