import { normalizeText, splitSentences } from '../content/sentences.js';
import { cleanSource, LINK_RE } from '../content/links.js';

// A new article being written by SMS (docs/DESIGN.md 5.5, 8.5).
// Paragraph text holds reference markers \uE000<n>\uE001 pointing into `refs`.

export interface DraftSection {
  /** '' for the lead (text before the first SECTION). */
  heading: string;
  paras: string[];
}

export interface Draft {
  wiki: string;
  title: string;
  sections: DraftSection[];
  refs: string[];
}

export const REF_MARK = /\uE000(\d+)\uE001/g;
const mark = (n: number) => `\uE000${n}\uE001`;
/** Visible text: no source markers, links as their text. */
const stripMarks = (s: string) => s.replace(REF_MARK, '').replace(LINK_RE, (_m, t: string, label?: string) => label ?? t);

export function newDraft(wiki: string, title: string): Draft {
  return { wiki, title, sections: [{ heading: '', paras: [] }], refs: [] };
}

const current = (d: Draft) => d.sections[d.sections.length - 1]!;

/**
 * Add a message's text. Messages are joined with spaces; a blank line inside a message
 * starts a new paragraph (SMS apps often split long text, so one message != one paragraph).
 */
export function addText(d: Draft, text: string): void {
  const chunks = text
    .split(/\n\s*\n/)
    .map((c) => normalizeText(c))
    .filter(Boolean);
  const sec = current(d);
  chunks.forEach((chunk, i) => {
    if (i === 0 && sec.paras.length) sec.paras[sec.paras.length - 1] += ` ${chunk}`;
    else sec.paras.push(chunk);
  });
}

export function addSection(d: Draft, heading: string): void {
  const h = normalizeText(heading).replace(/^=+|=+$/g, '').trim();
  d.sections.push({ heading: h, paras: [] });
}

export type RefResult = 'ok' | 'noText' | 'empty';

/** Attach a source to the last sentence written. */
export function addRef(d: Draft, source: string): RefResult {
  const src = normalizeText(source);
  if (!src) return 'empty';
  const sec = [...d.sections].reverse().find((s) => s.paras.length);
  if (!sec) return 'noText';
  d.refs.push(cleanSource(src));
  sec.paras[sec.paras.length - 1] += mark(d.refs.length - 1);
  return 'ok';
}

export interface DraftStats {
  words: number;
  sections: number;
  sources: number;
  /** Sentences with no source after them (for the warning). */
  unsourcedSentences: number;
}

export function stats(d: Draft): DraftStats {
  const paras = d.sections.flatMap((s) => s.paras);
  const words = paras.map(stripMarks).join(' ').split(/\s+/).filter(Boolean).length;
  // Text between source markers: its last sentence has a source, the others don't.
  let unsourced = 0;
  for (const p of paras) {
    const chunks = p.split(/\uE000\d+\uE001/);
    chunks.forEach((chunk, i) => {
      const n = splitSentences(chunk).length;
      const sourced = i < chunks.length - 1 && n > 0 ? 1 : 0;
      unsourced += n - sourced;
    });
  }
  return { words, sections: d.sections.filter((s) => s.heading).length, sources: d.refs.length, unsourcedSentences: unsourced };
}

/** Plain-text preview for SHOW: the start of the text, with [1] style source numbers. */
export function previewText(d: Draft, maxChars: number): string {
  const lines: string[] = [];
  for (const s of d.sections) {
    if (s.heading) lines.push(`== ${s.heading} ==`);
    for (const p of s.paras) lines.push(p.replace(REF_MARK, (_m, n: string) => `[${Number(n) + 1}]`));
  }
  const text = lines.join('\n');
  return text.length > maxChars ? `${text.slice(0, maxChars - 1)}…` : text;
}

export const isEmpty = (d: Draft) => d.sections.every((s) => !s.paras.length);
