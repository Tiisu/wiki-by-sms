import type { Request } from 'express';

export interface InboundSms {
  from: string;
  to: string;
  text: string;
  receivedAt: Date;
  providerId: string;
}

export interface SendResult {
  messageId: string;
  segments: number;
}

/**
 * Sending and receiving are separate roles, because one provider may not do both
 * (Arkesel is send-only). Configure them independently with SMS_SENDER / SMS_RECEIVER.
 */
export interface SmsSender {
  readonly name: string;
  send(to: string, text: string): Promise<SendResult>;
}

export interface SmsReceiver {
  readonly name: string;
  /** Normalise the provider's inbound webhook body. Throws if the body is not a valid message. */
  parseInbound(req: Request): InboundSms;
}

/** A provider that does both. */
export type SmsGateway = SmsSender & SmsReceiver;

export class InvalidInboundError extends Error {}

/** Pick the first non-empty string field among likely names (providers differ). */
export function pickField(body: Record<string, unknown>, names: string[]): string | undefined {
  for (const n of names) {
    const v = body[n];
    if (typeof v === 'string' && v.trim() !== '') return v;
    if (typeof v === 'number') return String(v);
  }
  return undefined;
}
