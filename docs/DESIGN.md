# Wiki by SMS (working title)

> **Note:** this is the design document written before and during the build. Where it differs from the code, the code and the READMEs are current. In particular, the Africa's Talking sandbox replaced the planned Junipay sandbox for testing, Express replaced Fastify, and the built-in `node:sqlite` replaced better-sqlite3. For setup, see [SETUP.md](SETUP.md).

**Read, edit and create Wikipedia articles over SMS, for people whose smartphones have unreliable internet.**

A user texts a short code, picks an article, and receives it section by section by SMS. They can reply with an edited version of any section, or send text to create a new article. A server turns those messages into real Wikipedia edits, published under the user's own Wikimedia account.

- **Pilot country:** Ghana
- **Pilot wikis:** Twi Wikipedia (`tw`) and Dagbani Wikipedia (`dag`)
- **Origin:** the African Technical Needs Survey for the WikiIndaba Hackathon 2026 (Wiki Mentor Africa, 93 responses)

---

## Contents

1. [Why this project](#1-why-this-project)
2. [Target users](#2-target-users)
3. [What already exists and what is new](#3-what-already-exists-and-what-is-new)
4. [Feasibility evidence](#4-feasibility-evidence)
5. [How it works for the user](#5-how-it-works-for-the-user)
6. [SMS command reference](#6-sms-command-reference)
7. [System architecture](#7-system-architecture)
8. [Core algorithms](#8-core-algorithms)
9. [Data model](#9-data-model)
10. [Wikimedia integration](#10-wikimedia-integration)
11. [SMS gateway integration](#11-sms-gateway-integration)
12. [Security and privacy](#12-security-and-privacy)
13. [Testing strategy](#13-testing-strategy)
14. [Roadmap](#14-roadmap)
15. [Repository structure](#15-repository-structure)
16. [Getting started](#16-getting-started)
17. [Risks](#17-risks)
18. [Open questions](#18-open-questions)
19. [Hackathon team split](#19-hackathon-team-split)
20. [References](#20-references)

---

## 1. Why this project

### Survey evidence

| Survey finding | Count | How this project responds |
|---|---|---|
| Connectivity or device limits restrict which tools people can use | 70 of 93 (75%) | Editing keeps working over SMS when mobile data fails |
| Low-connectivity and offline editing is the biggest gap | 44 | Real Wikipedia editing without working data |
| Local language support is a gap | 43 | Built for Twi and Dagbani; copy-paste strip for special letters; interface in local languages |
| Onboarding and training tools are a gap | 22 (plus 9 comments) | Small section edits are an easy way to start |
| Event and campaign tools are a gap | 18 | Every edit is tagged, so Outreach Dashboard can count it |

In respondents' own words:

> "Most of us in Uganda edit only from phones with unstable data. We need lightweight tools that work on whatsapp/low bandwidth…" (Uganda)

> "A large part of the contributors, about 80%, contribute only on a mobile phone with a limited connection. The current tools are not optimized for this." (Goma, DRC)

### Problem statement

Many contributors in Africa own smartphones but cannot count on mobile data. It drops out, runs slowly, or is too expensive. Editing Wikipedia needs a working connection, so contribution stops whenever data stops. SMS, by contrast, works on almost any signal.

### Survey problems this project does not address

Commons uploads, finding references, tool discovery, and translation quality. Other WikiIndaba projects cover these.

### A note on the survey and Ghana

Ghana is not named among the survey's countries. The languages respondents named were Igbo, Igala, Hausa, Swahili, Lingala, Runyankore and French. Ghana is the **testing ground**, chosen because partners are available there. The communities surveyed are the **target**. Plan a second pilot in Nigeria, the DRC or Uganda, and consider adding Hausa early, since it is spoken in both Ghana and Nigeria.

---

## 2. Target users

- **Device:** a smartphone (not a basic keypad phone). Users can copy and paste, and can sometimes get a few minutes of data.
- **Connection:** slow, intermittent or expensive mobile data. SMS works even when data does not.
- **Language:** Twi or Dagbani speakers to begin with.
- **Experience:** new and experienced editors alike. Editing isn't limited to beginner tasks, but small edits are the expected starting point.

---

## 3. What already exists and what is new

| Existing | What it did or does | Gap |
|---|---|---|
| **Wikipedia over SMS/USSD** (Wikimedia and Airtel Kenya, 2013) | Read article summaries by dialing `*515#` | Read-only, a 3-month pilot, discontinued |
| **Wikipedia Zero** (ended 2018) | Free mobile data for Wikipedia | Ended; reading only |
| **WikiFundi** | Offline editing environment | No sync back to Wikipedia |
| **Wikipedia apps and mobile web** | Full editing | Need working data |
| **Growth "suggested edits"** | Beginner tasks on the web | Need working data |

**What's new:** this would be the first system for **editing and creating** Wikipedia articles over SMS. Wikimedia's own 2013 SMS project said editing on a phone was "not entirely practical". This project tests that claim with smartphones, section-sized messages and the conversion service behind Wikipedia's visual editor (Parsoid).

> Before the hackathon, confirm on Phabricator and with the Wikimedians for Offline Wikis user group that nobody else is building this.

---

## 4. Feasibility evidence

A sample of 40 random articles per wiki, measured in December 2026. Plain text was taken from the TextExtracts API (Wikipedia's plain-text API) and split by section.

| | Twi (`tw`) | Dagbani (`dag`) |
|---|---|---|
| Articles on the wiki | 4,786 | 14,611 |
| Median article length | 1,469 characters | 676 characters |
| Median section length | 60 words, 5 SMS | 28 words, 2 SMS |
| Sections that fit in 5 SMS or fewer | 53% | 73% |
| Sections that fit in 10 SMS or fewer | 81% | 85% |
| Longest 10% of sections | 16 SMS or more | 12 SMS or more |
| Sections that contain non-GSM letters (ɛ, ɔ, ŋ…) | 91% | 73% |

**What this means:**
- Most sections can be read by SMS.
- Nearly all text needs **UCS-2 encoding**, which fits 70 characters in one SMS, or 67 per part in a long multi-part message.
- Long sections must be split into pages of about 50 words.
- A random sample over-represents very short articles, so expect longer articles in real use.

**The Growth suggested-edits system** is installed on Twi, Dagbani, Ewe, Fante and Gurene Wikipedia. "Add a link" is switched on for Twi and Dagbani. The tag-based tasks (copyedit, references) have no local tags set, so they probably return nothing. Suggested-edits tasks are optional for this project, which supports any section.

---

## 5. How it works for the user

### 5.1 Joining and linking an account (once)

```
User → JOIN                      (to the short code)
Bot  → Akwaaba! Choose language: 1 Twi  2 Dagbani  3 English
User → 1
Bot  → Link your Wikipedia account when you have data:
       https://<tool>/l/7KQ2
       (the link is valid for 7 days)
```
1. The user opens the link when they have a few minutes of data.
2. They log in with the standard Wikimedia login (OAuth 2.0).
3. The server records phone number ↔ Wikimedia account. The code arrived by SMS, which proves the person owns that number.
4. The bot replies: `Linked as User:Ama_K. Reply HELP for commands.`
5. *(Optional)* The user sets a 4-digit PIN, which is required before anything is published.

Reading works without linking. Editing and creating require a linked account.

### 5.2 Finding and reading an article

```
User → READ Kumasi
Bot  → Kumasi (5 sections):
       0 Introduction  1 History  2 Economy  3 Culture  4 Education
       Reply a number.
User → 1
Bot  → [Kumasi §1 p1/2]
       Kumasi yɛ Asanteman ahenkurow… (about 50 words)
       Reply MORE, E to edit, or MENU
User → MORE
Bot  → [Kumasi §1 p2/2] …
```
- If the title isn't an exact match, the bot sends up to 5 search results to choose from.
- The first message of each session ends with the letter strip: `Copy: ɛ Ɛ ɔ Ɔ ŋ Ŋ`
- Infoboxes, tables, images and references are **not sent**. They stay untouched on the wiki.

### 5.3 Editing a section

The user long-presses the page they received, copies it, edits it in the reply box, and sends it with `E` in front:

```
User → E Kumasi yɛ Asanteman ahenkurow, na ɛyɛ kurow a ɛtɔ so mmienu wɔ Ghana…
Bot  → Change detected in 1 sentence:
       - "…ahenkurow."
       + "…ahenkurow, na ɛyɛ kurow a ɛtɔ so mmienu wɔ Ghana."
       Reply YES to publish, or NO to cancel.
User → YES  (or the PIN)
Bot  → ✅ Published to Kumasi. Edit summary: "via Wiki by SMS"
```

- `E` with no page number edits **the last page the user received**. `E 1.2 <text>` edits section 1, page 2 explicitly.
- Only sentences that **changed** are written back. References, links and formatting in unchanged sentences are kept exactly as they were (see [8.3](#83-edit-reconciliation-the-hard-part)).
- If someone else edited the article in the meantime, see [8.4](#84-conflict-handling).

### 5.4 Adding to a section

```
User → ADD 1 Wɔ afe 2025 mu no, …
Bot  → Your text will be added at the end of section 1 (History). Reply YES to publish.
```

### 5.5 Creating a new article

```
User → NEW Kintampo Nsuo Ahwehwɛ
Bot  → No article with this title exists. Send your text in one or more messages.
       Add sources with: REF <link>. Reply DONE when finished.
User → Kintampo Nsuo Ahwehwɛ yɛ nsuo a ɛtene wɔ Bono Apueeɛ…
User → REF https://example.com/source
User → DONE
Bot  → Preview: 84 words, 1 source. It will be published to: <destination per wiki rules>
       Reply PUBLISH, SHOW to read it back, or CANCEL.
```

- `SECTION <heading>` starts a new section inside the draft.
- Drafts are kept on the server for 14 days.
- **Where it's published** (main namespace, Draft namespace or the user's sandbox) is set per wiki after talking to that community. The default is the user's sandbox.

> The Twi in these examples is only an illustration. Native speakers must write the real interface messages.

---

## 6. SMS command reference

Commands work in upper or lower case. Interface messages are translated per language. Commands themselves stay in English for the MVP.

| Command | Meaning |
|---|---|
| `JOIN` | Start; choose a language; get the account-linking link |
| `READ <title>` | Find an article and show its sections |
| `<number>` | Choose a menu option or a section |
| `MORE` | Next page |
| `BACK` | Previous page |
| `MENU` | Back to the section list |
| `E <text>` | Replace the last page received with the edited text |
| `E <s>.<p> <text>` | Replace section `s`, page `p` |
| `ADD <s> <text>` | Add text at the end of section `s` |
| `NEW <title>` | Start a new article |
| `SECTION <heading>` | Start a new section in a draft |
| `REF <url or citation>` | Attach a source to the last sentence sent |
| `DONE` / `SHOW` / `PUBLISH` / `CANCEL` | Finish, preview, publish or discard a draft |
| `YES` / `NO` / `<PIN>` | Confirm or cancel a pending action |
| `CHARS` | Send the special-letter strip again |
| `LANG` | Change language or wiki |
| `STATUS` | Show your recent edits and drafts |
| `HELP` | List commands |
| `STOP` | Stop all messages (required by telecom rules) |

---

## 7. System architecture

```
 User's phone (SMS)
      │  ▲
      ▼  │
 SMS gateway (Arkesel for live SMS; Junipay sandbox for testing)
      │  ▲   HTTPS callback / send API
      ▼  │
 ┌───────────────────────────────────────────────┐
 │  Wiki by SMS server (Node.js + TypeScript)    │
 │                                               │
 │  sms/        inbound webhook, outbound queue, │
 │              segment counting, delivery logs  │
 │  commands/   parser + session state machine   │
 │  content/    fetch, clean, chunk into pages   │
 │  reconcile/  plain-text diff → Parsoid HTML → │
 │              wikitext (the hard part)         │
 │  wiki/       MediaWiki API client, OAuth 2.0, │
 │              edit, conflict handling          │
 │  drafts/     new-article assembly             │
 │  i18n/       interface messages (tw, dag, en) │
 │  web/        account-linking pages (tiny)     │
 │  db/         SQLite (prototype) → MariaDB     │
 └───────────────────────────────────────────────┘
      │  ▲
      ▼  │
 Wikimedia APIs: Action API (search, edit), REST API (Parsoid HTML,
 HTML→wikitext), OAuth 2.0 on meta.wikimedia.org
```

### Technology choices

| Concern | Choice | Why |
|---|---|---|
| Language | TypeScript on Node.js | Good HTML/DOM tooling; one language for the server and the linking pages |
| Web framework | Express 5 | Familiar to the team; easy to receive webhooks |
| HTML/DOM | `linkedom` or `jsdom` | To edit Parsoid HTML on the server |
| Text diff | `diff` (npm) | Sentence-level matching of old and new text |
| Database | SQLite (Node's built-in `node:sqlite`) for the prototype; ToolsDB (MariaDB) on Toolforge | Zero setup and nothing native to compile now; free hosting later |
| SMS | **Arkesel** (Ghanaian provider) through its HTTP API, behind a gateway adapter; **Junipay** sandbox for testing | Local Ghanaian provider; the adapter lets us switch providers without rewriting the rest |
| Hosting | Local plus a tunnel (e.g. ngrok or cloudflared) during development; Toolforge for the pilot | Free Wikimedia-hosted infrastructure |
| Tests | Vitest | Fast unit tests for chunking and reconciliation |

---

## 8. Core algorithms

### 8.1 Getting readable text

1. Fetch the page's Parsoid HTML and revision ID (see [10.2](#102-api-endpoints)).
2. Each `<section data-mw-section-id="N">` element becomes one section.
3. Strip things the user won't see: references (`typeof="mw:Extension/ref"`), reference lists, infoboxes and other tables, figures, navboxes, hidden comments, and templates that render as boxes.
4. Keep paragraphs and list items as plain text, and keep the text of links.
5. **Use this same HTML for reading and editing**, so the text the user edits always lines up with the HTML the server modifies.

### 8.2 Splitting text into pages

```
isGsm7(text)       → true if every character is in the GSM 03.38 set
segments(text)     → GSM-7: 1 if ≤160, otherwise ceil(len/153)
                     UCS-2: 1 if ≤70,  otherwise ceil(len/67)
```
1. Split the section into sentences on `.`, `!`, `?` or `։`, followed by a space or the end of text. Don't split after common abbreviations or numbers.
2. If the whole section is **5 segments or fewer**, send it as one page.
3. Otherwise, pack whole sentences into pages of **about 300 characters** (about 5 UCS-2 segments, about 50 Twi words). Never split a sentence unless it alone is longer than the limit.
4. Count the page header (`[Kumasi §1 p1/2]`) and footer in the segment budget.
5. Store each page sent: title, revision ID, section ID, page number, its sentences, and their positions in the HTML.

Make these limits configuration values (`PAGE_MAX_SEGMENTS=5`, `PAGE_TARGET_CHARS=300`) so they can be adjusted after user testing.

### 8.3 Edit reconciliation (the hard part)

**Goal:** apply a plain-text edit without destroying hidden references, links or templates.

1. **Find what the user was looking at:** load the stored page (revision ID, section, sentences, HTML positions).
2. **Clean the reply:** remove the `E` prefix and any copied header or footer (`[Kumasi §1 p1/2]`, `Reply MORE…`), and normalise whitespace and Unicode (NFC).
3. **Split the reply into sentences** using the same rules as 8.2.
4. **Match sentences** between the original and the edited text using a longest-common-subsequence diff. This gives a list of unchanged, changed, inserted and deleted sentences.
5. **Apply the changes to the Parsoid HTML:**
   - **Unchanged:** don't touch it.
   - **Changed, sentence inside one text node:** replace the text in that node.
   - **Changed, sentence spans inline elements (links, bold):** keep each inline element whose visible text still appears in the new sentence, and rebuild the text around it. If a link's text was removed, drop the link and **tell the user** in the confirmation ("1 link removed").
   - **References attached to a sentence** (`<sup typeof="mw:Extension/ref">`): always keep them, attached after the sentence's new text.
   - **Inserted:** add a new text node or paragraph after the previous sentence.
   - **Deleted:** for the MVP, **don't allow deleting** a sentence that carries a reference. Ask the user to confirm other deletions.
6. **Convert the HTML back to wikitext** with Parsoid's HTML-to-wikitext service, passing the original revision ID. Parsoid's *selective serialization* keeps unchanged parts byte-for-byte identical.
7. **Check the result before saving:**
   - The number of references must be the same or higher.
   - The diff must touch only the expected section.
   - The size change must be sensible (no sudden blanking).
8. **Show the user a short diff** and wait for `YES` or their PIN.
9. **Save** with `action=edit` (see [10.3](#103-saving-an-edit)).

> **Phase 0 must prove steps 5–7 work on real Twi and Dagbani articles before anything else is built.**

### 8.4 Conflict handling

- Every page sent records the **revision ID** it came from.
- Save with `baserevid` set to that revision. MediaWiki then tries its own three-way merge if the page has changed since.
- **Merge succeeds** (the edits don't overlap): publish, and tell the user "merged with 1 newer edit".
- **Merge fails** (the same sentences were changed): don't publish. Send the user the current version of that part, and offer:
  1. `E` again on the new text
  2. `TALK`: post their version on the article's talk page as a suggestion
  3. `CANCEL`
- **Page deleted, moved or protected:** follow redirects, offer the user's sandbox or the talk page instead, and explain what happened.

### 8.5 Assembling a new article

1. Join the messages in order, separated by spaces. A new paragraph starts after a blank line or a `SECTION` command.
2. `SECTION <heading>` becomes `== heading ==`.
3. `REF <url>` becomes `<ref>{{cite web |url=… |title=… |access-date=…}}</ref>` after the last sentence. Fall back to a plain `<ref>url</ref>` if the local wiki has no `cite web` template.
4. Add a reference list at the end if any references exist (the local equivalent of `== References ==` plus `{{reflist}}`).
5. **Before publishing:**
   - Check that no article with that title exists, and search for near matches.
   - Warn if there are no sources.
   - Check the minimum length set for the wiki.
6. Publish to the destination set for that wiki, with the edit tag and summary.

### 8.6 The session state machine

```
IDLE ──READ──► CHOOSING_ARTICLE ──n──► CHOOSING_SECTION ──n──► READING
READING ──MORE/BACK──► READING
READING ──E/ADD──► CONFIRMING_EDIT ──YES──► PUBLISHING ──► READING
                                    └─NO──► READING
IDLE/READING ──NEW──► DRAFTING ──DONE──► CONFIRMING_DRAFT ──PUBLISH──► PUBLISHING
any ──STOP──► STOPPED     any ──HELP/STATUS/CHARS──► (reply, keep state)
```
- A session expires after **24 hours** of inactivity. Drafts last 14 days.
- One active session per phone number.

---

## 9. Data model

SQLite for the prototype. The tables also suit MariaDB.

```sql
users (
  id INTEGER PK,
  phone_enc BLOB,            -- encrypted phone number (needed to send SMS)
  phone_hash TEXT UNIQUE,    -- HMAC of the phone number, for lookups
  wiki TEXT,                 -- 'tw' | 'dag'
  ui_lang TEXT,              -- 'tw' | 'dag' | 'en'
  wm_username TEXT,
  oauth_access_enc BLOB, oauth_refresh_enc BLOB, oauth_expires_at INTEGER,
  pin_hash TEXT,
  trust_level INTEGER DEFAULT 0,
  created_at INTEGER, stopped_at INTEGER
)

link_codes (code TEXT PK, user_id, expires_at, used_at)

sessions (
  user_id PK, state TEXT, context_json TEXT, updated_at INTEGER
)

sent_pages (
  id INTEGER PK, user_id, wiki, title, rev_id INTEGER,
  section_id INTEGER, page_no INTEGER, page_count INTEGER,
  sentences_json TEXT,       -- original sentences
  anchors_json TEXT,         -- where each sentence sits in the Parsoid HTML
  sent_at INTEGER
)

pending_actions (
  id INTEGER PK, user_id, kind TEXT,   -- 'edit' | 'add' | 'create' | 'talk'
  payload_json TEXT, diff_preview TEXT, created_at, expires_at
)

drafts (
  id INTEGER PK, user_id, wiki, title, parts_json TEXT, refs_json TEXT,
  created_at, updated_at, expires_at
)

edits_log (
  id INTEGER PK, user_id, wiki, title, kind, base_rev, new_rev,
  result TEXT,               -- 'published' | 'merged' | 'conflict' | 'error'
  created_at
)

sms_log (
  id INTEGER PK, direction TEXT, user_id, segments INTEGER, encoding TEXT,
  gateway_id TEXT, status TEXT, created_at
)                            -- message text is NOT stored here (privacy)
```

---

## 10. Wikimedia integration

### 10.1 Accounts and registration

- **OAuth 2.0 consumer:** register at `meta.wikimedia.org/wiki/Special:OAuthConsumerRegistration/propose/oauth2`. Use an *owner-only* consumer while developing. Request the edit-page and create-page permissions (grants) for the public version.
- **User-Agent:** every request must send an identifying User-Agent with a contact address, per the Wikimedia User-Agent policy. Without one, requests get rate-limited (HTTP 429), which happened during the feasibility tests.
- **Change tag:** ask each wiki's administrators to create a tag such as `wiki-by-sms`, so the community can filter these edits. Until then, use an edit summary suffix such as `(via Wiki by SMS)`.
- **Rate limits:** follow `mediawiki.org/wiki/Wikimedia_APIs/Rate_limits`. Cache page HTML for each revision and send requests in sequence.

### 10.2 API endpoints

> Check every endpoint in Phase 0. Wikimedia is moving from the older REST API (RESTBase, `/api/rest_v1/`) to MediaWiki's built-in REST API (`/w/rest.php/v1/`).

| Purpose | Endpoint (to verify) |
|---|---|
| Search titles | `GET /w/api.php?action=query&list=search&srsearch=…` or `action=opensearch` |
| Page info and latest revision | `GET /w/api.php?action=query&prop=info|revisions&titles=…` |
| Parsoid HTML of a page | `GET /w/rest.php/v1/page/{title}/html` (or `/api/rest_v1/page/html/{title}`) |
| HTML → wikitext | `POST /w/rest.php/v1/transform/html/to/wikitext/{title}/{revision}` (or `/api/rest_v1/transform/html/to/wikitext/{title}/{revision}`) |
| CSRF token | `GET /w/api.php?action=query&meta=tokens` |
| Save | `POST /w/api.php?action=edit` |
| OAuth 2.0 | `meta.wikimedia.org/w/rest.php/oauth2/authorize` and `/oauth2/access_token` |
| *(Optional)* suggested-edit tasks | `GET /w/api.php?action=query&list=growthtasks` (needs a logged-in user) |

### 10.3 Saving an edit

```
POST /w/api.php
  action=edit
  title=<title>
  text=<full new wikitext>          (or section=<n> with that section's wikitext)
  baserevid=<rev the user read>
  summary=<user summary or default> (via Wiki by SMS)
  tags=wiki-by-sms                  (once the tag exists)
  token=<csrf>
  format=json
Authorization: Bearer <user's OAuth access token>
```
Handle these responses: `editconflict`, `protectedpage`, `missingtitle`, `articleexists` (when creating), `abusefilter-*` (show the filter's message to the user), `captcha`, and expired tokens (refresh, then retry once).

### 10.4 Community steps (before going live)

1. Present the idea at the Twi and Dagbani village pumps (the community discussion pages), through Wikimedia Ghana.
2. Agree on where new articles are published (main namespace, Draft namespace or user sandbox).
3. Request the change tag.
4. Publish the tool's documentation page and privacy policy on Meta-Wiki.

---

## 11. SMS gateway integration

### Providers

| Role | Provider | Status |
|---|---|---|
| **Sending SMS** | **Arkesel** (Ghana) | Confirmed. **Arkesel is one-way: it cannot receive replies** (confirmed 19 Dec 2026) |
| **Two-way testing sandbox** | **Africa's Talking sandbox** (web phone simulator) | Implemented (`SMS_SENDER=SMS_RECEIVER=africastalking`, `AT_USERNAME=sandbox`). Free; no real SMS. Needs a public tunnel URL for the inbound callback |
| **Receiving SMS** (users' replies) | **To choose.** Candidates: Hubtel (says it supports two-way messaging and short codes), Africa's Talking and Telerivet (document two-way short codes; Ghana coverage to confirm) | **Blocker for real SMS.** Until chosen, development uses the console provider |
| **Sandbox** (testing flows without real SMS) | **Junipay** | **To confirm:** what its sandbox simulates (inbound messages? a short code? delivery reports?) and its API documentation |

Sending and receiving are separate roles, configured independently (`SMS_SENDER`, `SMS_RECEIVER`), so Arkesel can send while another provider receives:

```ts
interface SmsSender   { name: string; send(to: string, text: string): Promise<{ messageId: string; segments: number }>; }
interface SmsReceiver { name: string; parseInbound(req: express.Request): InboundSms; }  // normalise each provider's webhook format
type SmsGateway = SmsSender & SmsReceiver;                                                // a provider that does both
type InboundSms = { from: string; to: string; text: string; receivedAt: Date; providerId: string };
```

Implementations: `ArkeselSender` (send-only), `JunipaySandboxGateway` (placeholder), and `ConsoleGateway`, a local fake that prints messages to the terminal and accepts typed replies. The console gateway means development and automated tests need no provider at all.

### Arkesel (live SMS)

> The details below come from Arkesel's public pages and must be checked against the documentation you get with your account.

- **Sending:** Arkesel's SMS API (v2) is an HTTP API authenticated with an API key in a request header. It takes a sender, a message and a list of recipients. Check the exact endpoint, fields and response in your dashboard documentation.
- **Sender ID:** outgoing messages show a registered sender ID (usually up to 11 characters, e.g. `WikiSMS`). Register it early, because approval can take time.
- **Sandbox mode:** Arkesel advertises a sandbox that simulates delivery reports without spending credit. This is useful for testing outgoing messages.
- **Receiving replies: not supported.** Arkesel confirmed it is one-way. The questions below now go to the receiving provider we choose:
  1. Do you offer **two-way SMS** (a short code or long number that receives messages)?
  2. Can incoming messages be forwarded to **our webhook URL**? What is the payload format?
  3. Are long incoming messages (multi-part SMS) delivered as **one** message?
  4. Are Unicode letters (ɛ, ɔ, ŋ, ɣ, ʒ) delivered intact in both directions?
  5. What does it cost, outgoing and incoming, for a **shared short code with a keyword** vs a dedicated short code?
  6. Can the incoming SMS be **free to the user** (toll-free or reverse-billed)?
- **Plan:** keep Arkesel for sending and add a receiving provider. Using one provider for both is cheaper and simpler, so if the receiving provider also sends well, consider moving sending to it too.
- **Same number problem:** with two providers, replies come *from* Arkesel's sender ID but users must reply *to* the receiving provider's short code or number. Every message must say where to reply (for example the footer "Reply to 1234"), or users will reply to the sender ID and the message will be lost.

### Junipay (sandbox)

- **To confirm:** what Junipay's sandbox offers for SMS, and where its developer documentation is. Before relying on it, check that it can:
  - simulate an **incoming** message from a phone number to our webhook,
  - accept **outgoing** messages and show them,
  - handle **Unicode** text.
- If the Junipay sandbox only covers some of this, combine it with Arkesel's sandbox mode (for outgoing messages) and the local `ConsoleGateway` (for full conversation testing).

### Things to verify in testing
- Long incoming messages arrive as **one** webhook call, or can be reassembled.
- Twi and Dagbani letters arrive intact (Unicode).
- Delivery reports are received and recorded for each message.

### Moving to a real short code in Ghana

1. Arkesel is a Ghanaian provider, so ask it directly about short codes on all three networks.
2. Start with a **shared short code plus a keyword** (for example `WIKI`); it's cheaper and faster than a dedicated code.
3. Check approval across the networks (MTN, Telecel, AT) under the National Communications Authority.
4. Decide who pays for incoming SMS: the user at standard rates, or the project through a toll-free or reverse-billed code.
5. Support `STOP` and the opt-out rules everywhere.

### Cost model (fill in once you have quotes)

```
cost per session ≈ (outbound segments × outbound rate) + (inbound segments × inbound rate, if the project pays)
typical session  ≈ 3–5 outbound (reading) + 2–5 inbound (edit) + 1–2 outbound (confirmations)
```
Record the number of segments for every message in `sms_log` so the real cost is known from day one.

---

## 12. Security and privacy

- **Phone numbers** are personal data. Store them encrypted, look them up by HMAC, and never show them publicly. Don't tie them to wiki usernames anywhere public.
- **OAuth tokens** are encrypted at rest. The encryption key lives in an environment variable, never in the repository.
- **Message text** isn't stored after it's processed. The exceptions are pending actions and drafts, which are deleted when they expire.
- **PIN** (optional) is stored as a salted hash. Lock after 5 wrong attempts.
- **Abuse limits:** per user, at most N edits an hour and N new articles a day. New users start at a low trust level.
- **Spoofing:** the gateway proves which number sent a message. Still require a PIN for publishing if the community asks for it.
- **Privacy policy:** required for Toolforge tools and for OAuth approval. Explain what's stored, for how long, and how to delete it (`STOP` followed by `DELETE`).

---

## 13. Testing strategy

### Sandboxes only, until the pilot
- **SMS:** the local console provider, then the **Africa's Talking sandbox** for the full two-way flow (simulator phone, real webhooks), then Arkesel's sandbox mode for outgoing messages.
- **Wiki:** **test.wikipedia.org**. Copy a few real Twi and Dagbani articles there. Put the source page and revision in the edit summary to meet CC BY-SA attribution.

### Automated tests
| Area | Tests |
|---|---|
| Segment counting | GSM-7 vs UCS-2 detection; boundaries at 70/67/160/153 characters |
| Sentence splitting | Twi and Dagbani punctuation, abbreviations, numbers |
| Paging | Never splits a sentence; respects the segment budget |
| Reconciliation | **Golden tests**: real article HTML plus a user edit → expected wikitext. References preserved, links preserved, only expected lines changed |
| Command parser | Every command, case and spacing; copied headers removed |
| State machine | Every transition and timeout |
| Conflicts | A simulated newer revision, with and without overlapping changes |

### User testing (Phase 4)
- 5–10 Ghanaian contributors, real smartphones, **mobile data switched off**.
- Measure: time to complete an edit, mistakes, how readable the pages are, and cost per session.

### Success criteria for the MVP
- **100%** of references and links in unchanged sentences preserved (golden tests plus manual review)
- **80% or more** of sections delivered in 5 SMS or fewer
- Testers can finish an edit in **under 5 minutes**
- **No** edits that break an article's formatting

---

## 14. Roadmap

### Phase 0: risk tests (week 1)
- [x] Fetch Parsoid HTML for Twi articles (local wiki; Dagbani still to do)
- [x] Prototype reconciliation: change one sentence, convert HTML to wikitext, compare with the original. **Works:** only the edited line changes; links, references and templates are kept. Text produced by templates must be locked (edits to it are silently dropped by Parsoid)
- [x] Confirm the endpoints in [10.2](#102-api-endpoints): `/rest.php/v1/page/{title}/with_html`, `/rest.php/v1/revision/{id}/with_html`, `POST /rest.php/v1/transform/html/to/wikitext/{title}/{rev}` (body `{"html": …}`) all work on MediaWiki 1.47
- [x] ~~Ask Arkesel about two-way SMS~~: Arkesel is one-way
- [ ] **Choose a receiving provider** (Hubtel, Africa's Talking, Telerivet…): inbound webhook, payload, multi-part, Unicode, cost, Ghana short code
- [ ] Junipay sandbox: confirm what it simulates; receive and send one Unicode message
- **Decision point:** if reconciliation can't keep references intact, fall back to "add only" editing (`ADD`) plus suggestions on talk pages

### Phase 1: reading (week 2)
- [x] Inbound webhook, `sms_log` (outbound retries still to do)
- [x] `JOIN`, `READ`, section menu, `MORE`/`BACK`/`MENU`, `CHARS`, `HELP`, `STOP`
- [x] Content cleaning and paging
- [x] i18n setup (English first; placeholders for Twi and Dagbani)

### Phase 2: accounts and editing (weeks 3–4)
- [ ] OAuth 2.0 linking pages (lightweight, data-light HTML)
- [x] `E`, `ADD`, confirmation diff, `YES` (PIN still to do)
- [x] Reconciliation plus checks before saving; save with `baserevid` (local wiki, shared bot account)
- [ ] Conflict handling: conflicts are detected and reported; the `TALK` fallback is still to do

### Phase 3: new articles (week 5)
- [x] `NEW`, `SECTION`, `REF`, `DONE`, `SHOW`, `PUBLISH`, `CANCEL` (plus `LATER` to pause a draft)
- [x] Duplicate-title check and similar titles; publishing destination set by `NEW_ARTICLE_PREFIX` (agree per wiki with each community)

### Phase 4: pilot with users (weeks 6–7)
- [ ] Deploy to Toolforge; write the privacy policy and documentation page
- [ ] Native speakers translate the interface messages into Twi and Dagbani
- [ ] User testing with Wikimedia Ghana; refine page size and commands

### Phase 5: live (after funding)
- [ ] Live short code in Ghana; change tag; community approval
- [ ] Outreach Dashboard tracking for campaigns
- [ ] Second pilot in a surveyed country (Nigeria, DRC or Uganda); add Hausa, Igbo, Swahili or Lingala

---

## 15. Repository structure

```
wiki-by-sms/
├── README.md
├── PROJECT.md              ← this file
├── package.json
├── tsconfig.json
├── .env.example
├── src/
│   ├── server.ts           Express app, routes
│   ├── config.ts
│   ├── sms/
│   │   ├── inbound.ts      webhook handler
│   │   ├── outbound.ts     send queue, retries
│   │   ├── gateway.ts      SmsGateway interface
│   │   ├── arkesel.ts      live provider
│   │   ├── junipay.ts      sandbox provider
│   │   ├── console.ts      local fake for development and tests
│   │   └── segments.ts     GSM-7 / UCS-2 detection and counting
│   ├── commands/
│   │   ├── parser.ts
│   │   ├── stateMachine.ts
│   │   └── handlers/       join.ts read.ts edit.ts add.ts new.ts help.ts …
│   ├── content/
│   │   ├── fetch.ts        Parsoid HTML + revision
│   │   ├── clean.ts        strip refs, tables, infoboxes
│   │   ├── sentences.ts
│   │   └── paginate.ts
│   ├── reconcile/
│   │   ├── diff.ts         sentence alignment
│   │   ├── applyToHtml.ts
│   │   ├── toWikitext.ts   Parsoid transform
│   │   └── validate.ts     reference count, size, scope checks
│   ├── wiki/
│   │   ├── client.ts       Action API + REST, User-Agent, throttling
│   │   ├── oauth.ts
│   │   ├── edit.ts         save, conflicts, errors
│   │   └── create.ts
│   ├── drafts/assemble.ts
│   ├── i18n/{en,tw,dag}.json
│   ├── web/                linking pages (minimal HTML, no JS needed)
│   └── db/{schema.sql,index.ts}
├── test/
│   ├── fixtures/           saved Parsoid HTML from tw/dag articles
│   ├── golden/             input edit → expected wikitext
│   └── *.test.ts
└── scripts/
    ├── measure-sections.mjs   feasibility measurement (from the research)
    └── copy-to-testwiki.ts    import sample articles with attribution
```

---

## 16. Getting started

### Accounts you need
1. **Wikimedia account** (for development), used on test.wikipedia.org and meta.wikimedia.org.
2. **OAuth 2.0 consumer** (owner-only) on Meta-Wiki, which gives you a client ID and secret.
3. **Arkesel account**: get an API key and register a sender ID. Ask about two-way SMS (see [section 11](#11-sms-gateway-integration)).
4. **Junipay sandbox account**: get its credentials and SMS sandbox documentation.
5. *(Later)* a **Toolforge account** for hosting.

Until the SMS accounts are ready, everything can be built and tested with `SMS_SENDER=console` and `SMS_RECEIVER=console`.

### `.env.example`
```
PORT=3000
PUBLIC_BASE_URL=https://<your-tunnel>.example
USER_AGENT=WikiBySMS/0.1 (https://<docs-page>; <contact-email>)

# Wikimedia
WM_OAUTH_CLIENT_ID=
WM_OAUTH_CLIENT_SECRET=
WM_TARGET_WIKI=https://test.wikipedia.org      # test wiki until the pilot
WM_DEFAULT_LANGS=tw,dag

# SMS providers (sending and receiving can differ; Arkesel can only send)
SMS_SENDER=console            # console | africastalking | arkesel | junipay-sandbox
SMS_RECEIVER=console          # console | africastalking | junipay-sandbox

# Africa's Talking (AT_USERNAME=sandbox -> free sandbox + web phone simulator)
AT_USERNAME=sandbox
AT_API_KEY=
AT_SHORTCODE=

# Arkesel (live SMS)
ARKESEL_API_KEY=
ARKESEL_SENDER_ID=WikiSMS
ARKESEL_SHORTCODE=            # once two-way SMS is confirmed
ARKESEL_KEYWORD=WIKI          # if using a shared short code
ARKESEL_WEBHOOK_SECRET=       # if Arkesel supports signed webhooks

# Junipay (sandbox) – fill in from Junipay's documentation
JUNIPAY_API_KEY=
JUNIPAY_BASE_URL=

# Security
DATA_ENCRYPTION_KEY=          # 32 random bytes, base64
PHONE_HMAC_KEY=

# Tuning
PAGE_MAX_SEGMENTS=5
PAGE_TARGET_CHARS=300
SESSION_TTL_HOURS=24
DRAFT_TTL_DAYS=14
```

### First steps

> **Status (19 Dec 2026):** the backend lives in `backend/` (Phase 1 reading flow done, see `backend/README.md`). A local copy of Twi Wikipedia for testing runs in Docker from `local-wiki/` (see `local-wiki/README.md`); point `WIKIS=tw=http://localhost:8080` at it.

```bash
npm init -y
npm i express linkedom diff zod dotenv
npm i -D typescript tsx vitest @types/node @types/express @types/diff
npx tsc --init
```
1. Write `segments.ts` and its tests. This is pure logic.
2. Save Parsoid HTML for a few Twi and Dagbani articles into `test/fixtures/`.
3. Build the reconciliation prototype against the fixtures (Phase 0).
4. Add the webhook and the `READ` flow. Test them first with the console gateway, then the Junipay sandbox, then Arkesel.

---

## 17. Risks

| Risk | Likelihood | Impact | Mitigation |
|---|---|---|---|
| Reconciliation breaks references or formatting | Medium | High | Phase 0 test first; checks before saving; golden tests; fall back to add-only editing |
| SMS costs too much for users or the project | Medium | High | Log segments from day one; keep pages small; get quotes; seek a grant or sponsored short code |
| Arkesel can't receive replies (no two-way SMS) | Medium | **High** | Ask Arkesel first; the gateway adapter allows a second provider for receiving |
| Junipay sandbox doesn't simulate SMS as needed | Medium | Low | Console gateway plus Arkesel's sandbox mode |
| Short code setup in Ghana is slow | High | Medium | Build against the console gateway and sandboxes; use a shared short code; start provider talks early |
| Community rejects edits made by SMS | Medium | High | Consult early through Wikimedia Ghana; change tag; publish to sandboxes by default; trust limits |
| Users find long SMS hard to read or edit | Medium | Medium | User testing; adjustable page size; `E` on only the last page |
| Multi-part replies arrive split or out of order | Medium | Medium | Verify in the sandbox; reassemble with `linkId` and a short wait |
| OAuth tokens expire while the user is offline | Medium | Low | Refresh tokens; keep pending actions; send a re-link SMS |
| Spam or vandalism by SMS | Low | Medium | Rate limits, trust levels, PIN, tags for patrollers |
| Telegram, WhatsApp or data-light apps make SMS unnecessary | Low | Medium | Keep the gateway layer swappable so other channels can be added later |

---

## 18. Open questions

1. Where should new articles go on Twi and Dagbani Wikipedia: the main namespace, the Draft namespace or the user's sandbox?
2. Who pays for incoming SMS in the pilot?
3. Does Arkesel support two-way SMS (receiving replies on a short code and forwarding them to a webhook)?
4. What exactly does the Junipay sandbox simulate, and where is its SMS documentation?
5. Do long incoming messages arrive as one message through Arkesel?
6. Should a PIN be required for publishing, or is it optional?
7. Should commands also be translated (for example a Twi word for `MORE`)?
8. Which surveyed country and language comes after Ghana?

---

## 19. Hackathon team split

| Team | Owns |
|---|---|
| **1. SMS and sessions** | Gateway adapter, webhook, outbound queue, segment counting, command parser, state machine |
| **2. Content** | Parsoid fetch, cleaning, sentence splitting, paging |
| **3. Reconciliation** | Diff → HTML → wikitext, checks before saving, golden tests (the hardest work; give it the strongest developers) |
| **4. Wiki and accounts** | OAuth linking pages, editing, conflicts, creating articles |
| **5. Language and community** | Twi and Dagbani interface messages, letter strips, community consultation, documentation, privacy policy |
| **6. Testing and evaluation** | Test-wiki fixtures, console and sandbox test scripts, user testing plan, cost tracking |

---

## 20. References

**Survey**
- African Technical Needs Survey: Analysis & Findings (Diff blog, 11 November 2026)

**Prior art**
- Wikipedia over SMS & USSD: https://www.mediawiki.org/wiki/Wikipedia_over_SMS_%26_USSD
- Airtel Kenya SMS pilot (2013): https://www.capitalfm.co.ke/business/2013/10/airtel-kenya-pilots-wikipedia-articles-via-sms/
- Nieman Lab on SMS Wikipedia: https://niemanlab.org/?p=74645
- WikiFundi: https://meta.wikimedia.org/wiki/WikiFundi
- Low-bandwidth editing wishlist (2019): https://meta.wikimedia.org/wiki/Community_Wishlist_Survey_2019/Mobile_and_apps/Low-bandwidth_editing_app

**Wikimedia technical**
- Extension:GrowthExperiments API: https://www.mediawiki.org/wiki/Extension:GrowthExperiments#API
- Wikimedia API rate limits: https://www.mediawiki.org/wiki/Wikimedia_APIs/Rate_limits
- OAuth for developers: https://www.mediawiki.org/wiki/OAuth/For_Developers
- Parsoid: https://www.mediawiki.org/wiki/Parsoid
- MediaWiki REST API: https://www.mediawiki.org/wiki/API:REST_API
- API:Edit: https://www.mediawiki.org/wiki/API:Edit
- Toolforge: https://wikitech.wikimedia.org/wiki/Portal:Toolforge

**SMS**
- Arkesel: https://arkesel.com
- How to send SMS via an API with Arkesel: https://arkesel.com/how-to-send-sms-via-an-api-with-arkesel/
- Junipay: documentation link to be added

**Ghanaian-language Wikimedia**
- Wikimedia Ghana: Wikipedia and Ghanaian Languages: https://meta.wikimedia.org/wiki/Wikimedia_Ghana_User_Group/Wikipedia_and_Ghanaian_Languages
- Ghanaian Language Wikimedia Communities 2025 Meetup: https://meta.wikimedia.org/wiki/Ghanaian_Language_Wikimedia_Communities_2025_Meetup/Programs
