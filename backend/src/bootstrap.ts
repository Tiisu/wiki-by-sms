import 'dotenv/config';
import { loadConfig, type Config } from './config.js';
import type { EngineDeps } from './commands/engine.js';
import { openDb } from './db/index.js';
import { MediaWikiClient, type WikiClient } from './wiki/client.js';

/** Build the shared dependencies from environment variables (.env). */
export function bootstrap(): EngineDeps & { config: Config } {
  const config = loadConfig();
  const db = openDb(config.dbPath);
  const wikis: Record<string, WikiClient> = {};
  for (const [code, base] of Object.entries(config.wikis)) wikis[code] = new MediaWikiClient(base, config.userAgent, config.wikiBot);
  return { config, db, wikis };
}
