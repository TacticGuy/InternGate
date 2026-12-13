import type { AtsType } from '@interngate/core';
import { ashby } from './ashby.ts';
import type { Connector } from './connector.ts';
import { greenhouse } from './greenhouse.ts';
import { lever } from './lever.ts';
import { workable } from './workable.ts';
import { workday } from './workday.ts';
import { zoho } from './zoho.ts';

export const connectors = { ashby, greenhouse, lever, workable, workday, zoho } satisfies Partial<Record<AtsType, Connector>>;
