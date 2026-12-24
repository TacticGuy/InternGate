import type { AtsType } from '@interngate/core';
import { ashby } from './ashby.ts';
import { careersPage } from './careers-page.ts';
import type { Connector } from './connector.ts';
import { greenhouse } from './greenhouse.ts';
import { lever } from './lever.ts';
import { smartrecruiters } from './smartrecruiters.ts';
import { workable } from './workable.ts';
import { workday } from './workday.ts';
import { zoho } from './zoho.ts';

export const connectors = { ashby, 'careers-page': careersPage, greenhouse, lever, smartrecruiters, workable, workday, zoho } satisfies Partial<Record<AtsType, Connector>>;
