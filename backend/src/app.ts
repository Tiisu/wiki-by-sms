import express, { type Request, type Response } from 'express';
import type { EngineDeps } from './commands/engine.js';
import { handleMessage } from './commands/engine.js';
import { safeEqual } from './security/crypto.js';
import { sendSms } from './sms/index.js';
import { InvalidInboundError, type SmsReceiver, type SmsSender } from './sms/gateway.js';
import { analyse } from './sms/segments.js';

export function createApp(deps: EngineDeps, sms: { sender: SmsSender; receiver: SmsReceiver }) {
  const app = express();
  app.disable('x-powered-by');
  // request log (method, path, and field names only, never message text or the token)
  app.use((req, _res, next) => {
    if (req.path !== '/health') {
      console.log(`${new Date().toISOString()} ${req.method} ${req.path}${req.get('cf-connecting-ip') ? ' (via tunnel)' : ''}`);
    }
    next();
  });
  app.use(express.json({ limit: '64kb' }));
  app.use(express.urlencoded({ extended: false, limit: '64kb' }));

  app.get('/health', (_req, res) => {
    res.json({ ok: true, sender: sms.sender.name, receiver: sms.receiver.name, wikis: Object.keys(deps.config.wikis) });
  });

  // Receiving provider's webhook for incoming SMS. Replies go out through the sending provider.
  app.post('/sms/inbound', async (req: Request, res: Response) => {
    const token = deps.config.inboundWebhookToken;
    if (token && !safeEqual(String(req.query.token ?? req.get('x-webhook-token') ?? ''), token)) {
      console.warn(`/sms/inbound refused: missing or wrong token (fields: ${Object.keys(req.body ?? {}).join(', ') || 'none'})`);
      res.sendStatus(401);
      return;
    }
    let inbound;
    try {
      inbound = sms.receiver.parseInbound(req);
    } catch (err) {
      console.warn('/sms/inbound refused: unreadable payload:', err instanceof Error ? err.message : err);
      res.status(400).json({ error: err instanceof InvalidInboundError ? err.message : 'bad request' });
      return;
    }
    res.sendStatus(200); // acknowledge quickly; providers retry slow webhooks
    try {
      const { userId, replies } = await handleMessage(deps, inbound.from, inbound.text);
      for (const r of replies) await sendSms(deps.db, sms.sender, inbound.from, r, userId);
    } catch (err) {
      console.error('inbound processing failed:', err);
    }
  });

  // Development only: send a message and get the replies back in the HTTP response.
  if (deps.config.env !== 'production') {
    app.post('/dev/sms', async (req: Request, res: Response) => {
      // Never through a tunnel or proxy: only from this machine.
      if (req.get('cf-connecting-ip') || req.get('x-forwarded-for')) {
        res.sendStatus(404);
        return;
      }
      const { from, text } = (req.body ?? {}) as { from?: string; text?: string };
      if (!from || typeof text !== 'string') {
        res.status(400).json({ error: 'expected JSON { "from": "+233...", "text": "..." }' });
        return;
      }
      const { replies } = await handleMessage(deps, from, text);
      res.json({ replies: replies.map((r) => ({ text: r, ...analyse(r) })) });
    });
  }

  return app;
}
