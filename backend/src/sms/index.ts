import type { Config } from '../config.js';
import type { Db } from '../db/index.js';
import { logSms } from '../db/repo.js';
import { AfricasTalkingGateway } from './africastalking.js';
import { ArkeselSender } from './arkesel.js';
import { ConsoleGateway } from './console.js';
import type { SmsReceiver, SmsSender } from './gateway.js';
import { analyse } from './segments.js';

/** The API key is only needed for sending; receiving just parses the callback. */
function africasTalking(config: Config, forSending: boolean): AfricasTalkingGateway {
  const at = config.africasTalking;
  if (forSending && !at.apiKey) throw new Error("SMS_SENDER=africastalking needs AT_API_KEY (sandbox app: Settings > API Key)");
  return new AfricasTalkingGateway(at.username, at.apiKey ?? '', at.shortCode);
}

export function createSender(config: Config): SmsSender {
  switch (config.smsSender) {
    case 'console':
      return new ConsoleGateway();
    case 'africastalking':
      return africasTalking(config, true);
    case 'arkesel':
      if (!config.arkesel.apiKey) throw new Error('SMS_SENDER=arkesel needs ARKESEL_API_KEY');
      return new ArkeselSender(config.arkesel.apiKey, config.arkesel.senderId, config.env !== 'production');
  }
}

export function createReceiver(config: Config): SmsReceiver {
  switch (config.smsReceiver) {
    case 'console':
      return new ConsoleGateway();
    case 'africastalking':
      return africasTalking(config, false);
  }
}

/** Send one SMS and record it (segments and encoding only, never the text) in sms_log. */
export async function sendSms(db: Db, sender: SmsSender, to: string, text: string, userId: number | null) {
  const a = analyse(text);
  try {
    const r = await sender.send(to, text);
    logSms(db, { direction: 'out', userId, segments: a.segments, encoding: a.encoding, gateway: sender.name, gatewayId: r.messageId, status: 'sent' });
    return r;
  } catch (err) {
    logSms(db, { direction: 'out', userId, segments: a.segments, encoding: a.encoding, gateway: sender.name, status: 'failed' });
    throw err;
  }
}
