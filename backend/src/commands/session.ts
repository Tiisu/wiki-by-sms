import type { SentenceRef } from '../content/paginate.js';

/** Session states (docs/DESIGN.md 8.6). Editing/drafting states are added in Phases 2-3. */
export type SessionState = 'IDLE' | 'CHOOSING_LANG' | 'CHOOSING_ARTICLE' | 'CHOOSING_SECTION' | 'READING' | 'CONFIRMING_EDIT' | 'DRAFTING' | 'CONFIRMING_DRAFT';

export interface OpenArticle {
  wiki: string;
  title: string;
  revId: number;
  /** Readable sections in menu order: menu number n = sections[n-1]. */
  sections: { id: number; heading: string }[];
}

export interface SessionContext {
  langs?: string[];
  results?: string[];
  article?: OpenArticle;
  /** 1-based menu number of the open section. */
  sectionNo?: number;
  pages?: { text: string; sentences: SentenceRef[] }[];
  /** 0-based index of the page last sent. */
  page?: number;
  /** pending_actions row waiting for YES/NO. */
  pendingId?: number;
  /** What the user sent for the pending edit, so REF can rebuild it with a source. */
  editInput?: { kind: 'edit' | 'add'; text: string; sectionNo: number; pageIndex?: number; refs: string[] };
  /** User sent CANCEL once while drafting; a second CANCEL deletes the draft. */
  cancelDraftAsked?: boolean;
}
