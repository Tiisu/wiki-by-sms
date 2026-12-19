# Wiki by SMS

**Read, edit and create Wikipedia articles using only SMS, with no mobile data and no app.**

Many contributors in Africa own smartphones but can't count on mobile data. In the
African Technical Needs Survey (WikiIndaba Hackathon 2026, 93 responses), **75% said
connectivity or device limits restrict which tools they can use**. Low-connectivity editing
and local language support were the two biggest gaps.

Wiki by SMS turns a short code into a Wikipedia editor:

1. Text `READ Kumase` and the article arrives section by section, in pages of about 50 words.
2. Copy a page, fix it, and send it back with `E` in front. You get a short preview of the change, then reply `YES`.
3. Text `NEW Keta` and write a whole new article: sections, `[[links]]` and sources included.

The server turns those messages into real, clean wiki edits. Your text is applied to the
article through **Parsoid** (the engine behind Wikipedia's visual editor), so links,
references and templates are never broken. The pilot targets **Twi Wikipedia** (Ghana).

## Example

```
you> READ Kwame Nkrumah
     Kwame Nkrumah
     1 Introduction
     2 N'awo mu ne N'adesua
     ...
you> 2
     [Kwame Nkrumah §2 p1/3]
     Wɔwoo Kwame Nkrumah wɔ Nkrɔful wɔ ɛbɔ bosome no da a ɛtɔ so aduonu baako (21) ...
you> E Wɔwoo Kwame Nkrumah wɔ Nkrɔful wɔ [[Gaana|Ghana]] wɔ Ɛbɔ bosome no da ...
     Your edit to Kwame Nkrumah §2:
     - …Nkrɔful wɔ ɛbɔ bosome no da…
     + …Nkrɔful wɔ [[Gaana|Ghana]] wɔ Ɛbɔ bosome no da…
     Reply YES to save, NO to cancel, REF <link> to add a source.
you> REF https://en.wikipedia.org/wiki/Kwame_Nkrumah
you> YES
     Saved! Thank you for improving Twi Wikipedia.
```

## Documentation

| Document | For |
|---|---|
| [User guide](docs/USER_GUIDE.md) | People texting the service: every SMS command, with examples |
| [Setup guide](docs/SETUP.md) | Developers: run the whole system on your computer, step by step |
| [Design document](docs/DESIGN.md) | How it works inside: architecture, algorithms, data model, roadmap |
| [Backend](backend/README.md) | Code layout, configuration and HTTP endpoints |
| [Local wiki](local-wiki/README.md) | The local copy of Twi Wikipedia used for testing |

## Features

- **Reading:** search, section menus, paging (`MORE`, `BACK`, `MENU`), and a strip of special
  letters (ɛ ɔ) sent with each session so users can copy and paste them.
- **Editing (`E`, `ADD`):** your text is matched to the page you received, word by word. Only the
  words you changed are edited. Text produced by templates is protected, and deleting a sentence
  that has a source is refused. Every change is shown for confirmation before saving, and edit
  conflicts are detected.
- **Links and sources:** `[[Title]]` or `[[Title|text]]` makes a link, and `REF <link>` adds a
  `<ref>`. Links to missing articles are flagged.
- **New articles (`NEW`):** a draft built over several messages, with `SECTION`, `REF`, `SHOW`,
  `DONE` and `PUBLISH`. It checks for duplicate titles, minimum length and unsourced sentences.
  Nothing a user types can inject wiki markup.
- **Privacy:** phone numbers are stored only as an HMAC plus AES-256-GCM ciphertext, and message
  text is never logged.

## Stack

- **Backend:** TypeScript, Node.js, Express 5, SQLite (`node:sqlite`), linkedom, zod
- **Wiki:** MediaWiki 1.47 with Parsoid (REST API) and the Action API
- **SMS:** Africa's Talking (two-way; the sandbox has a free web phone simulator) and Arkesel (send-only)
- **Testing wiki:** a local copy of Twi Wikipedia in Docker

## Status

This is a working prototype, shown at the WikiIndaba Hackathon 2026.

- **Done:** reading, editing, links and sources, and new articles, all over SMS through the
  Africa's Talking sandbox, tested against a local copy of Twi Wikipedia.
- **Next:**
  - **OAuth**, so each person edits under their own Wikimedia account. Today a shared bot
    account is used, so the tool must not be pointed at a live wiki yet.
  - Twi and Dagbani interface translations.
  - A USSD menu.
  - A pilot with Wikimedia Ghana.

## License

The code is under the [MIT License](LICENSE). Wikipedia content handled by the service remains
under [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/).
