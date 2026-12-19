# Wiki by SMS: backend

TypeScript and Express. The backend:
1. Receives SMS from the receiving provider.
2. Runs the command and session engine.
3. Reads and edits the wiki through the MediaWiki Action API and the Parsoid REST API.
4. Sends the replies.

- To set it up step by step, see the [setup guide](../docs/SETUP.md).
- For every SMS command, see the [user guide](../docs/USER_GUIDE.md).
- For the full design, see [DESIGN.md](../docs/DESIGN.md).

## Scripts

| Command | What it does |
|---|---|
| `npm run dev` | HTTP server that reloads on changes |
| `npm run chat` | Text the service from your terminal (`npm run chat -- +233241234567` for another number) |
| `npm run check-edit -- Kumase Nkran` | Run the editing pipeline on articles in the local wiki, without saving anything |
| `npm run typecheck` | TypeScript check |
| `npm run build` then `npm start` | Production build and run (`NODE_ENV=production`) |

Needs Node.js 22.13 or newer. It uses the built-in `node:sqlite`, so there is nothing native to compile.

## How editing works (design 8.3)

1. The user's text is matched to the page they were sent, sentence by sentence, then word by word.
   Text that doesn't match the open page (for example, copied from another section) is refused.
2. Only **text nodes** of the Parsoid HTML are changed, so references, links and templates stay in place.
   Text produced by a template is locked: changing it is refused, rather than silently lost.
3. Typed `[[links]]` become `<a rel="mw:WikiLink">` elements, and `REF` sources become
   `<sup typeof="mw:Extension/ref">` elements.
4. The result is read back and must equal what the user sent.
5. Parsoid converts it to wikitext, which is then checked:
   - No reference is lost, and deleting a sentence that has a source is refused.
   - The wikitext really changed.
   - The size and the number of changed lines are small.
6. The user sees a short preview and replies YES. The edit is saved with `baserevid`, so edit
   conflicts are detected.

## How new articles are built (design 8.5)

User text is put into HTML as plain text and converted by Parsoid, so anything that looks like
wiki markup (`''`, `{{ }}`, `~~~~`, `<tags>`) is saved as text. Only `[[links]]` are turned into links.

Sources become `<ref>`s, and a references section is added under the heading Twi Wikipedia uses
most ("Beaɛ a menyaa mmoa firiiɛ"). `DONE` checks the length (`NEW_ARTICLE_MIN_WORDS`) and warns
about sentences with no source. `NEW_ARTICLE_PREFIX` (for example `Draft:`) creates pages
outside the main namespace, if the community prefers that.

## Configuration (`.env`)

See [`.env.example`](.env.example) for every setting. The main ones:

| Setting | Meaning |
|---|---|
| `WIKIS` | `code=base URL` pairs, for example `tw=http://localhost:8080` or `tw=https://tw.wikipedia.org/w` |
| `WIKI_BOT_USERNAME`, `WIKI_BOT_PASSWORD` | Bot password used to save edits (local wiki only). Without these, editing is off. |
| `SMS_SENDER`, `SMS_RECEIVER` | `console`, `africastalking` or `arkesel` (send-only) |
| `AT_USERNAME`, `AT_API_KEY`, `AT_SHORTCODE` | Africa's Talking. `AT_USERNAME=sandbox` uses the free sandbox. |
| `INBOUND_WEBHOOK_TOKEN` | If set, `/sms/inbound` requires `?token=` or an `X-Webhook-Token` header |
| `DATA_ENCRYPTION_KEY`, `PHONE_HMAC_KEY` | 32-byte keys (base64) for storing phone numbers |
| `PAGE_MAX_SEGMENTS`, `PAGE_TARGET_CHARS` | Size of one SMS page |

## HTTP endpoints

| Method | Path | What |
|---|---|---|
| GET | `/health` | Status, sending and receiving providers, and wikis |
| POST | `/sms/inbound` | The receiving provider's webhook |
| POST | `/dev/sms` | Development only (off in production): `{"from":"+233...","text":"READ Kumase"}` returns the replies |

## Code layout

```
src/
  server.ts, app.ts, bootstrap.ts, config.ts
  sms/        gateway.ts (SmsSender / SmsReceiver), africastalking.ts, arkesel.ts (send-only), console.ts, segments.ts, index.ts
  commands/   parser.ts, engine.ts (state machine), session.ts (types)
  content/    dom.ts (shared HTML view), clean.ts (Parsoid HTML to sections), links.ts ([[links]] and sources), sentences.ts, paginate.ts
  reconcile/  lcs.ts (diff), applyToHtml.ts (edit text nodes), edit.ts (page edits, ADD), validate.ts (wikitext checks)
  drafts/     draft.ts (new article being written), assemble.ts (to wikitext)
  wiki/       client.ts (Action API and REST, bot login, serial requests, cache)
  db/         schema.ts, index.ts (node:sqlite), repo.ts
  i18n/       en.ts, tw.ts, dag.ts (Twi and Dagbani fall back to English until translated)
  security/   crypto.ts (phone HMAC, AES-256-GCM)
scripts/      chat.ts, check-edit.ts
```

## Notes

- **Privacy:**
  - Phone numbers are stored only as an HMAC (for lookup) and AES-256-GCM ciphertext.
  - `sms_log` records segment counts and encoding, never message text.
- **Arkesel:** the sender uses Arkesel's v2 API, which hasn't been tested yet against a live account.
  Arkesel can't receive messages, so pair it with a receiving provider.
- **SMS encoding:** Twi letters (ɛ, ɔ) force UCS-2 encoding: 70 characters per SMS, or 67 per part
  of a long message. Pages are sized for that.
