import { createApp } from './app.js';
import { bootstrap } from './bootstrap.js';
import { createReceiver, createSender } from './sms/index.js';

const deps = bootstrap();
const sender = createSender(deps.config);
const receiver = createReceiver(deps.config);
const app = createApp({ ...deps, gatewayName: receiver.name }, { sender, receiver });

app.listen(deps.config.port, () => {
  console.log(`Wiki by SMS listening on http://localhost:${deps.config.port}`);
  console.log(`  send via: ${sender.name}   receive via: ${receiver.name}`);
  console.log(`  wikis: ${Object.entries(deps.config.wikis).map(([k, v]) => `${k}=${v}`).join(', ')}`);
  if (deps.config.env !== 'production') console.log('  dev endpoint: POST /dev/sms  {"from":"+233...","text":"JOIN"}');
});
