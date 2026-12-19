import { isGenerated } from './dom.js';

// Links and references typed by SMS users (docs/DESIGN.md 5.6).
//   [[Kumase]]            link, text "Kumase"
//   [[Kumase|the city]]   link to Kumase, text "the city"
// References are added with the REF command; in text they are held as \uE002<n>\uE003 tokens.

export const LINK_RE = /\[\[([^[\]|\n]{1,100})(?:\|([^[\]\n]{1,100}))?\]\]/g;
export const REF_TOKEN = /\uE002(\d+)\uE003/g;
export const refToken = (n: number) => `\uE002${n}\uE003`;

/** Titles users may link to: no namespaces or interwiki prefixes (":"), no characters MediaWiki forbids. */
export function linkTarget(raw: string): string | null {
  const t = raw.normalize('NFC').replace(/[_\s]+/g, ' ').trim();
  if (!t || t.includes(':') || /[#<>[\]{}|~]/.test(t) || t.length > 100) return null;
  return t.charAt(0).toUpperCase() + t.slice(1);
}

/** A source as typed after REF: "www.x" gets https://. */
export function cleanSource(raw: string): string {
  const s = raw.normalize('NFC').replace(/\s+/g, ' ').trim();
  return /^www\./i.test(s) ? `https://${s}` : s;
}

export const hrefFor = (title: string) => `./${title.replace(/ /g, '_')}`;

/** For previews: links kept as typed ([[…]]), ref tokens as [n]. */
export const previewText = (s: string) => s.replace(REF_TOKEN, (_m, n: string) => `[${Number(n) + 1}]`);

/** Plain text a user would read: links shown as their text, ref tokens as [n]. */
export function displayText(s: string): string {
  return s
    .replace(LINK_RE, (_m, target: string, label?: string) => label ?? target)
    .replace(REF_TOKEN, (_m, n: string) => `[${Number(n) + 1}]`);
}

const escapeHtml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** data-mw for a new <ref>: the source as plain text (Parsoid escapes any markup in it). */
export function refDataMw(source: string): string {
  // a bare URL as an external link, so Parsoid writes it as a URL rather than escaping it
  const html = /^https?:\/\/[^\s<>"[\]{}|]+$/i.test(source)
    ? `<a rel="mw:ExtLink" class="external free" href="${escapeHtml(source)}">${escapeHtml(source)}</a>`
    : escapeHtml(source);
  return JSON.stringify({ name: 'ref', attrs: {}, body: { html } });
}

/** HTML string for text with [[links]] and ref tokens (new articles). */
export function richTextToHtml(text: string, sources: string[]): string {
  let out = '';
  let last = 0;
  const re = new RegExp(`${LINK_RE.source}|${REF_TOKEN.source}`, 'g');
  for (const m of text.matchAll(re)) {
    out += escapeHtml(text.slice(last, m.index));
    last = m.index + m[0].length;
    if (m[3] !== undefined) {
      const src = sources[Number(m[3])];
      out += src ? `<sup typeof="mw:Extension/ref" class="mw-ref reference" data-mw="${escapeHtml(refDataMw(src))}"></sup>` : m[0];
      continue;
    }
    const label = m[2] ?? m[1]!;
    const target = linkTarget(m[1]!);
    out += target ? `<a rel="mw:WikiLink" href="${escapeHtml(hrefFor(target))}">${escapeHtml(label)}</a>` : escapeHtml(label);
  }
  return out + escapeHtml(text.slice(last));
}

export interface Enrichment {
  linksAdded: number;
  refsAdded: number;
  /** Link targets, to warn about missing articles. */
  targets: string[];
}

/**
 * In the DOM under `root`, turn typed [[links]] and ref tokens in text nodes into real link and
 * <ref> elements. Text inside an existing link or inside nowiki/template output only loses its brackets.
 */
export function enrichDom(root: Element, sources: string[]): Enrichment {
  const doc = root.ownerDocument;
  const res: Enrichment = { linksAdded: 0, refsAdded: 0, targets: [] };
  const texts: Text[] = [];
  const walk = (n: Node) => {
    for (const c of [...n.childNodes]) {
      if (c.nodeType === 3) texts.push(c as Text);
      else if (c.nodeType === 1) walk(c);
    }
  };
  walk(root);

  for (const node of texts) {
    const s = node.data;
    if (!s.includes('[[') && !s.includes('\uE002')) continue;
    let plainOnly = false;
    for (let el = node.parentElement; el && el !== root.parentElement; el = el.parentElement) {
      if (el.tagName === 'A' || isGenerated(el) || /mw:Nowiki/.test(el.getAttribute('typeof') ?? '')) plainOnly = true;
    }
    const re = new RegExp(`${LINK_RE.source}|${REF_TOKEN.source}`, 'g');
    const frag = doc.createDocumentFragment();
    let last = 0;
    for (const m of s.matchAll(re)) {
      frag.appendChild(doc.createTextNode(s.slice(last, m.index)));
      last = m.index + m[0].length;
      if (m[3] !== undefined) {
        const src = sources[Number(m[3])];
        if (!src) continue;
        const sup = doc.createElement('sup');
        sup.setAttribute('typeof', 'mw:Extension/ref');
        sup.setAttribute('class', 'mw-ref reference');
        sup.setAttribute('data-mw', refDataMw(src));
        if (plainOnly) node.parentElement!.closest('a, [typeof]')!.after(sup);
        else frag.appendChild(sup);
        res.refsAdded++;
        continue;
      }
      const label = m[2] ?? m[1]!;
      const target = linkTarget(m[1]!);
      if (!target || plainOnly) {
        frag.appendChild(doc.createTextNode(label));
        continue;
      }
      const a = doc.createElement('a');
      a.setAttribute('rel', 'mw:WikiLink');
      a.setAttribute('href', hrefFor(target));
      a.textContent = label;
      frag.appendChild(a);
      res.linksAdded++;
      res.targets.push(target);
    }
    frag.appendChild(doc.createTextNode(s.slice(last)));
    node.replaceWith(frag);
  }
  return res;
}

/** Link targets in typed text. */
export function linkTargets(text: string): string[] {
  return [...text.matchAll(LINK_RE)].map((m) => linkTarget(m[1]!)).filter((t): t is string => Boolean(t));
}
