import type { Config } from '../config.js';
import { extractSections } from '../content/clean.js';
import { paginate, type Page } from '../content/paginate.js';
import { EditError } from '../reconcile/applyToHtml.js';
import { applyAddParagraph, applyPageEdit, type EditResult } from '../reconcile/edit.js';
import { validateWikitext } from '../reconcile/validate.js';
import type { Db } from '../db/index.js';
import * as repo from '../db/repo.js';
import { SPECIAL_CHARS, t, wikiName } from '../i18n/index.js';
import type { MessageKey } from '../i18n/en.js';
import { encrypt, hmacPhone, normalizePhone } from '../security/crypto.js';
import { analyse } from '../sms/segments.js';
import { KeyedLock } from '../util/keyedLock.js';
import type { WikiClient } from '../wiki/client.js';
import { cleanReplyText, parseCommand, stripKeyword, type Command } from './parser.js';
import * as drafts from '../drafts/draft.js';
import { draftToHtml, finishWikitext, REFERENCES_HEADING } from '../drafts/assemble.js';
import { cleanSource, displayText, linkTargets, refToken } from '../content/links.js';
import { diffHunks } from '../reconcile/lcs.js';
import { splitSentences } from '../content/sentences.js';
import type { SessionContext as Ctx } from './session.js';
import type { SessionContext, SessionState } from './session.js';

export interface EngineDeps {
  db: Db;
  config: Config;
  /** One client per wiki code in config.wikis. */
  wikis: Record<string, WikiClient>;
  gatewayName?: string;
}

export interface EngineResult {
  userId: number | null;
  replies: string[];
}

const MENU_MAX_ITEMS = 15;
const PENDING_TTL_MS = 30 * 60_000;
const MENU_HEADING_CHARS = 28;
const HEADER_TITLE_CHARS = 20;
const SHOW_MAX_CHARS = 450;
const DRAFT_MAX_WORDS = 3000;
/** While writing a draft, only these commands act; anything else is article text. */
const DRAFT_COMMANDS = new Set(['JOIN', 'SECTION', 'REF', 'SHOW', 'DONE', 'PUBLISH', 'LATER', 'CANCEL', 'YES', 'NO', 'HELP', 'STOP', 'CHARS']);

const lock = new KeyedLock();

const shorten = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

/** Handle one incoming SMS and return the replies to send (each reply = one SMS, possibly multi-part). */
export function handleMessage(deps: EngineDeps, from: string, text: string): Promise<EngineResult> {
  const phone = normalizePhone(from);
  const hash = hmacPhone(deps.config.phoneHmacKey, phone);
  return lock.run(hash, () => processMessage(deps, phone, hash, text));
}

async function processMessage(deps: EngineDeps, phone: string, hash: string, text: string): Promise<EngineResult> {
  const { db, config } = deps;
  const cmd = parseCommand(text, config.smsKeyword);
  let user = repo.findUserByHash(db, hash);

  const a = analyse(text);
  const logIn = (userId: number | null) =>
    repo.logSms(db, { direction: 'in', userId, segments: a.segments, encoding: a.encoding, gateway: deps.gatewayName ?? 'unknown', status: 'received' });

  if (!user) {
    logIn(null);
    if (cmd.kind !== 'JOIN') return { userId: null, replies: [t('en', 'notJoined')] };
    user = repo.createUser(db, { phoneHash: hash, phoneEnc: encrypt(config.dataKey, phone), wiki: config.defaultWiki, uiLang: 'en' });
    repo.saveSession(db, user.id, 'IDLE', {});
    return { userId: user.id, replies: welcome(user.ui_lang, user.wiki) };
  }
  logIn(user.id);

  if (user.stopped_at) {
    if (cmd.kind !== 'JOIN') return { userId: user.id, replies: [] }; // respect STOP: stay silent
    repo.updateUser(db, user.id, { stopped_at: null });
    repo.saveSession(db, user.id, 'IDLE', {});
    return { userId: user.id, replies: welcome(user.ui_lang, user.wiki) };
  }

  const stored = repo.getSession(db, user.id);
  const expired = !stored || Date.now() - stored.updatedAt > config.sessionTtlMs;
  const turn: Turn = {
    deps,
    userId: user.id,
    lang: user.ui_lang,
    wiki: user.wiki,
    state: expired ? 'IDLE' : stored.state,
    ctx: expired ? {} : stored.ctx,
  };

  const replies = await dispatch(turn, cmd, stripKeyword(text, config.smsKeyword));
  repo.saveSession(db, user.id, turn.state, turn.ctx);
  return { userId: user.id, replies };
}

