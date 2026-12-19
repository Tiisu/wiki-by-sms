// Sentence splitting for Twi, Dagbani and English text. Used both when paging
// text out and when matching a user's edited reply back (docs/DESIGN.md 8.2, 8.3).

const ABBREVIATIONS = new Set([
  'dr', 'mr', 'mrs', 'ms', 'prof', 'st', 'no', 'vol', 'etc', 'e.g', 'i.e', 'cf', 'vs', 'jr', 'sr',
  'jan', 'feb', 'mar', 'apr', 'jun', 'jul', 'aug', 'sep', 'sept', 'oct', 'nov', 'dec', 'fig', 'p', 'pp',
]);

const END = /[.!?։]+["'”’)\]]*(?=\s|$)/gu;

export function normalizeText(text: string): string {
  return text.normalize('NFC').replace(/\s+/g, ' ').trim();
}

export function splitSentences(input: string): string[] {
  const text = normalizeText(input);
  if (!text) return [];
  const out: string[] = [];
  let start = 0;
  for (const m of text.matchAll(END)) {
    const end = m.index + m[0].length;
    if (m[0].startsWith('.') && m[0].length === 1) {
      const rawWord = text.slice(start, m.index).split(' ').pop() ?? '';
      const lastWord = rawWord.toLowerCase();
      const next = text.slice(end).trimStart();
      // Don't split after abbreviations, initials ("J."), or when the next word starts in lower case or a digit.
      if (ABBREVIATIONS.has(lastWord) || /^\p{Lu}$/u.test(rawWord) || /^[\p{Ll}\d]/u.test(next)) continue;
    }
    const s = text.slice(start, end).trim();
    if (s) out.push(s);
    start = end;
  }
  const tail = text.slice(start).trim();
  if (tail) out.push(tail);
  return out;
}
