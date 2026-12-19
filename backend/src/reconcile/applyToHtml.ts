import { textMap, type ParaRef, type Segment } from '../content/dom.js';
import { diffHunks, tokenize } from './lcs.js';

export type EditErrorCode = 'noChange' | 'refDelete' | 'locked' | 'notFound' | 'unsupported' | 'verifyFailed' | 'validation';

export class EditError extends Error {
  constructor(
    readonly code: EditErrorCode,
    message: string = code,
  ) {
    super(message);
  }
}

export interface ParaChange {
  /** Short old/new fragments around each change, for the confirmation SMS. */
  fragments: { old: string; new: string }[];
  linksRemoved: number;
}

const INLINE_REMOVABLE = 'a, b, i, u, s, small, big, span, em, strong';
const collapse = (s: string) => s.replace(/\s+/g, ' ').trim();

/**
 * Change one paragraph's visible text to `newText`, editing only DOM text nodes so references,
 * links and templates stay where they are (docs/DESIGN.md 8.3 step 5). Word-level diff: only the
 * words that changed are touched.
 */
export function applyParagraphText(p: ParaRef, skip: Set<Element>, newTextIn: string): ParaChange {
  const newText = collapse(newTextIn);
  const tm = textMap(p.el, skip, p.isItem);
  if (tm.norm !== tm.norm.normalize('NFC')) throw new EditError('unsupported', 'paragraph text is not NFC');

  const oldTok = tokenize(tm.norm);
  const newTok = tokenize(newText);
  const hunks = diffHunks(oldTok, newTok);
  const offsets: number[] = [];
  let acc = 0;
  for (const t of oldTok) {
    offsets.push(acc);
    acc += t.length;
  }
  offsets.push(acc);

  const fragments: ParaChange['fragments'] = [];
  for (const h of [...hunks].reverse()) {
    const a = offsets[h.aStart]!;
    const b = offsets[h.aEnd]!;
    const ins = newTok.slice(h.bStart, h.bEnd).join('');
    const deleted = tm.norm.slice(a, b);

    const rawA = a < tm.norm.length ? tm.map[a]! : tm.map.length ? tm.map[tm.map.length - 1]! + 1 : tm.raw.length;
    const rawB = b > a ? tm.map[b - 1]! + 1 : rawA;

    // Deleting a whole sentence that has a reference would leave the reference on the wrong sentence.
    if (!ins.trim() && /[.!?։]/.test(deleted) && tm.refs.some((r) => r >= rawA && r <= rawB)) {
      throw new EditError('refDelete', 'cannot delete a sentence that has a source');
    }
    splice(p.el, tm.segs, rawA, rawB, ins);
    fragments.unshift({ old: context(tm.norm, a, b), new: context(newText, offsetOf(newTok, h.bStart), offsetOf(newTok, h.bEnd)) });
  }

  // Remove inline elements (e.g. a link) whose whole text was deleted.
  let linksRemoved = 0;
  for (const el of [...p.el.querySelectorAll(INLINE_REMOVABLE)]) {
    if (el.getAttribute('typeof') || skip.has(el) || el.children.length || (el.textContent ?? '') !== '') continue;
    if (el.tagName === 'A') linksRemoved++;
    el.remove();
  }

  const after = textMap(p.el, skip, p.isItem).norm;
  if (after !== newText) throw new EditError('verifyFailed', `expected "${newText}" got "${after}"`);
  return { fragments, linksRemoved };
}

const offsetOf = (tok: string[], i: number) => tok.slice(0, i).join('').length;

/** The changed text with a little context, e.g. "…firi Asantehene Nana…". */
function context(text: string, a: number, b: number, pad = 12): string {
  const s = Math.max(0, text.lastIndexOf(' ', Math.max(0, a - pad)) + 1);
  let e = text.indexOf(' ', Math.min(text.length, b + pad));
  if (e < 0) e = text.length;
  return `${s > 0 ? '…' : ''}${text.slice(s, e)}${e < text.length ? '…' : ''}`;
}

const isDirectChild = (seg: Segment, para: Element) => seg.node.parentNode === para;

const lockedError = () => new EditError('locked', 'that text comes from a template and cannot be edited by SMS');

/** Replace raw characters [rawA, rawB) across text nodes with `ins`. */
function splice(para: Element, segs: Segment[], rawA: number, rawB: number, ins: string): void {
  if (rawA === rawB) {
    if (!ins) return;
    const prev = segs.find((s) => s.start < rawA && s.end >= rawA && !s.locked);
    const next = segs.find((s) => s.start <= rawA && s.end > rawA && !s.locked);
    if (!prev && !next && segs.some((s) => s.start <= rawA && s.end >= rawA)) throw lockedError();
    // Prefer plain paragraph text over text inside a link, so new words don't become link text.
    const pick =
      [prev, next].find((s) => s && isDirectChild(s, para)) ?? prev ?? next;
    if (!pick) {
      para.appendChild(para.ownerDocument.createTextNode(ins));
      return;
    }
    const off = rawA - pick.start;
    pick.node.data = pick.node.data.slice(0, off) + ins + pick.node.data.slice(off);
    return;
  }
  const hit = segs.filter((s) => s.end > rawA && s.start < rawB);
  if (hit.some((s) => s.locked)) throw lockedError();
  // Put new text in plain paragraph text when possible, not inside a link that is being shortened.
  const target = hit.find((s) => isDirectChild(s, para)) ?? hit[0];
  hit.forEach((s) => {
    const from = Math.max(rawA, s.start) - s.start;
    const to = Math.min(rawB, s.end) - s.start;
    s.node.data = s.node.data.slice(0, from) + (s === target ? ins : '') + s.node.data.slice(to);
  });
}
