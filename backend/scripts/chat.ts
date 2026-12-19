// Talk to the service in the terminal as if you were texting it.
//   npm run chat                 (default number +233200000001)
//   npm run chat -- +233241234567
import { createInterface } from 'node:readline/promises';
import { bootstrap } from '../src/bootstrap.js';
import { handleMessage } from '../src/commands/engine.js';
import { analyse } from '../src/sms/segments.js';

const from = process.argv[2] ?? '+233200000001';
const deps = { ...bootstrap(), gatewayName: 'console' };
const rl = createInterface({ input: process.stdin, output: process.stdout });

console.log(`Texting as ${from}. Wikis: ${Object.keys(deps.config.wikis).join(', ')}. Start with JOIN. Ctrl+C to quit.\n`);
for (;;) {
  const line = await rl.question('you> ');
  const { replies } = await handleMessage(deps, from, line);
  if (!replies.length) console.log('(no reply)');
  for (const r of replies) {
    const a = analyse(r);
    console.log(`\n--- SMS (${a.segments} segment${a.segments === 1 ? '' : 's'}, ${a.encoding}) ---\n${r}\n`);
  }
}
