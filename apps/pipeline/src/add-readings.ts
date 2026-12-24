// Adds the readings in another copy of details.json, such as one made on a laptop, to this computer's own.
//   node src/add-readings.ts path/to/details.json
import { mkdir, readFile } from 'node:fs/promises';
import { addReadings } from './details.ts';
import { OUT, readDetails, writeDetails } from './site.ts';

const path = process.argv[2];
if (!path) throw new Error('Give the file to add: node src/add-readings.ts path/to/details.json');

const { details, added, invalid } = addReadings(await readDetails(), JSON.parse(await readFile(path, 'utf8')));
await mkdir(OUT, { recursive: true });
await writeDetails(details);
console.log(`Added ${added} readings, ${Object.keys(details).length} in all.`);
if (invalid) console.error(`Ignored ${invalid} that are not valid readings.`);
