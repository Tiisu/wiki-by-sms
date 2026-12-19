import { z } from 'zod';

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(3000),
  PUBLIC_BASE_URL: z.string().optional(),
  USER_AGENT: z.string().min(5).default('WikiBySMS/0.1 (local development)'),

  // Wikis the service can read/edit: "code=baseUrl,code=baseUrl".
  // baseUrl is the folder that holds api.php and rest.php:
  //   local Docker wiki: http://localhost:8080
  //   real Wikipedia:    https://tw.wikipedia.org/w
  WIKIS: z.string().default('tw=http://localhost:8080'),
  DEFAULT_WIKI: z.string().default('tw'),

  DB_PATH: z.string().default('data/wiki-by-sms.sqlite'),

  SMS_SENDER: z.enum(['console', 'africastalking', 'arkesel']).default('console'),
  SMS_RECEIVER: z.enum(['console', 'africastalking']).default('console'), // Arkesel cannot receive
  SMS_KEYWORD: z.string().optional(), // e.g. WIKI on a shared short code
  INBOUND_WEBHOOK_TOKEN: z.string().optional(),

  AT_USERNAME: z.string().default('sandbox'), // "sandbox" = Africa's Talking sandbox (no real SMS)
  AT_API_KEY: z.string().optional(),
  AT_SHORTCODE: z.string().optional(),

  ARKESEL_API_KEY: z.string().optional(),
  ARKESEL_SENDER_ID: z.string().max(11).default('WikiSMS'),

  // Local test wiki only: edits are saved with this bot password (Special:BotPasswords).
  // On real Wikipedia each user edits with their own account through OAuth instead.
  WIKI_BOT_USERNAME: z.string().optional(),
  WIKI_BOT_PASSWORD: z.string().optional(),

  // New articles: where they are created (e.g. "Draft:" or "User:SmsBot/"; empty = main namespace),
  // and the minimum length. Both to be agreed with each community (docs/DESIGN.md 10.4).
  NEW_ARTICLE_PREFIX: z.string().default(''),
  NEW_ARTICLE_MIN_WORDS: z.coerce.number().int().nonnegative().default(30),

  DATA_ENCRYPTION_KEY: z.string({ error: 'DATA_ENCRYPTION_KEY is required (32 random bytes, base64)' }),
  PHONE_HMAC_KEY: z.string({ error: 'PHONE_HMAC_KEY is required' }).min(16),

  PAGE_MAX_SEGMENTS: z.coerce.number().int().positive().default(5),
  PAGE_TARGET_CHARS: z.coerce.number().int().positive().default(300),
  SESSION_TTL_HOURS: z.coerce.number().positive().default(24),
  DRAFT_TTL_DAYS: z.coerce.number().positive().default(14),
});

export interface Config {
  env: 'development' | 'test' | 'production';
  port: number;
  publicBaseUrl?: string;
  userAgent: string;
  wikis: Record<string, string>;
  defaultWiki: string;
  dbPath: string;
  smsSender: 'console' | 'africastalking' | 'arkesel';
  smsReceiver: 'console' | 'africastalking';
  smsKeyword?: string;
  inboundWebhookToken?: string;
  africasTalking: { username: string; apiKey?: string; shortCode?: string };
  arkesel: { apiKey?: string; senderId: string };
  wikiBot?: { username: string; password: string };
  newArticlePrefix: string;
  newArticleMinWords: number;
  dataKey: Buffer;
  phoneHmacKey: string;
  pageMaxSegments: number;
  pageTargetChars: number;
  sessionTtlMs: number;
  draftTtlMs: number;
}

export function parseWikis(spec: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const part of spec.split(',').map((s) => s.trim()).filter(Boolean)) {
    const eq = part.indexOf('=');
    if (eq < 1) throw new Error(`WIKIS entry "${part}" must look like code=https://host/path`);
    out[part.slice(0, eq).trim()] = part.slice(eq + 1).trim().replace(/\/+$/, '');
  }
  return out;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const e = schema.parse(env);
  const dataKey = Buffer.from(e.DATA_ENCRYPTION_KEY, 'base64');
  if (dataKey.length !== 32) throw new Error('DATA_ENCRYPTION_KEY must be 32 bytes, base64-encoded');
  const wikis = parseWikis(e.WIKIS);
  if (!wikis[e.DEFAULT_WIKI]) throw new Error(`DEFAULT_WIKI "${e.DEFAULT_WIKI}" is not listed in WIKIS`);
  return {
    env: e.NODE_ENV,
    port: e.PORT,
    publicBaseUrl: e.PUBLIC_BASE_URL,
    userAgent: e.USER_AGENT,
    wikis,
    defaultWiki: e.DEFAULT_WIKI,
    dbPath: e.DB_PATH,
    smsSender: e.SMS_SENDER,
    smsReceiver: e.SMS_RECEIVER,
    smsKeyword: e.SMS_KEYWORD || undefined,
    inboundWebhookToken: e.INBOUND_WEBHOOK_TOKEN || undefined,
    africasTalking: { username: e.AT_USERNAME, apiKey: e.AT_API_KEY, shortCode: e.AT_SHORTCODE || undefined },
    arkesel: { apiKey: e.ARKESEL_API_KEY, senderId: e.ARKESEL_SENDER_ID },
    wikiBot: e.WIKI_BOT_USERNAME && e.WIKI_BOT_PASSWORD ? { username: e.WIKI_BOT_USERNAME, password: e.WIKI_BOT_PASSWORD } : undefined,
    newArticlePrefix: e.NEW_ARTICLE_PREFIX,
    newArticleMinWords: e.NEW_ARTICLE_MIN_WORDS,
    dataKey,
    phoneHmacKey: e.PHONE_HMAC_KEY,
    pageMaxSegments: e.PAGE_MAX_SEGMENTS,
    pageTargetChars: e.PAGE_TARGET_CHARS,
    sessionTtlMs: e.SESSION_TTL_HOURS * 3_600_000,
    draftTtlMs: e.DRAFT_TTL_DAYS * 86_400_000,
  };
}
