import { en, type MessageKey } from './en.js';
import { tw } from './tw.js';
import { dag } from './dag.js';

const catalogs: Record<string, Partial<Record<MessageKey, string>>> = { en, tw, dag };

/** Translate a message, falling back to English for anything not yet translated. */
export function t(lang: string, key: MessageKey, vars: Record<string, string | number> = {}): string {
  const s = catalogs[lang]?.[key] ?? en[key];
  return s.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m));
}

/** All translations of a message (used to recognise footers users copy back). */
export function allTranslations(key: MessageKey): string[] {
  return [...new Set(Object.values(catalogs).map((c) => c[key]).filter((s): s is string => Boolean(s)))];
}

export const WIKI_NAMES: Record<string, string> = {
  tw: 'Twi',
  dag: 'Dagbani',
  ee: 'Ewe',
  gur: 'Frafra',
  fat: 'Fante',
  en: 'English',
};

export const wikiName = (code: string) => WIKI_NAMES[code] ?? code;

/** Letters attached to messages so users can copy-paste them (docs/DESIGN.md 5). */
export const SPECIAL_CHARS: Record<string, string> = {
  tw: 'ɛ Ɛ ɔ Ɔ',
  fat: 'ɛ Ɛ ɔ Ɔ',
  dag: 'ɛ Ɛ ɔ Ɔ ŋ Ŋ ɣ Ɣ ʒ Ʒ',
  ee: 'ɛ Ɛ ɔ Ɔ ŋ Ŋ ɖ Ɖ ƒ Ƒ ɣ Ɣ ʋ Ʋ',
  gur: 'ɛ Ɛ ɔ Ɔ ŋ Ŋ ɩ Ɩ ʋ Ʋ',
};