interface Turn {
  deps: EngineDeps;
  userId: number;
  lang: string;
  wiki: string;
  state: SessionState;
  ctx: SessionContext;
}

const msg = (turn: Turn, key: MessageKey, vars?: Record<string, string | number>) => t(turn.lang, key, vars);

function welcome(lang: string, wiki: string): string[] {
  const out = [t(lang, 'welcome', { wiki: wikiName(wiki) })];
  if (SPECIAL_CHARS[wiki]) out.push(t(lang, 'chars', { chars: SPECIAL_CHARS[wiki] }));
  return out;
}

async function dispatch(turn: Turn, cmd: Command, rawText: string): Promise<string[]> {
  if (turn.state === 'DRAFTING' || turn.state === 'CONFIRMING_DRAFT') return draftTurn(turn, cmd, rawText);
  // An edit waiting for YES/NO is dropped as soon as the user does something else.
  if (turn.state === 'CONFIRMING_EDIT' && !['YES', 'NO', 'CANCEL', 'REF'].includes(cmd.kind)) {
    dropPending(turn);
  }
  switch (cmd.kind) {
    case 'JOIN':
      turn.state = 'IDLE';
      turn.ctx = {};
      return welcome(turn.lang, turn.wiki);
    case 'HELP':
      return [msg(turn, 'help')];
    case 'CHARS':
      return [msg(turn, 'chars', { chars: SPECIAL_CHARS[turn.wiki] ?? '-' })];
    case 'STOP':
      repo.updateUser(turn.deps.db, turn.userId, { stopped_at: Date.now() });
      turn.state = 'IDLE';
      turn.ctx = {};
      return [msg(turn, 'stopped')];
    case 'LANG':
      return lang(turn, cmd.arg);
    case 'READ':
      return cmd.query ? read(turn, cmd.query) : [msg(turn, 'readWhat')];
    case 'NUMBER':
      return number(turn, cmd.n);
    case 'MORE':
      return movePage(turn, +1);
    case 'BACK':
      return movePage(turn, -1);
    case 'MENU':
      if (!turn.ctx.article) return [msg(turn, 'nothingOpen')];
      turn.state = 'CHOOSING_SECTION';
      return [sectionMenu(turn)];
    case 'UNKNOWN':
      // Plain text while not reading is treated as a search.
      if (turn.state === 'IDLE' || turn.state === 'CHOOSING_ARTICLE') return read(turn, cmd.text);
      return [msg(turn, 'unknown')];
    case 'EDIT':
      return editPage(turn, cmd.text, cmd.target);
    case 'ADD':
      return addText(turn, cmd.text, cmd.section);
    case 'YES':
      return confirmEdit(turn);
    case 'NO':
    case 'CANCEL':
      if (turn.state !== 'CONFIRMING_EDIT') return [msg(turn, 'editNothingPending')];
      dropPending(turn);
      return [msg(turn, 'editCancelled')];
    case 'NEW':
      return startDraft(turn, cmd.title);
    case 'SHOW':
      // SHOW outside a draft resumes the saved draft, if any.
      return resumeDraft(turn);
    case 'REF':
      return addEditSource(turn, cmd.source);
    case 'SECTION':
    case 'DONE':
    case 'PUBLISH':
    case 'LATER':
      return [msg(turn, 'draftNone')];
    default:
      // STATUS: later.
      return [msg(turn, 'comingSoon', { command: cmd.kind })];
  }
}

function lang(turn: Turn, arg?: string): string[] {
  const codes = Object.keys(turn.deps.config.wikis);
  if (arg && codes.includes(arg.toLowerCase())) return setWiki(turn, arg.toLowerCase());
  turn.state = 'CHOOSING_LANG';
  turn.ctx = { langs: codes };
  return [msg(turn, 'langList', { list: codes.map((c, i) => `${i + 1} ${wikiName(c)}`).join('\n') })];
}

function setWiki(turn: Turn, code: string): string[] {
  repo.updateUser(turn.deps.db, turn.userId, { wiki: code });
  turn.wiki = code;
  turn.state = 'IDLE';
  turn.ctx = {};
  const out = [msg(turn, 'langSet', { wiki: wikiName(code) })];
  if (SPECIAL_CHARS[code]) out.push(msg(turn, 'chars', { chars: SPECIAL_CHARS[code] }));
  return out;
}

