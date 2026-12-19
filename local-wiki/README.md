# Local Twi Wikipedia

A copy of Twi Wikipedia running on your computer, so Wiki by SMS can read and edit articles
without touching the real wiki.

- **MediaWiki:** 1.47.1 in Docker, with Twi (`tw`) as the content language and SQLite storage (no database container).
- **Content:** the latest `twwiki-latest-pages-articles` dump from dumps.wikimedia.org,
  about 4,800 articles plus their templates, modules and categories.
- **Extensions:** Cite, ParserFunctions, Scribunto (Lua), TemplateStyles, TemplateData,
  TextExtracts and VisualEditor. VisualEditor provides the Parsoid REST API.

## Set up

```sh
./scripts/setup.sh              # install, import the Twi dump (30-40 min), create the bot account
./scripts/setup.sh --no-import  # the same, but an empty wiki (quick)
WIKI_PORT=8081 ./scripts/setup.sh   # if port 8080 is taken
```

On Windows, run it in **Git Bash**. The script can be run again safely, because it skips steps
that are already done. At the end it prints the lines to add to `backend/.env`.

The script creates these files, which are not committed:

| File | Contents |
|---|---|
| `config/LocalSettings.php` | The generated MediaWiki configuration, with the contents of `config/LocalSettings.extra.php` added at the end |
| `config/admin-password.txt` | The random password for the `Admin` account |
| `config/botpassword.txt` | The `SmsBot@sms` bot password used by the backend |
| `dumps/*.xml.bz2` | The downloaded Wikipedia dump |

## Start and stop

```sh
docker compose up -d      # start: http://localhost:8080
docker compose stop       # stop (data is kept)
docker compose down -v    # delete everything, including the imported wiki and config/LocalSettings.php's database
```

After a full reset (`down -v`), delete `config/LocalSettings.php` and `config/botpassword.txt`,
then run `./scripts/setup.sh` again.

`config/LocalSettings.php` is copied into the container each time it starts. After editing it,
run `docker compose restart`. It is copied rather than mounted because PHP can't read some files
through a Windows folder mount.

## Endpoints the backend uses

Paths here have no `/w/` prefix, unlike on Wikipedia.

| What | Local | Real wiki |
|---|---|---|
| Action API | `http://localhost:8080/api.php` | `https://tw.wikipedia.org/w/api.php` |
| REST (Parsoid HTML) | `http://localhost:8080/rest.php/v1/page/{title}/with_html` | `https://tw.wikipedia.org/w/rest.php/v1/...` |
| HTML to wikitext | `POST /rest.php/v1/transform/html/to/wikitext/{title}/{revid}` | same |

In `backend/.env`, set `WIKIS=tw=http://localhost:8080`. On real Wikipedia it would be
`tw=https://tw.wikipedia.org/w`.

## Notes

- Images aren't imported, so image links show as red links. That doesn't matter for SMS, which
  is text only.
- Another language works the same way: `WIKI_LANG=dag ./scripts/setup.sh` sets up Dagbani
  Wikipedia (use a separate copy of this folder for it).
