// GSM 03.38 character sets. Anything outside them forces UCS-2 encoding,
// which is the case for Twi and Dagbani letters (ɛ ɔ ŋ ɣ ʒ).
const GSM_BASIC = new Set(
  '@£$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ !"#¤%&\'()*+,-./0123456789:;<=>?' +
    '¡ABCDEFGHIJKLMNOPQRSTUVWXYZÄÖÑÜ§¿abcdefghijklmnopqrstuvwxyzäöñüà',
);
const GSM_EXTENDED = new Set('^{}\\[~]|€\f'); // each costs 2 septets

export type Encoding = 'GSM-7' | 'UCS-2';

export function isGsm7(text: string): boolean {
  for (const ch of text) if (!GSM_BASIC.has(ch) && !GSM_EXTENDED.has(ch)) return false;
  return true;
}

export function encodingOf(text: string): Encoding {
  return isGsm7(text) ? 'GSM-7' : 'UCS-2';
}

/** Length in encoding units: septets for GSM-7, UTF-16 code units for UCS-2. */
export function smsLength(text: string): number {
  if (!isGsm7(text)) return text.length;
  let n = 0;
  for (const ch of text) n += GSM_EXTENDED.has(ch) ? 2 : 1;
  return n;
}

export function segmentCount(text: string): number {
  const len = smsLength(text);
  if (len === 0) return 1;
  if (isGsm7(text)) return len <= 160 ? 1 : Math.ceil(len / 153);
  return len <= 70 ? 1 : Math.ceil(len / 67);
}

export function analyse(text: string): { encoding: Encoding; length: number; segments: number } {
  return { encoding: encodingOf(text), length: smsLength(text), segments: segmentCount(text) };
}