function client(turn: Turn): WikiClient {
  const c = turn.deps.wikis[turn.wiki];
  if (!c) throw new Error(`no wiki client for "${turn.wiki}"`);
  return c;
}

async function read(turn: Turn, query: string): Promise<string[]> {
  let found;
  try {
    found = await client(turn).search(query, 5);
  } catch {
    return [msg(turn, 'wikiError')];
  }
  const results = found.titles;
  if (found.exact) return openArticle(turn, found.exact);
  if (!results.length) return [msg(turn, 'noResults', { query: shorten(query, 40) })];
  if (results.length === 1) return openArticle(turn, results[0]!);
  turn.state = 'CHOOSING_ARTICLE';
  turn.ctx = { results };
  return [msg(turn, 'results', { list: results.map((r, i) => `${i + 1} ${r}`).join('\n') })];
}

async function number(turn: Turn, n: number): Promise<string[]> {
  const { state, ctx } = turn;
  if (state === 'CHOOSING_LANG' && ctx.langs) {
    const code = ctx.langs[n - 1];
    return code ? setWiki(turn, code) : [msg(turn, 'badNumber', { max: ctx.langs.length })];
  }
  if (state === 'CHOOSING_ARTICLE' && ctx.results) {
    const title = ctx.results[n - 1];
    return title ? openArticle(turn, title) : [msg(turn, 'badNumber', { max: ctx.results.length })];
  }
  if ((state === 'CHOOSING_SECTION' || state === 'READING') && ctx.article) {
    return openSection(turn, n);
  }
  return [msg(turn, 'nothingOpen')];
}

async function openArticle(turn: Turn, title: string): Promise<string[]> {
  let page;
  try {
    page = await client(turn).getPage(title);
  } catch {
    return [msg(turn, 'wikiError')];
  }
  if (!page) return [msg(turn, 'notFound', { title })];
  const sections = extractSections(page.html);
  if (!sections.length) return [msg(turn, 'emptyArticle', { title: page.title })];

  turn.ctx = {
    article: {
      wiki: turn.wiki,
      title: page.title,
      revId: page.revId,
      sections: sections.map((s) => ({ id: s.id, heading: s.heading })),
    },
  };
  if (sections.length === 1) return openSection(turn, 1);
  turn.state = 'CHOOSING_SECTION';
  return [sectionMenu(turn)];
}

function sectionMenu(turn: Turn): string {
  const a = turn.ctx.article!;
  const items = a.sections.slice(0, MENU_MAX_ITEMS).map((s, i) => {
    const heading = s.id === 0 || !s.heading ? msg(turn, 'intro') : s.heading;
    return `${i + 1} ${shorten(heading, MENU_HEADING_CHARS)}`;
  });
  if (a.sections.length > MENU_MAX_ITEMS) items.push(`(+${a.sections.length - MENU_MAX_ITEMS})`);
  return msg(turn, 'sections', { title: a.title, list: items.join('\n') });
}

function header(title: string, sectionNo: number, page: number, count: number): string {
  const t = shorten(title, HEADER_TITLE_CHARS);
  return count > 1 ? `[${t} §${sectionNo} p${page}/${count}]` : `[${t} §${sectionNo}]`;
}

async function openSection(turn: Turn, n: number): Promise<string[]> {
  const a = turn.ctx.article!;
  const meta = a.sections[n - 1];
  if (!meta) return [msg(turn, 'badNumber', { max: a.sections.length })];

  let page;
  try {
    page = await client(turn).getPage(a.title);
  } catch {
    return [msg(turn, 'wikiError')];
  }
  const pages = page && buildPages(turn, page.html, n);
  if (!page || !pages) return [msg(turn, 'notFound', { title: a.title })];
  a.revId = page.revId;

  turn.state = 'READING';
  turn.ctx.sectionNo = n;
  turn.ctx.pages = pages.map((p) => ({ text: p.text, sentences: p.sentences }));
  turn.ctx.page = 0;
  return [sendPage(turn)];
}

/** SMS pages for menu section n of the open article, from the given HTML. */
function buildPages(turn: Turn, html: string, n: number): Page[] | null {
  const a = turn.ctx.article!;
  const section = extractSections(html).find((s) => s.id === a.sections[n - 1]?.id);
  if (!section) return null;
  const { pageMaxSegments: maxSegments, pageTargetChars: targetChars } = turn.deps.config;
  const longestFooter = [msg(turn, 'pageMore'), msg(turn, 'pageEnd')].sort((x, y) => y.length - x.length)[0];
  return paginate(section.paragraphs, {
    maxSegments,
    targetChars,
    wrap: (body) => `${header(a.title, n, 1, 1)}\n${body}\n${longestFooter}`,
  });
}

