import type { Connector } from './connector.ts';
import { greenhouse } from './greenhouse.ts';
import { lever } from './lever.ts';
import { workday } from './workday.ts';

export const connectors = { greenhouse, lever, workday } satisfies Record<string, Connector>;
