import { REF_MARK, type Draft } from './draft.js';
import { refToken, richTextToHtml } from '../content/links.js';

/**
 * Heading used for the sources section on each wiki. Twi: the most common heading on
 * tw.wikipedia (checked in the dump, Dec 2026). To confirm with each community (docs/DESIGN.md 10.4).
 */
export const REFERENCES_HEADING: Record<string, string> = {
  tw: 'Beaɛ a menyaa mmoa firiiɛ',
};

const escapeHtml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const token = (n: number) => `WBSREFTOKEN${n}X`;

/**
 * HTML for the article body. User text goes into HTML as plain text, so when Parsoid converts
 * it to wikitext, anything that looks like markup ([[ ]], '' , {{ }}, ~~~~) is escaped.
 * References are left as tokens and replaced afterwards (see toWikitext).
 */
export function draftToHtml(d: Draft): string {
  const body: string[] = [];
  for (const s of d.sections) {
    if (s.heading) body.push(`<h2>${escapeHtml(s.heading)}</h2>`);
    for (const p of s.paras) {
      // [[links]] become real links; sources stay as tokens (replaced in finishWikitext)
      const withLinks = richTextToHtml(p.replace(REF_MARK, (_m, n: string) => refToken(Number(n))), []);
      body.push(`<p>${withLinks.replace(/\uE002(\d+)\uE003/g, (_m, n: string) => token(Number(n)))}</p>`);
    }
  }
  return `<!DOCTYPE html><html><head><meta charset="utf-8"></head><body>${body.join('\n')}</body></html>`;
}

/** Text inside <ref>…</ref>: a URL as is, anything else with markup neutralised. */
export function refBody(source: string): string {
  const s = source.replace(/</g, '&lt;');
  return /\[\[|\]\]|\{\{|\}\}|''|~~~|\|/.test(s) ? `<nowiki>${s}</nowiki>` : s;
}

/** Final wikitext: Parsoid's output with reference tokens replaced and a sources section added. */
export function finishWikitext(d: Draft, parsoidWikitext: string): string {
  // Parsoid leaves ~~~~ alone, but MediaWiki would turn it into a signature when saving.
  let wt = parsoidWikitext.replace(/~{3,}/g, (m) => `<nowiki>${m}</nowiki>`);
  wt = wt.replace(/WBSREFTOKEN(\d+)X/g, (_m, n: string) => `<ref>${refBody(d.refs[Number(n)] ?? '')}</ref>`);
  wt = wt.trim();
  if (d.refs.length) {
    const heading = REFERENCES_HEADING[d.wiki] ?? 'References';
    wt += `\n\n== ${heading} ==\n<references />`;
  }
  return `${wt}\n`;
}