function movePage(turn: Turn, delta: number): string[] {
  const { pages, page } = turn.ctx;
  if (turn.state !== 'READING' || !pages || page === undefined) return [msg(turn, 'nothingOpen')];
  const next = page + delta;
  if (next >= pages.length) return [msg(turn, 'noMore')];
  if (next < 0) return [msg(turn, 'noBack')];
  turn.ctx.page = next;
  return [sendPage(turn)];
}

/** Format the current page and record it in sent_pages (needed later to match edits). */
function sendPage(turn: Turn): string {
  const a = turn.ctx.article!;
  const n = turn.ctx.sectionNo!;
  const pages = turn.ctx.pages!;
  const i = turn.ctx.page!;
  const p = pages[i]!;
  repo.logSentPage(turn.deps.db, {
    userId: turn.userId,
    wiki: a.wiki,
    title: a.title,
    revId: a.revId,
    sectionId: a.sections[n - 1]!.id,
    pageNo: i + 1,
    pageCount: pages.length,
    sentences: p.sentences,
  });
  const footer = i < pages.length - 1 ? msg(turn, 'pageMore') : msg(turn, 'pageEnd');
  return `${header(a.title, n, i + 1, pages.length)}\n${p.text}\n${footer}`;
}

// ---------------------------------------------------------------- editing (docs/DESIGN.md 5.3, 5.4, 8.3, 8.4)

function dropPending(turn: Turn): void {
  repo.deletePending(turn.deps.db, turn.userId);
  delete turn.ctx.pendingId;
  delete turn.ctx.editInput;
  turn.state = turn.ctx.pages ? 'READING' : turn.ctx.article ? 'CHOOSING_SECTION' : 'IDLE';
}

function editErrorMessage(turn: Turn, e: unknown): string {
  if (!(e instanceof EditError)) return msg(turn, 'wikiError');
  switch (e.code) {
    case 'noChange':
      return msg(turn, 'editNoChange');
    case 'refDelete':
      return msg(turn, 'editRefDelete');
    case 'locked':
      return msg(turn, 'editLocked');
    case 'notFound':
      return msg(turn, 'editStale');
    default:
      return msg(turn, 'editRejected', { reason: e.message });
  }
}

/** E <text>: replace the page the user last received (or page s.p) with their text. */
async function editPage(turn: Turn, text: string, target?: { section: number; page: number }): Promise<string[]> {
  if (!turn.deps.config.wikiBot) return [msg(turn, 'editDisabled')];
  const { article, pages, sectionNo, page } = turn.ctx;
  if (!article || !pages || sectionNo === undefined || page === undefined) return [msg(turn, 'editNeedsPage')];
  let index = page;
  if (target) {
    if (target.section !== sectionNo) return [msg(turn, 'editWrongSection', { section: target.section })];
    if (!pages[target.page - 1]) return [msg(turn, 'badNumber', { max: pages.length })];
    index = target.page - 1;
  }
  if (!text.trim()) return [msg(turn, 'editEmpty')];
  if (!looksLikePage(pages[index]!.sentences.map((s) => s.text).join(' '), text)) {
    return [msg(turn, 'editMismatch', { page: header(article.title, sectionNo, index + 1, pages.length) })];
  }
  return prepareEdit(turn, { kind: 'edit', text, sectionNo, pageIndex: index, refs: [] });
}

/**
 * Is the user's text an edited copy of the page? At least half of the page's words must still be
 * there, in order. Stops text copied from another page or section from replacing this one.
 */
function looksLikePage(pageText: string, userText: string): boolean {
  const words = (s: string) => displayText(s).toLowerCase().split(/\s+/).filter(Boolean);
  const oldW = words(pageText);
  const deleted = diffHunks(oldW, words(userText)).reduce((n, h) => n + (h.aEnd - h.aStart), 0);
  return oldW.length === 0 || (oldW.length - deleted) / oldW.length >= 0.5;
}

/** ADD [n] <text>: add a new paragraph at the end of a section. */
async function addText(turn: Turn, text: string, sectionNo?: number): Promise<string[]> {
  if (!turn.deps.config.wikiBot) return [msg(turn, 'editDisabled')];
  const { article } = turn.ctx;
  const n = sectionNo ?? turn.ctx.sectionNo;
  if (!article || n === undefined) return [msg(turn, 'editNeedsPage')];
  const meta = article.sections[n - 1];
  if (!meta) return [msg(turn, 'badNumber', { max: article.sections.length })];
  if (!text.trim()) return [msg(turn, 'editEmpty')];
  if (sectionNo !== undefined) turn.ctx.sectionNo = n;
  return prepareEdit(turn, { kind: 'add', text, sectionNo: n, refs: [] });
}

