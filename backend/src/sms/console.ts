import { randomUUID } from 'node:crypto';
import type { Request } from 'express';
import { InvalidInboundError, pickField, type InboundSms, type SendResult, type SmsGateway } from './gateway.js';
import { analyse } from './segments.js';

/** Local fake: prints outgoing SMS to the terminal and keeps them in `outbox` (used by tests). */
export class ConsoleGateway implements SmsGateway {
  readonly name = 'console';
  readonly outbox: { to: string; text: string }[] = [];

  constructor(private readonly print = true) {}

  async send(to: string, text: string): Promise<SendResult> {
    const a = analyse(text);
    this.outbox.push({ to, text });
    if (this.print) {
      console.log(`\n--> SMS to ${to}  (${a.segments} segment(s), ${a.encoding}, ${a.length} units)\n${text}\n`);
    }
    return { messageId: randomUUID(), segments: a.segments };
  }

  /** Body: { from, text, to? } as JSON or form data. */
  parseInbound(req: Request): InboundSms {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const from = pickField(body, ['from']);
    const text = pickField(body, ['text', 'message']);
    if (!from || text === undefined) throw new InvalidInboundError('expected { from, text }');
    return { from, to: pickField(body, ['to']) ?? 'console', text, receivedAt: new Date(), providerId: randomUUID() };
  }
}
