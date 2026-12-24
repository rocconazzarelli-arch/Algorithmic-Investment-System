// Bundles src/ into web/app.js. The long part of the statistics is computed once, here.
import { build } from 'esbuild';
import { writeFileSync } from 'node:fs';
import { makeMarket, analyse } from './src/model/market.js';

const m = makeMarket();
for (const _ of analyse(m));
const known = Object.fromEntries(m.candidates.map(({ symbol, prediction: { valid, probability } }) => [symbol, valid ? probability : null]));
writeFileSync('src/model/predictions.json', JSON.stringify(known) + '\n');
await build({ entryPoints: { app: 'src/app.js' }, outdir: 'web', bundle: true, format: 'esm', target: 'safari17', minify: !process.argv.includes('--dev'), logLevel: 'info', legalComments: 'none' });
