export interface WikiPage {
  title: string;
  revId: number;
  html: string;
}

export interface SearchResult {
  /** The page the query names exactly (after following redirects), if it exists. */
  exact?: string;
  /** Titles matching the query, best first (includes `exact` first when set). */
  titles: string[];
}

export type SaveResult =
  | { result: 'saved'; newRevId: number }
  | { result: 'exists' }
  | { result: 'nochange' }
  | { result: 'conflict' }
  | { result: 'error'; code: string; info: string };

export interface WikiClient {
  search(query: string, limit?: number): Promise<SearchResult>;
  /** Parsoid HTML and latest revision of a page, or null if it doesn't exist. */
  getPage(title: string): Promise<WikiPage | null>;
  /** Parsoid HTML of one specific revision (what the user actually read). */
  getRevision(revId: number): Promise<WikiPage | null>;
  /** Wikitext of one revision. */
  getWikitext(revId: number): Promise<string>;
  /** Parsoid HTML -> wikitext; with revId, unchanged parts are kept byte-for-byte (selective serialisation). */
  htmlToWikitext(title: string, revId: number | null, html: string): Promise<string>;
  /** Does a page (or redirect) with this title exist? */
  pageExists(title: string): Promise<boolean>;
  /** Save new wikitext for an existing page. */
  edit(e: { title: string; text: string; baseRevId: number; summary: string }): Promise<SaveResult>;
  /** Create a new page; fails with 'exists' if the title is taken. */
  create(e: { title: string; text: string; summary: string }): Promise<SaveResult>;
}

export class WikiError extends Error {}

export interface BotCredentials {
  username: string; // e.g. SmsBot@sms (a bot password)
  password: string;
}

/**
 * MediaWiki Action API + REST API client.
 * `base` is the folder holding api.php and rest.php, e.g. http://localhost:8080
 * or https://tw.wikipedia.org/w. Requests are sent one at a time (Wikimedia rate limits)
 * with an identifying User-Agent, and page HTML is cached briefly.
 *
 * Editing logs in with a bot password. That is for the local test wiki only: on real
 * Wikipedia every user edits under their own account through OAuth (docs/DESIGN.md 10).
 */
export class MediaWikiClient implements WikiClient {
  private readonly cache = new Map<string, { page: WikiPage; at: number }>();
  private queue: Promise<unknown> = Promise.resolve();
  private cookies = new Map<string, string>();
  private loggedIn = false;

  constructor(
    private readonly base: string,
    private readonly userAgent: string,
    private readonly bot?: BotCredentials,
    private readonly cacheMs = 5 * 60_000,
  ) {}

  private request(url: string, init: { method?: string; body?: URLSearchParams | string; contentType?: string } = {}): Promise<Response> {
    const run = async () => {
      const headers: Record<string, string> = { 'user-agent': this.userAgent, accept: 'application/json' };
      if (init.contentType) headers['content-type'] = init.contentType;
      if (this.cookies.size) headers.cookie = [...this.cookies].map(([k, v]) => `${k}=${v}`).join('; ');
      const res = await fetch(url, { method: init.method ?? 'GET', headers, body: init.body, signal: AbortSignal.timeout(30_000) });
      for (const c of res.headers.getSetCookie()) {
        const [pair] = c.split(';');
        const eq = pair!.indexOf('=');
        if (eq > 0) this.cookies.set(pair!.slice(0, eq).trim(), pair!.slice(eq + 1).trim());
      }
      return res;
    };
    const p = this.queue.then(run, run);
    this.queue = p.catch(() => undefined);
    return p;
  }

  private async api<T>(params: Record<string, string>, post = false): Promise<T> {
    const all = { ...params, format: 'json', formatversion: '2' };
    const r = post
      ? await this.request(`${this.base}/api.php`, { method: 'POST', body: new URLSearchParams(all), contentType: 'application/x-www-form-urlencoded' })
      : await this.request(`${this.base}/api.php?${new URLSearchParams(all)}`);
    if (!r.ok) throw new WikiError(`Action API HTTP ${r.status}`);
    return (await r.json()) as T;
  }

  async search(query: string, limit = 5): Promise<SearchResult> {
    const q = query.trim();
    if (!q) return { titles: [] };
    const exact = await this.api<{ query?: { pages?: { title: string; missing?: boolean; ns: number }[] } }>({
      action: 'query',
      titles: q,
      redirects: '1',
    });
    const hit = exact.query?.pages?.find((p) => !p.missing && p.ns === 0)?.title;

    const found = await this.api<{ query?: { search?: { title: string }[] } }>({
      action: 'query',
      list: 'search',
      srsearch: q,
      srnamespace: '0',
      srlimit: String(limit),
    });
    const titles = found.query?.search?.map((s) => s.title) ?? [];
    return { exact: hit, titles: [...new Set([...(hit ? [hit] : []), ...titles])].slice(0, limit) };
  }

