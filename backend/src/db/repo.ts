import type { Db } from './index.js';
import type { SessionContext, SessionState } from '../commands/session.js';

export interface User {
  id: number;
  phone_hash: string;
  wiki: string;
  ui_lang: string;
  wm_username: string | null;
  stopped_at: number | null;
  created_at: number;
}

const USER_COLS = 'id, phone_hash, wiki, ui_lang, wm_username, stopped_at, created_at';

export function findUserByHash(db: Db, phoneHash: string): User | undefined {
  return db.prepare(`SELECT ${USER_COLS} FROM users WHERE phone_hash = ?`).get(phoneHash) as User | undefined;
}

export function createUser(
  db: Db,
  u: { phoneHash: string; phoneEnc: Buffer; wiki: string; uiLang: string },
): User {
  db.prepare('INSERT INTO users (phone_enc, phone_hash, wiki, ui_lang, created_at) VALUES (?, ?, ?, ?, ?)').run(
    u.phoneEnc,
    u.phoneHash,
    u.wiki,
    u.uiLang,
    Date.now(),
  );
  return findUserByHash(db, u.phoneHash)!;
}

type UserUpdate = Partial<Pick<User, 'wiki' | 'ui_lang' | 'stopped_at' | 'wm_username'>>;

export function updateUser(db: Db, id: number, fields: UserUpdate): void {
  const keys = Object.keys(fields) as (keyof UserUpdate)[];
  if (!keys.length) return;
  const set = keys.map((k) => `${k} = ?`).join(', ');
  db.prepare(`UPDATE users SET ${set} WHERE id = ?`).run(...keys.map((k) => fields[k] ?? null), id);
}

export interface StoredSession {
  state: SessionState;
  ctx: SessionContext;
  updatedAt: number;
}

export function getSession(db: Db, userId: number): StoredSession | undefined {
  const row = db.prepare('SELECT state, context_json, updated_at FROM sessions WHERE user_id = ?').get(userId) as
    | { state: SessionState; context_json: string; updated_at: number }
    | undefined;
  return row && { state: row.state, ctx: JSON.parse(row.context_json) as SessionContext, updatedAt: row.updated_at };
}

export function saveSession(db: Db, userId: number, state: SessionState, ctx: SessionContext): void {
  db.prepare(
    `INSERT INTO sessions (user_id, state, context_json, updated_at) VALUES (?, ?, ?, ?)
     ON CONFLICT(user_id) DO UPDATE SET state = excluded.state, context_json = excluded.context_json, updated_at = excluded.updated_at`,
  ).run(userId, state, JSON.stringify(ctx), Date.now());
}

export function logSms(
  db: Db,
  e: {
    direction: 'in' | 'out';
    userId: number | null;
    segments: number;
    encoding: string;
    gateway: string;
    gatewayId?: string | null;
    status: string;
  },
): void {
  db.prepare(
    'INSERT INTO sms_log (direction, user_id, segments, encoding, gateway, gateway_id, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
  ).run(e.direction, e.userId, e.segments, e.encoding, e.gateway, e.gatewayId ?? null, e.status, Date.now());
}

export function logSentPage(
  db: Db,
  p: {
    userId: number;
    wiki: string;
    title: string;
    revId: number;
    sectionId: number;
    pageNo: number;
    pageCount: number;
    sentences: unknown;
  },
): number {
  const r = db
    .prepare(
      `INSERT INTO sent_pages (user_id, wiki, title, rev_id, section_id, page_no, page_count, sentences_json, sent_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(p.userId, p.wiki, p.title, p.revId, p.sectionId, p.pageNo, p.pageCount, JSON.stringify(p.sentences), Date.now());
  return Number(r.lastInsertRowid);
}

export interface PendingEdit {
  wiki: string;
  title: string;
  baseRevId: number;
  sectionNo: number;
  sectionId: number;
  /** Full new wikitext to save. */
  text: string;
  summary: string;
}

export function createPending(db: Db, userId: number, kind: 'edit' | 'add', payload: PendingEdit, preview: string, ttlMs: number): number {
  db.prepare('DELETE FROM pending_actions WHERE user_id = ?').run(userId); // one pending action per user
  const now = Date.now();
  const r = db
    .prepare('INSERT INTO pending_actions (user_id, kind, payload_json, diff_preview, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?)')
    .run(userId, kind, JSON.stringify(payload), preview, now, now + ttlMs);
  return Number(r.lastInsertRowid);
}

export function getPending(db: Db, id: number, userId: number): { kind: 'edit' | 'add'; payload: PendingEdit } | undefined {
  const row = db
    .prepare('SELECT kind, payload_json FROM pending_actions WHERE id = ? AND user_id = ? AND expires_at > ?')
    .get(id, userId, Date.now()) as { kind: 'edit' | 'add'; payload_json: string } | undefined;
  return row && { kind: row.kind, payload: JSON.parse(row.payload_json) as PendingEdit };
}

export function deletePending(db: Db, userId: number): void {
  db.prepare('DELETE FROM pending_actions WHERE user_id = ?').run(userId);
}

export function logEdit(
  db: Db,
  e: { userId: number; wiki: string; title: string; kind: string; baseRev: number; newRev: number | null; result: string },
): void {
  db.prepare('INSERT INTO edits_log (user_id, wiki, title, kind, base_rev, new_rev, result, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').run(
    e.userId,
    e.wiki,
    e.title,
    e.kind,
    e.baseRev,
    e.newRev,
    e.result,
    Date.now(),
  );
}

// Drafts: one active draft per user (docs/DESIGN.md 8.5).
export function saveDraft(db: Db, userId: number, d: import('../drafts/draft.js').Draft, ttlMs: number): void {
  const now = Date.now();
  const existing = db.prepare('SELECT id FROM drafts WHERE user_id = ?').get(userId) as { id: number } | undefined;
  if (existing) {
    db.prepare('UPDATE drafts SET wiki = ?, title = ?, parts_json = ?, refs_json = ?, updated_at = ?, expires_at = ? WHERE id = ?').run(
      d.wiki, d.title, JSON.stringify(d.sections), JSON.stringify(d.refs), now, now + ttlMs, existing.id,
    );
  } else {
    db.prepare('INSERT INTO drafts (user_id, wiki, title, parts_json, refs_json, created_at, updated_at, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').run(
      userId, d.wiki, d.title, JSON.stringify(d.sections), JSON.stringify(d.refs), now, now, now + ttlMs,
    );
  }
}

export function getDraft(db: Db, userId: number): import('../drafts/draft.js').Draft | undefined {
  const row = db
    .prepare('SELECT wiki, title, parts_json, refs_json FROM drafts WHERE user_id = ? AND expires_at > ?')
    .get(userId, Date.now()) as { wiki: string; title: string; parts_json: string; refs_json: string } | undefined;
  return row && { wiki: row.wiki, title: row.title, sections: JSON.parse(row.parts_json), refs: JSON.parse(row.refs_json) };
}

export function deleteDraft(db: Db, userId: number): void {
  db.prepare('DELETE FROM drafts WHERE user_id = ?').run(userId);
}
