import { randomUUID } from 'node:crypto';
import type { SendResult, SmsSender } from './gateway.js';
import { segmentCount } from './segments.js';

// UNVERIFIED: the endpoint, fields and response below come from Arkesel's public SMS API v2 pages.
// Check them against the documentation in your Arkesel dashboard before using live credit.
const SEND_URL = 'https://sms.arkesel.com/api/v2/sms/send';

/** Arkesel is one-way: it sends SMS but cannot receive replies. Pair it with an SMS_RECEIVER. */
export class ArkeselSender implements SmsSender {
  readonly name = 'arkesel';

  constructor(
    private readonly apiKey: string,
    private readonly senderId: string,
    private readonly sandbox = false,
  ) {}

  async send(to: string, text: string): Promise<SendResult> {
    const res = await fetch(SEND_URL, {
      method: 'POST',
      headers: { 'api-key': this.apiKey, 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({
        sender: this.senderId,
        message: text,
        recipients: [to.replace(/^\+/, '')],
        ...(this.sandbox ? { sandbox: true } : {}),
      }),
      signal: AbortSignal.timeout(15_000),
    });
    const body = (await res.json().catch(() => ({}))) as { status?: string; data?: { id?: string }[]; message?: string };
    if (!res.ok || (body.status && body.status !== 'success')) {
      throw new Error(`Arkesel send failed: HTTP ${res.status} ${body.message ?? ''}`.trim());
    }
    return { messageId: body.data?.[0]?.id ?? randomUUID(), segments: segmentCount(text) };
  }

}