  async getPage(title: string): Promise<WikiPage | null> {
    const key = title.trim().replace(/ /g, '_');
    const cached = this.cache.get(key);
    if (cached && Date.now() - cached.at < this.cacheMs) return cached.page;

    const r = await this.request(`${this.base}/rest.php/v1/page/${encodeURIComponent(key)}/with_html`);
    if (r.status === 404) return null;
    if (!r.ok) throw new WikiError(`REST page HTTP ${r.status}`);
    const j = (await r.json()) as { title: string; latest: { id: number }; html: string };
    const page: WikiPage = { title: j.title, revId: j.latest.id, html: j.html };
    this.cache.set(key, { page, at: Date.now() });
    return page;
  }

  async getRevision(revId: number): Promise<WikiPage | null> {
    const r = await this.request(`${this.base}/rest.php/v1/revision/${revId}/with_html`);
    if (r.status === 404) return null;
    if (!r.ok) throw new WikiError(`REST revision HTTP ${r.status}`);
    const j = (await r.json()) as { id: number; page: { title: string }; html: string };
    return { title: j.page.title, revId: j.id, html: j.html };
  }

  async getWikitext(revId: number): Promise<string> {
    const j = await this.api<{ query?: { pages?: { revisions?: { slots: { main: { content: string } } }[] }[] } }>({
      action: 'query',
      prop: 'revisions',
      revids: String(revId),
      rvprop: 'content',
      rvslots: 'main',
    });
    const content = j.query?.pages?.[0]?.revisions?.[0]?.slots.main.content;
    if (content === undefined) throw new WikiError(`revision ${revId} not found`);
    return content;
  }

  async htmlToWikitext(title: string, revId: number | null, html: string): Promise<string> {
    const key = encodeURIComponent(title.replace(/ /g, '_'));
    const r = await this.request(`${this.base}/rest.php/v1/transform/html/to/wikitext/${key}${revId ? `/${revId}` : ''}`, {
      method: 'POST',
      body: JSON.stringify({ html }),
      contentType: 'application/json',
    });
    if (!r.ok) throw new WikiError(`HTML to wikitext HTTP ${r.status}`);
    return r.text();
  }

  async pageExists(title: string): Promise<boolean> {
    const j = await this.api<{ query?: { pages?: { missing?: boolean; invalid?: boolean }[] } }>({ action: 'query', titles: title });
    const p = j.query?.pages?.[0];
    return Boolean(p && !p.missing && !p.invalid);
  }

  private async login(): Promise<void> {
    if (!this.bot) throw new WikiError('editing is not configured (no bot credentials)');
    const t = await this.api<{ query: { tokens: { logintoken: string } } }>({ action: 'query', meta: 'tokens', type: 'login' });
    const l = await this.api<{ login: { result: string; reason?: string } }>(
      { action: 'login', lgname: this.bot.username, lgpassword: this.bot.password, lgtoken: t.query.tokens.logintoken },
      true,
    );
    if (l.login.result !== 'Success') throw new WikiError(`login failed: ${l.login.result} ${l.login.reason ?? ''}`.trim());
    this.loggedIn = true;
  }

  edit(e: { title: string; text: string; baseRevId: number; summary: string }): Promise<SaveResult> {
    return this.save({ title: e.title, text: e.text, summary: e.summary, baserevid: String(e.baseRevId), nocreate: '1' });
  }

  create(e: { title: string; text: string; summary: string }): Promise<SaveResult> {
    return this.save({ title: e.title, text: e.text, summary: e.summary, createonly: '1' });
  }

  private async save(params: Record<string, string> & { title: string }): Promise<SaveResult> {
    for (let attempt = 0; attempt < 2; attempt++) {
      if (!this.loggedIn) await this.login();
      const t = await this.api<{ query: { tokens: { csrftoken: string } } }>({ action: 'query', meta: 'tokens' });
      const r = await this.api<{
        edit?: { result: string; newrevid?: number; nochange?: boolean };
        error?: { code: string; info: string };
      }>(
        { action: 'edit', ...params, assert: 'user', token: t.query.tokens.csrftoken },
        true,
      );
      if (r.edit?.result === 'Success') {
        this.cache.delete(params.title.replace(/ /g, '_'));
        return r.edit.nochange || !r.edit.newrevid ? { result: 'nochange' } : { result: 'saved', newRevId: r.edit.newrevid };
      }
      const code = r.error?.code ?? 'unknown';
      if ((code === 'assertuserfailed' || code === 'badtoken') && attempt === 0) {
        this.loggedIn = false;
        continue; // session expired: log in again once
      }
      if (code === 'editconflict') return { result: 'conflict' };
      if (code === 'articleexists') return { result: 'exists' };
      return { result: 'error', code, info: r.error?.info ?? JSON.stringify(r.edit ?? r) };
    }
    return { result: 'error', code: 'login', info: 'could not keep a login session' };
  }
}
