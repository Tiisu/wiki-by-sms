import { isGenerated, parseDoc, sectionRefs, serialize, skipSet, type SectionRef } from '../content/dom.js';
import type { SentenceRef } from '../content/paginate.js';
import { normalizeText, splitSentences } from '../content/sentences.js';
import { enrichDom, previewText } from '../content/links.js';
import { applyParagraphText, EditError, type ParaChange } from './applyToHtml.js';
import { diffHunks } from './lcs.js';

export interface EditResult {
  html: string;
  fragments: { old: string; new: string }[];
  linksRemoved: number;
  changedParas: number;
  linksAdded: number;
  refsAdded: number;
  /** Targets of links the user added (to warn about missing articles). */
  linkTargets: string[];
}

const short = (s: string) => (s.length > 60 ? `${s.slice(0, 59)}…` : s);

/** Turn typed [[links]] and REF tokens in the changed elements into real links and <ref>s. */
function enrich(result: EditResult, els: Element[], sources: string[]): void {
  for (const el of els) {
    const e = enrichDom(el, sources);
    result.linksAdded += e.linksAdded;
    result.refsAdded += e.refsAdded;
    result.linkTargets.push(...e.targets);
  }
  result.fragments = result.fragments.map((f) => ({ old: f.old, new: previewText(f.new) }));
}

function findSection(html: string, sectionId: number) {
  const doc = parseDoc(html);
  const skip = skipSet(doc);
  const section = sectionRefs(doc, skip).find((s) => s.id === sectionId);
  if (!section) throw new EditError('notFound', `section ${sectionId} not found`);
  return { doc, skip, section };
}

const stripItemPrefix = (s: string) => s.replace(/^- /, '');

/**
 * Apply a user's plain-text version of one SMS page to the page's Parsoid HTML (docs/DESIGN.md 8.3).
 * `pageSentences` are the sentences that were sent (with their paragraph index in the section);
 * `newText` is what the user sent back.
 */
export function applyPageEdit(html: string, sectionId: number, pageSentences: SentenceRef[], newText: string, sources: string[] = []): EditResult {
  const { doc, skip, section } = findSection(html, sectionId);
  const oldS = pageSentences;
  const newS = splitSentences(newText);
  if (!newS.length) throw new EditError('noChange', 'empty edit');

  // 1. Match sentences, and decide which paragraph each new sentence belongs to.
  const hunks = diffHunks(oldS.map((s) => s.text), newS);
  if (!hunks.length) throw new EditError('noChange');
  const paraOfNew: number[] = new Array(newS.length);
  let i = 0;
  let j = 0;
  const assignEqualUntil = (ai: number) => {
    while (i < ai) paraOfNew[j++] = oldS[i++]!.para;
  };
  for (const h of hunks) {
    assignEqualUntil(h.aStart);
    const k = h.aEnd - h.aStart;
    const m = h.bEnd - h.bStart;
    for (let t = 0; t < m; t++) {
      let para: number;
      if (k === m) para = oldS[h.aStart + t]!.para; // one-to-one
      else if (k > 0) para = oldS[h.aStart]!.para;
      else para = (oldS[h.aStart - 1] ?? oldS[h.aStart] ?? oldS[0])!.para; // pure insertion
      paraOfNew[h.bStart + t] = para;
    }
    i = h.aEnd;
    j = h.bEnd;
  }
  assignEqualUntil(oldS.length);

  // 2. New text of each paragraph on this page: replace the page's part of the paragraph.
  const paras = [...new Set(oldS.map((s) => s.para))];
  const result: EditResult = { html, fragments: [], linksRemoved: 0, changedParas: 0, linksAdded: 0, refsAdded: 0, linkTargets: [] };
  const changedEls: Element[] = [];
  for (const para of paras) {
    const ref = section.paras[para];
    if (!ref) throw new EditError('notFound', `paragraph ${para} not found`);
    const full = (ref.isItem ? '- ' : '') + ref.text.normalize('NFC');
    const oldSlice = oldS.filter((s) => s.para === para).map((s) => s.text).join(' ');
    const at = full.indexOf(oldSlice);
    if (at < 0) throw new EditError('notFound', 'page text no longer matches the article');
    const newSlice = newS.filter((_, n) => paraOfNew[n] === para).join(' ');
    let updated = normalizeText(full.slice(0, at) + newSlice + full.slice(at + oldSlice.length));
    if (ref.isItem) updated = stripItemPrefix(updated);
    if (updated === ref.text) continue;
    if (!updated) throw new EditError('unsupported', 'removing a whole paragraph is not supported yet');
    const change: ParaChange = applyParagraphText(ref, skip, updated);
    result.fragments.push(...change.fragments);
    result.linksRemoved += change.linksRemoved;
    result.changedParas++;
    changedEls.push(ref.el);
  }
  if (!result.changedParas) throw new EditError('noChange');
  enrich(result, changedEls, sources);
  result.html = serialize(doc);
  return result;
}

/** Add a new paragraph at the end of a section's own text (before any subsections). ADD command. */
export function applyAddParagraph(html: string, sectionId: number, text: string, sources: string[] = []): EditResult {
  const { doc, section } = findSection(html, sectionId);
  const clean = normalizeText(text);
  if (!clean) throw new EditError('noChange', 'empty text');
  const p = doc.createElement('p');
  p.textContent = clean;
  insertAtSectionEnd(section, p);
  const result: EditResult = { html, fragments: [{ old: '', new: clean }], linksRemoved: 0, changedParas: 1, linksAdded: 0, refsAdded: 0, linkTargets: [] };
  enrich(result, [p], sources);
  result.fragments = result.fragments.map((f) => ({ old: f.old, new: short(f.new) }));
  result.html = serialize(doc);
  return result;
}

/** After the section's last paragraph or list (so before trailing categories, stub templates and subsections). */
function insertAtSectionEnd(section: SectionRef, el: Element) {
  const own = [...section.el.children];
  const firstSub = own.findIndex((c) => c.tagName === 'SECTION');
  const body = firstSub < 0 ? own : own.slice(0, firstSub);
  const lastText = [...body].reverse().find((c) => ['P', 'UL', 'OL', 'DL'].includes(c.tagName) && !isGenerated(c) && c.textContent!.trim());
  if (lastText) lastText.after(el);
  else if (firstSub >= 0) section.el.insertBefore(el, own[firstSub]!);
  else section.el.appendChild(el);
}
