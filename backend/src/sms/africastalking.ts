import { randomUUID } from 'node:crypto';
import type { Request } from 'express';
import { InvalidInboundError, pickField, type InboundSms, type SendResult, type SmsGateway } from './gateway.js';
import { segmentCount } from './segments.js';

/**
 * Africa's Talking: sends AND receives, so it can test the full two-way flow.
 * With username "sandbox" everything goes to the sandbox: no real SMS, no cost.
 * Messages appear in the web phone simulator (https://simulator.africastalking.com).
 *
 * Inbound: set the sandbox app's SMS > Callback URL > Incoming Messages to
 *   https://<your-tunnel>/sms/inbound   (it can't reach localhost; use cloudflared or ngrok)
 * AT posts form data: from, to, text, id, linkId, date. Verified with the sandbox simulator
 * on 19 Dec 2026 (inbound parsed, replies delivered to the simulator).
 */
export class AfricasTalkingGateway implements SmsGateway {
  readonly name: string;
  private readonly baseUrl: string;

  constructor(
    private readonly username: string,
    private readonly apiKey: string,
    /** Our short code (sandbox short codes are created in the simulator/dashboard). */
    private readonly shortCode?: string,
  ) {
    const sandbox = username === 'sandbox';
    this.name = sandbox ? 'africastalking-sandbox' : 'africastalking';
    this.baseUrl = sandbox ? 'https://api.sandbox.africastalking.com' : 'https://api.africastalking.com';
  }

  async send(to: string, text: string): Promise<SendResult> {
    try {
      return await this.sendOnce(to, text);
    } catch (e) {
      // the sandbox sometimes refuses a request (seen: HTTP 403 with no body); try once more
      console.warn(`${(e as Error).message}; retrying in 2 s`);
      await new Promise((r) => setTimeout(r, 2000));
      return this.sendOnce(to, text);
    }
  }

  private async sendOnce(to: string, text: string): Promise<SendResult> {
    const form = new URLSearchParams({ username: this.username, to, message: text });
    if (this.shortCode) form.set('from', this.shortCode);
    const res = await fetch(`${this.baseUrl}/version1/messaging`, {
      method: 'POST',
      headers: {
        apiKey: this.apiKey,
        accept: 'application/json',
        'content-type': 'application/x-www-form-urlencoded',
      },
      body: form,
      signal: AbortSignal.timeout(15_000),
    });
    const raw = await res.text();
    let parsed: unknown = {};
    try {
      parsed = JSON.parse(raw);
    } catch {
      // not JSON (e.g. an HTML error page)
    }
    const body = parsed as {
      SMSMessageData?: { Message?: string; Recipients?: { messageId?: string; status?: string; statusCode?: number }[] };
    };
    const r = body.SMSMessageData?.Recipients?.[0];
    if (!res.ok || !r || (r.statusCode !== undefined && r.statusCode >= 400)) {
      const reason = body.SMSMessageData?.Message ?? r?.status ?? raw.replace(/\s+/g, ' ').slice(0, 200);
      throw new Error(`Africa's Talking send failed: HTTP ${res.status} ${reason}`.trim());
    }
    return { messageId: r.messageId ?? randomUUID(), segments: segmentCount(text) };
  }

  parseInbound(req: Request): InboundSms {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const from = pickField(body, ['from']);
    const text = pickField(body, ['text']) ?? (typeof body.text === 'string' ? body.text : undefined);
    if (!from || text === undefined) {
      console.warn("Africa's Talking inbound: unexpected payload fields:", Object.keys(body).join(', '));
      throw new InvalidInboundError("expected Africa's Talking fields: from, text");
    }
    const date = pickField(body, ['date']);
    return {
      from,
      to: pickField(body, ['to']) ?? '',
      text,
      receivedAt: date && !Number.isNaN(Date.parse(date)) ? new Date(date) : new Date(),
      providerId: pickField(body, ['id']) ?? randomUUID(),
    };
  }
}