/** REF <source> while an edit waits for YES: attach the source to the changed sentence and re-preview. */
async function addEditSource(turn: Turn, source: string): Promise<string[]> {
  const input = turn.ctx.editInput;
  if (turn.state !== 'CONFIRMING_EDIT' || !input) return [msg(turn, turn.ctx.article ? 'editRefFirst' : 'draftNone')];
  const src = cleanSource(source);
  if (!src) return [msg(turn, 'draftRefWhat')];
  return prepareEdit(turn, { ...input, refs: [...input.refs, src] });
}

/** The user's text with source tokens after the last sentence they changed (or added). */
function textWithSources(turn: Turn, input: NonNullable<Ctx['editInput']>): string {
  if (!input.refs.length) return input.text;
  const tokens = input.refs.map((_, i) => refToken(i)).join('');
  if (input.kind === 'add') return `${input.text.trim()}${tokens}`;
  const oldS = turn.ctx.pages![input.pageIndex!]!.sentences.map((s) => s.text);
  const newS = splitSentences(input.text);
  const last = diffHunks(oldS, newS).filter((h) => h.bEnd > h.bStart).at(-1);
  const at = last ? last.bEnd - 1 : newS.length - 1;
  newS[at] += tokens;
  return newS.join(' ');
}

/** Apply the change to the revision the user read, convert and check it, then ask for YES/NO. */
async function prepareEdit(turn: Turn, input: NonNullable<Ctx['editInput']>): Promise<string[]> {
  const { kind } = input;
  const a = turn.ctx.article!;
  turn.ctx.sectionNo = input.sectionNo;
  const n = input.sectionNo;
  const sectionId = a.sections[n - 1]!.id;
  const text = textWithSources(turn, input);
  const wiki = client(turn);
  let result: EditResult;
  let newWt: string;
  try {
    const rev = await wiki.getRevision(a.revId);
    if (!rev) return [msg(turn, 'editStale')];
    result =
      kind === 'edit'
        ? applyPageEdit(rev.html, sectionId, turn.ctx.pages![input.pageIndex!]!.sentences, text, input.refs)
        : applyAddParagraph(rev.html, sectionId, text, input.refs);
    const [oldWt, converted] = await Promise.all([wiki.getWikitext(a.revId), wiki.htmlToWikitext(a.title, a.revId, result.html)]);
    newWt = converted;
    // a first source on a page with no reference list: add one
    if (result.refsAdded && !/<references|\{\{\s*(reflist|references)/i.test(newWt)) {
      newWt = `${newWt.trimEnd()}\n\n== ${REFERENCES_HEADING[a.wiki] ?? 'References'} ==\n<references />\n`;
    }
    validateWikitext(oldWt, newWt, input.text.length + input.refs.join('').length + 60);
  } catch (e) {
    return [editErrorMessage(turn, e)];
  }
  const missing = await missingTitles(turn, result.linkTargets);

  const heading = a.sections[n - 1]!.heading;
  const summary = `${heading ? `/* ${heading} */ ` : ''}${kind === 'add' ? 'added' : 'edited'} by SMS (Wiki by SMS, user ${turn.userId})`;
  let preview: string;
  if (kind === 'add') {
    const extra = [...sourceLines(input.refs), ...(missing.length ? [msg(turn, 'missingLinks', { list: missing.join(', ') })] : [])];
    preview = msg(turn, 'addPreview', { title: shorten(a.title, HEADER_TITLE_CHARS), text: result.fragments[0]?.new ?? '', extra: extra.map((l) => `\n${l}`).join('') });
  } else {
    const lines = result.fragments.slice(0, 2).flatMap((f) => [`- ${f.old}`, `+ ${f.new}`]);
    if (result.fragments.length > 2) lines.push(`(+${result.fragments.length - 2})`);
    if (result.linksRemoved) lines.push(msg(turn, 'linksRemoved', { count: result.linksRemoved }));
    lines.push(...sourceLines(input.refs));
    if (missing.length) lines.push(msg(turn, 'missingLinks', { list: missing.join(', ') }));
    preview = msg(turn, 'editPreview', { title: `${shorten(a.title, HEADER_TITLE_CHARS)} §${n}`, changes: lines.join('\n') });
  }
  turn.ctx.pendingId = repo.createPending(
    turn.deps.db,
    turn.userId,
    kind,
    { wiki: a.wiki, title: a.title, baseRevId: a.revId, sectionNo: n, sectionId: a.sections[n - 1]!.id, text: newWt, summary },
    preview,
    PENDING_TTL_MS,
  );
  turn.ctx.editInput = input;
  turn.state = 'CONFIRMING_EDIT';
  return [preview];
}

const sourceLines = (refs: string[]) => refs.map((r, i) => `[${i + 1}] ${shorten(r, 40)}`);

/** Link targets with no article (red links), checked for the first few only. */
async function missingTitles(turn: Turn, targets: string[]): Promise<string[]> {
  const out: string[] = [];
  for (const t of [...new Set(targets)].slice(0, 3)) {
    try {
      if (!(await client(turn).pageExists(t))) out.push(t);
    } catch {
      // not worth failing the edit over
    }
  }
  return out;
}

/** YES: save the pending edit (docs/DESIGN.md 10.3), then refresh the open section from the new revision. */
async function confirmEdit(turn: Turn): Promise<string[]> {
  const id = turn.ctx.pendingId;
  const pending = turn.state === 'CONFIRMING_EDIT' && id !== undefined ? repo.getPending(turn.deps.db, id, turn.userId) : undefined;
  if (!pending) {
    if (turn.state === 'CONFIRMING_EDIT') dropPending(turn);
    return [msg(turn, 'editNothingPending')];
  }
  const p = pending.payload;
  const wiki = client(turn);
  let saved;
  try {
    saved = await wiki.edit({ title: p.title, text: p.text, baseRevId: p.baseRevId, summary: p.summary });
  } catch {
    return [msg(turn, 'wikiError')]; // keep the pending edit so YES can be retried
  }
  const log = (result: string, newRev: number | null) =>
    repo.logEdit(turn.deps.db, { userId: turn.userId, wiki: p.wiki, title: p.title, kind: pending.kind, baseRev: p.baseRevId, newRev, result });
  dropPending(turn);

  switch (saved.result) {
    case 'saved': {
      log('published', saved.newRevId);
      await refreshSection(turn, saved.newRevId);
      return [msg(turn, 'editSaved', { wiki: wikiName(p.wiki) })];
    }
    case 'nochange':
      log('nochange', null);
      return [msg(turn, 'editNoChange')];
    case 'conflict':
      log('conflict', null);
      return [msg(turn, 'editConflict')];
    case 'exists':
    case 'error':
      log('error', null);
      if (saved.result === 'error') console.warn(`edit failed: ${saved.code} ${saved.info}`);
      if (saved.result === 'exists') return [msg(turn, 'editRejected', { reason: 'exists' })];
      return [msg(turn, 'editRejected', { reason: saved.code })];
  }
}

/** After a save, rebuild the open section's pages from the new revision, so further edits use it. */
async function refreshSection(turn: Turn, newRevId: number): Promise<void> {
  const a = turn.ctx.article;
  const n = turn.ctx.sectionNo;
  if (!a || n === undefined) return;
  try {
    const rev = await client(turn).getRevision(newRevId);
    const pages = rev && buildPages(turn, rev.html, n);
    if (!rev || !pages?.length) return;
    a.revId = rev.revId;
    turn.ctx.pages = pages.map((pg) => ({ text: pg.text, sentences: pg.sentences }));
    turn.ctx.page = Math.min(turn.ctx.page ?? 0, pages.length - 1);
    turn.state = 'READING';
  } catch {
    // reading can continue from the old pages; the next edit will report the article changed
  }
}

// ---------------------------------------------------------------- new articles (docs/DESIGN.md 5.5, 8.5)

const INVALID_TITLE = /[#<>[\]{}|]|^\s*$|~{3}/;

function normalizeTitle(raw: string): string {
  const t = raw.normalize('NFC').replace(/[_\s]+/g, ' ').trim();
  return t.charAt(0).toUpperCase() + t.slice(1); // MediaWiki capitalises the first letter
}

const fullTitle = (turn: Turn, title: string) => `${turn.deps.config.newArticlePrefix}${title}`;

function draftOf(turn: Turn): drafts.Draft | undefined {
  return repo.getDraft(turn.deps.db, turn.userId);
}

function storeDraft(turn: Turn, d: drafts.Draft): void {
  repo.saveDraft(turn.deps.db, turn.userId, d, turn.deps.config.draftTtlMs);
}

/** NEW <title>: check the title is free, show similar titles, start a draft. */
async function startDraft(turn: Turn, rawTitle: string): Promise<string[]> {
  if (!turn.deps.config.wikiBot) return [msg(turn, 'editDisabled')];
  const title = normalizeTitle(rawTitle);
  if (!title) return [msg(turn, 'newWhat')];
  if (INVALID_TITLE.test(title) || title.length > 100) return [msg(turn, 'newWhat')];

  const existing = draftOf(turn);
  if (existing && existing.title !== title) return [msg(turn, 'newOtherDraft', { title: existing.title })];
  if (existing) return resumeDraft(turn);

  const wiki = client(turn);
  let similar: string[];
  try {
    const target = fullTitle(turn, title);
    const taken = (await wiki.pageExists(title)) || (target !== title && (await wiki.pageExists(target)));
    if (taken) return [msg(turn, 'newExists', { title })];
    similar = (await wiki.search(title)).titles.filter((x) => x !== title).slice(0, 3);
  } catch {
    return [msg(turn, 'wikiError')];
  }

  storeDraft(turn, drafts.newDraft(turn.wiki, title));
  turn.state = 'DRAFTING';
  turn.ctx = {};
  const out = [msg(turn, 'newStarted', { title })];
  // drop "(…)" qualifiers so the list fits in one SMS
  const names = [...new Set(similar.map((x) => shorten(x.replace(/\s*\(.*\)\s*$/, ''), 22)))];
  if (names.length) out.push(msg(turn, 'newSimilar', { list: names.join(', ') }));
  const chars = SPECIAL_CHARS[turn.wiki];
  if (chars) out.push(msg(turn, 'chars', { chars }));
  return out;
}

function resumeDraft(turn: Turn): string[] {
  const d = draftOf(turn);
  if (!d) return [msg(turn, 'draftNone')];
  turn.state = 'DRAFTING';
  turn.ctx = {};
  if (drafts.isEmpty(d)) return [msg(turn, 'newResumed', { title: d.title, words: 0 })];
  return [showDraft(turn, d)];
}

function showDraft(turn: Turn, d: drafts.Draft): string {
  const st = drafts.stats(d);
  return msg(turn, 'draftShow', { title: shorten(d.title, HEADER_TITLE_CHARS), words: st.words, sources: st.sources, text: drafts.previewText(d, SHOW_MAX_CHARS) });
}

/** One message while a draft is open: a draft command, or text to add. */
async function draftTurn(turn: Turn, cmd: Command, rawText: string): Promise<string[]> {
  const d = draftOf(turn);
  if (!d) {
    // expired or deleted elsewhere
    turn.state = 'IDLE';
    turn.ctx = {};
    return [msg(turn, 'draftNone')];
  }
  const kind = DRAFT_COMMANDS.has(cmd.kind) ? cmd.kind : 'TEXT';
  if (kind !== 'CANCEL') delete turn.ctx.cancelDraftAsked;

  switch (kind) {
    case 'JOIN':
      // start over; the draft is kept (SHOW resumes it)
      turn.state = 'IDLE';
      turn.ctx = {};
      return welcome(turn.lang, turn.wiki);
    case 'HELP':
      return [msg(turn, 'draftHelp', { title: d.title })];
    case 'CHARS':
      return [msg(turn, 'chars', { chars: SPECIAL_CHARS[d.wiki] ?? '-' })];
    case 'STOP':
      return dispatchStop(turn);
    case 'SECTION': {
      const heading = cmd.kind === 'SECTION' ? cmd.heading : '';
      if (!heading.trim() || INVALID_TITLE.test(heading)) return [msg(turn, 'draftSectionWhat')];
      drafts.addSection(d, heading);
      storeDraft(turn, d);
      turn.state = 'DRAFTING';
      return [msg(turn, 'draftSection', { heading: d.sections.at(-1)!.heading })];
    }
    case 'REF': {
      const r = drafts.addRef(d, cmd.kind === 'REF' ? cmd.source : '');
      if (r === 'empty') return [msg(turn, 'draftRefWhat')];
      if (r === 'noText') return [msg(turn, 'draftRefNoText')];
      storeDraft(turn, d);
      turn.state = 'DRAFTING';
      return [msg(turn, 'draftRefAdded', { n: d.refs.length })];
    }
    case 'SHOW':
      turn.state = 'DRAFTING';
      return [showDraft(turn, d)];
    case 'DONE':
      return finishDraft(turn, d);
    case 'YES':
    case 'PUBLISH':
      if (turn.state !== 'CONFIRMING_DRAFT') return finishDraft(turn, d);
      return publishDraft(turn, d);
    case 'NO':
      turn.state = 'DRAFTING';
      return [msg(turn, 'newResumed', { title: d.title, words: drafts.stats(d).words })];
    case 'LATER':
      turn.state = 'IDLE';
      turn.ctx = {};
      return [msg(turn, 'draftLater', { title: d.title })];
    case 'CANCEL':
      if (!turn.ctx.cancelDraftAsked) {
        turn.ctx.cancelDraftAsked = true;
        turn.state = 'DRAFTING';
        return [msg(turn, 'draftCancelAsk', { title: d.title })];
      }
      repo.deleteDraft(turn.deps.db, turn.userId);
      turn.state = 'IDLE';
      turn.ctx = {};
      return [msg(turn, 'draftDeleted')];
    default: {
      const text = cleanReplyText(rawText);
      if (!text) return [msg(turn, 'draftHelp', { title: d.title })];
      drafts.addText(d, text);
      const words = drafts.stats(d).words;
      if (words > DRAFT_MAX_WORDS) return [msg(turn, 'editRejected', { reason: `draft is longer than ${DRAFT_MAX_WORDS} words` })];
      storeDraft(turn, d);
      turn.state = 'DRAFTING';
      return [msg(turn, 'draftAdded', { words })];
    }
  }
}

function dispatchStop(turn: Turn): string[] {
  repo.updateUser(turn.deps.db, turn.userId, { stopped_at: Date.now() });
  turn.state = 'IDLE';
  turn.ctx = {};
  return [msg(turn, 'stopped')]; // the draft is kept until it expires
}

/** DONE: check length, warn about sources, ask for PUBLISH. */
async function finishDraft(turn: Turn, d: drafts.Draft): Promise<string[]> {
  if (drafts.isEmpty(d)) return [msg(turn, 'draftEmpty')];
  const st = drafts.stats(d);
  const min = turn.deps.config.newArticleMinWords;
  if (st.words < min) return [msg(turn, 'draftTooShort', { words: st.words, min })];
  let warning = '';
  if (!st.sources) warning = msg(turn, 'draftNoSources');
  else if (st.unsourcedSentences) warning = msg(turn, 'draftUnsourced', { count: st.unsourcedSentences });
  const missing = await missingTitles(turn, d.sections.flatMap((s) => s.paras.flatMap(linkTargets)));
  if (missing.length) warning += ` ${msg(turn, 'missingLinks', { list: missing.join(', ') })}.`;
  turn.state = 'CONFIRMING_DRAFT';
  return [msg(turn, 'draftConfirm', { title: shorten(d.title, HEADER_TITLE_CHARS), words: st.words, sources: st.sources, warning })];
}

/** PUBLISH: build wikitext through Parsoid (user text cannot inject markup) and create the page. */
async function publishDraft(turn: Turn, d: drafts.Draft): Promise<string[]> {
  const wiki = turn.deps.wikis[d.wiki];
  if (!wiki) return [msg(turn, 'wikiError')];
  const title = fullTitle(turn, d.title);
  let saved;
  try {
    const text = finishWikitext(d, await wiki.htmlToWikitext(title, null, draftToHtml(d)));
    saved = await wiki.create({ title, text, summary: `New article written by SMS (Wiki by SMS, user ${turn.userId})` });
  } catch {
    return [msg(turn, 'wikiError')]; // draft kept; PUBLISH can be retried
  }
  const log = (result: string, newRev: number | null) =>
    repo.logEdit(turn.deps.db, { userId: turn.userId, wiki: d.wiki, title, kind: 'new', baseRev: 0, newRev, result });

  switch (saved.result) {
    case 'saved':
      log('published', saved.newRevId);
      repo.deleteDraft(turn.deps.db, turn.userId);
      turn.state = 'IDLE';
      turn.ctx = {};
      return [msg(turn, 'draftPublished', { title, wiki: wikiName(d.wiki) })];
    case 'exists':
      log('exists', null);
      turn.state = 'DRAFTING';
      return [msg(turn, 'newExists', { title })];
    default:
      log('error', null);
      if (saved.result === 'error') console.warn(`create failed: ${saved.code} ${saved.info}`);
      turn.state = 'DRAFTING';
      return [msg(turn, 'editRejected', { reason: saved.result === 'error' ? saved.code : saved.result })];
  }
}
