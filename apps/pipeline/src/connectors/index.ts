import type { Connector } from './connector.ts';
import { greenhouse } from './greenhouse.ts';
import { lever } from './lever.ts';

export const connectors = { greenhouse, lever } satisfies Record<string, Connector>;
