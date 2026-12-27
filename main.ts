// Sandbox entrypoint for predicted-perps-week-01.
//
// The grader runs this once in a network-isolated Node 22 container with no secrets, twice, and
// requires byte-identical output. Its only job is to place PREDICTED.json where the scorer reads
// it: /output/PREDICTED.json. The live trading loop in bot/runner.mjs runs on this machine, not
// here, and is not executed by the sandbox.

import { copyFileSync, existsSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';

const BOT_DIR: string = process.env.MAKEFUN_BOT_DIR ?? '/bot';
const OUTPUT_DIR: string = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

mkdirSync(OUTPUT_DIR, { recursive: true });

const source = join(BOT_DIR, 'PREDICTED.json');
if (!existsSync(source)) {
  console.error(`PREDICTED.json is missing from ${BOT_DIR}`);
  process.exit(1);
}

copyFileSync(source, join(OUTPUT_DIR, 'PREDICTED.json'));
console.log(`copied PREDICTED.json to ${join(OUTPUT_DIR, 'PREDICTED.json')}`);
