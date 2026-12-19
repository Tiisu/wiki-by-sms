import { parseDoc, sectionRefs, skipSet } from './dom.js';

export interface Section {
  /** Parsoid's data-mw-section-id (0 = lead). */
  id: number;
  heading: string;
  level: number;
  /** Readable text per paragraph; list items start with "- ". */
  paragraphs: string[];
}

/** Extract readable sections from Parsoid HTML (docs/DESIGN.md 8.1). Sections with no text are dropped. */
export function extractSections(html: string): Section[] {
  const doc = parseDoc(html);
  return sectionRefs(doc, skipSet(doc))
    .filter((s) => s.paras.length)
    .map((s) => ({
      id: s.id,
      heading: s.heading.normalize('NFC'),
      level: s.level,
      paragraphs: s.paras.map((p) => (p.isItem ? '- ' : '') + p.text.normalize('NFC')),
    }));
}
