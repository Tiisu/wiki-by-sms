import { segmentCount } from '../sms/segments.js';
import { splitSentences } from './sentences.js';

/** A sentence and the paragraph (index within its section) it came from. */
export interface SentenceRef {
  para: number;
  text: string;
}

export interface Page {
  sentences: SentenceRef[];
  text: string;
}

export interface PaginateOptions {
  maxSegments: number;
  targetChars: number;
  /** Wraps a page body with its header/footer so the full SMS can be measured. */
  wrap?: (body: string) => string;
}

/** Sentences in the same paragraph are joined by a space; a new paragraph starts a new line. */
export function pageText(sentences: SentenceRef[]): string {
  let out = '';
  let last = -1;
  for (const s of sentences) {
    out += last === -1 ? s.text : (s.para === last ? ' ' : '\n') + s.text;
    last = s.para;
  }
  return out;
}

/** Break a sentence longer than `max` at word boundaries (only used for very long sentences). */
function splitLong(sentence: string, max: number): string[] {
  if (sentence.length <= max) return [sentence];
  const chunks: string[] = [];
  let cur = '';
  for (const w of sentence.split(' ')) {
    if (cur && cur.length + 1 + w.length > max) {
      chunks.push(cur);
      cur = w;
    } else cur = cur ? `${cur} ${w}` : w;
  }
  if (cur) chunks.push(cur);
  return chunks;
}

/**
 * Split a section's paragraphs into SMS pages (docs/DESIGN.md 8.2):
 * the whole section is one page if it fits in maxSegments; otherwise whole
 * sentences are packed into pages of about targetChars.
 */
export function paginate(paragraphs: string[], o: PaginateOptions): Page[] {
  const wrap = o.wrap ?? ((b: string) => b);
  const all: SentenceRef[] = paragraphs.flatMap((p, para) =>
    splitSentences(p).flatMap((s) => splitLong(s, o.targetChars).map((text) => ({ para, text }))),
  );
  if (!all.length) return [];

  const whole = pageText(all);
  if (segmentCount(wrap(whole)) <= o.maxSegments) return [{ sentences: all, text: whole }];

  const groups: SentenceRef[][] = [];
  let cur: SentenceRef[] = [];
  for (const s of all) {
    if (cur.length && pageText([...cur, s]).length > o.targetChars) {
      groups.push(cur);
      cur = [];
    }
    cur.push(s);
  }
  if (cur.length) groups.push(cur);
  return groups.map((sentences) => ({ sentences, text: pageText(sentences) }));
}
