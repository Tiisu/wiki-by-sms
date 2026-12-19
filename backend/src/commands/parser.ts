import { allTranslations } from '../i18n/index.js';

export type Command =
  | { kind: 'JOIN' | 'HELP' | 'STOP' | 'MORE' | 'BACK' | 'MENU' | 'CHARS' | 'STATUS' }
  | { kind: 'DONE' | 'SHOW' | 'PUBLISH' | 'CANCEL' | 'YES' | 'NO' | 'LATER' }
  | { kind: 'READ'; query: string }
  | { kind: 'NUMBER'; n: number }
  | { kind: 'LANG'; arg?: string }
  | { kind: 'EDIT'; target?: { section: number; page: number }; text: string }
  | { kind: 'ADD'; section?: number; text: string }
  | { kind: 'NEW'; title: string }
  | { kind: 'SECTION'; heading: string }
  | { kind: 'REF'; source: string }
  | { kind: 'UNKNOWN'; text: string };

const SIMPLE: Record<string, Command['kind']> = {
  JOIN: 'JOIN', START: 'JOIN',
  HELP: 'HELP', '?': 'HELP',
  STOP: 'STOP', UNSUBSCRIBE: 'STOP',
  MORE: 'MORE', NEXT: 'MORE',
  BACK: 'BACK', PREV: 'BACK',
  MENU: 'MENU',
  CHARS: 'CHARS',
  STATUS: 'STATUS',
  DONE: 'DONE', SHOW: 'SHOW', PUBLISH: 'PUBLISH', CANCEL: 'CANCEL',
  YES: 'YES', Y: 'YES', NO: 'NO',
  LATER: 'LATER',
};

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Remove a copied page header ("[Gaana §2 p1/3]") and footer line from text the user sends back. */
export function cleanReplyText(text: string): string {
  const footers = [...allTranslations('pageMore'), ...allTranslations('pageEnd')].map((f) => f.trim());
  const lines = text
    .replace(/^\s*\[[^\]\n]*§\d+(?: p\d+\/\d+)?\]\s*/u, '')
    .split('\n')
    .filter((l) => !footers.includes(l.trim()));
  return lines.join('\n').trim();
}

/** The message text without a shared short-code keyword (e.g. "WIKI "). */
export function stripKeyword(raw: string, keyword?: string): string {
  const text = raw.normalize('NFC').trim();
  return keyword ? text.replace(new RegExp(`^${escapeRe(keyword)}(?:\\s+|$)`, 'i'), '') : text;
}

export function parseCommand(raw: string, keyword?: string): Command {
  const text = stripKeyword(raw, keyword);
  if (!text) return { kind: 'HELP' };
  if (/^\d{1,3}$/.test(text)) return { kind: 'NUMBER', n: Number(text) };

  const m = /^(\S+)\s*([\s\S]*)$/.exec(text)!;
  const word = m[1]!.toUpperCase();
  const rest = m[2]!.trim();

  if (SIMPLE[word] && !rest) return { kind: SIMPLE[word] } as Command;

  switch (word) {
    case 'READ':
      return { kind: 'READ', query: rest };
    case 'LANG':
      return { kind: 'LANG', arg: rest || undefined };
    case 'E':
    case 'EDIT': {
      const t = /^(\d+)\.(\d+)\s+([\s\S]+)$/.exec(rest);
      if (t) return { kind: 'EDIT', target: { section: Number(t[1]), page: Number(t[2]) }, text: cleanReplyText(t[3]!) };
      return { kind: 'EDIT', text: cleanReplyText(rest) };
    }
    case 'ADD': {
      const t = /^(\d+)\s+([\s\S]+)$/.exec(rest);
      if (t) return { kind: 'ADD', section: Number(t[1]), text: t[2]!.trim() };
      return { kind: 'ADD', text: rest };
    }
    case 'NEW':
      return { kind: 'NEW', title: rest };
    case 'SECTION':
      return { kind: 'SECTION', heading: rest };
    case 'REF':
      return { kind: 'REF', source: rest };
    default:
      return { kind: 'UNKNOWN', text };
  }
}
