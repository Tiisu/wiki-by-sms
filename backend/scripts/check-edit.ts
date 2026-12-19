// End-to-end check of edit reconciliation against a real wiki (no saving):
// change one word on the first page of an article, convert to wikitext with Parsoid,
// validate, and print exactly which wikitext lines changed.
//   npm run check-edit -- Kumase Gaana [--base http://localhost:8080]
import { extractSections } from '../src/content/clean.js';
import { paginate } from '../src/content/paginate.js';
import { applyPageEdit } from '../src/reconcile/edit.js';
import { countRefs, validateWikitext } from '../src/reconcile/validate.js';
import { MediaWikiClient } from '../src/wiki/client.js';

const args = process.argv.slice(2);
const bi = args.indexOf('--base');
const base = bi >= 0 ? args.splice(bi, 2)[1]! : 'http://localhost:8080';
const titles = args.length ? args : ['Gaana', 'Kumase', 'Sekune-Takorade', 'Twi'];
const wiki = new MediaWikiClient(base, 'WikiBySMS/0.1 (check-edit script)');

let failures = 0;
for (const title of titles) {
  const page = await wiki.getPage(title);
  if (!page) {
    console.log(`✗ ${title}: not found`);
    failures++;
    continue;
  }
  const sections = extractSections(page.html);
  let done = false;
  for (const s of sections) {
    for (const p of paginate(s.paragraphs, { maxSegments: 5, targetChars: 300 })) {
      const target = p.sentences.find((x) => x.text.split(' ').length >= 5);
      if (!target) continue;
      const words = target.text.split(' ');
      words[2] = `${words[2]}X`;
      const edited = p.sentences.map((x) => (x === target ? words.join(' ') : x.text)).join(' ');
      try {
        const r = applyPageEdit(page.html, s.id, p.sentences, edited);
        const [oldWt, newWt] = await Promise.all([wiki.getWikitext(page.revId), wiki.htmlToWikitext(page.title, page.revId, r.html)]);
        validateWikitext(oldWt, newWt, edited.length);
        const oldLines = oldWt.split('\n');
        const newLines = newWt.split('\n');
        const changed = newLines.filter((l, i) => l !== oldLines[i]);
        console.log(`✓ ${title} §${s.id}: ${changed.length} wikitext line(s) changed, refs ${countRefs(oldWt)} -> ${countRefs(newWt)}, size ${oldWt.length} -> ${newWt.length}`);
        for (const l of changed.slice(0, 2)) console.log(`    + ${l.slice(0, 150)}`);
      } catch (e) {
        console.log(`✗ ${title} §${s.id}: ${(e as Error).message}`);
        failures++;
      }
      done = true;
      break;
    }
    if (done) break;
  }
}
process.exitCode = failures ? 1 : 0;
