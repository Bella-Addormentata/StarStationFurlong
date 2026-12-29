// Writes the background program's copy of the ferry code: `npm run build:ferry`.
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { BUNDLE_PATH, buildFerryBundle } from './ferryBundle.mjs';

const { text } = await buildFerryBundle();
mkdirSync(dirname(BUNDLE_PATH), { recursive: true });
writeFileSync(BUNDLE_PATH, text);
console.log(`wrote ${BUNDLE_PATH} (${text.length} bytes)`);
