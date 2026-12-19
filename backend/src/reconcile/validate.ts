import { EditError } from './applyToHtml.js';

export const countRefs = (wt: string) => (wt.match(/<ref[\s>/]/gi) ?? []).length;

/**
 * Checks on the new wikitext before it is saved (docs/DESIGN.md 8.3 step 7):
 * no references lost, no blanking, and only a small part of the page changed.
 */
export function validateWikitext(oldWt: string, newWt: string, userTextLength: number): void {
  if (!newWt.trim()) throw new EditError('validation', 'the new page would be empty');
  // The HTML changed but the wikitext did not: the change was lost (e.g. inside generated content).
  if (newWt === oldWt) throw new EditError('locked', 'the change could not be applied to the wikitext');
  if (countRefs(newWt) < countRefs(oldWt)) throw new EditError('validation', 'a reference would be lost');

  const delta = Math.abs(newWt.length - oldWt.length);
  if (delta > Math.max(300, userTextLength * 2 + 100)) throw new EditError('validation', `page size would change by ${delta} characters`);

  const oldLines = oldWt.split('\n');
  const newLines = new Set(newWt.split('\n'));
  const changed = oldLines.filter((l) => !newLines.has(l)).length;
  if (changed > 6) throw new EditError('validation', `${changed} lines of wikitext would change`);
}
