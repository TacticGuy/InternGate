import type { AtsType } from '@interngate/core';
import { amazon } from './amazon.ts';
import { ashby } from './ashby.ts';
import { careersPage } from './careers-page.ts';
import type { Connector } from './connector.ts';
import { feed } from './feed.ts';
import { greenhouse } from './greenhouse.ts';
import { keka } from './keka.ts';
import { lever } from './lever.ts';
import { oracle } from './oracle.ts';
import { phenom } from './phenom.ts';
import { smartrecruiters } from './smartrecruiters.ts';
import { workable } from './workable.ts';
import { workday } from './workday.ts';
import { zoho } from './zoho.ts';

export const connectors = { amazon, ashby, 'careers-page': careersPage, feed, greenhouse, keka, lever, oracle, phenom, smartrecruiters, workable, workday, zoho } satisfies Partial<Record<AtsType, Connector>>;
