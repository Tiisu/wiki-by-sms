# User guide

Wiki by SMS lets you read, fix and write Wikipedia articles by text message. You don't need
mobile data or an app: any phone that can send SMS works.

Send every command as a text message to the service's short code. Commands are not case
sensitive: `read`, `READ` and `Read` all work.

## Getting started

| Send | What happens |
|---|---|
| `JOIN` | Sign up. You get a welcome message and the special letters for copying (ɛ Ɛ ɔ Ɔ). |
| `HELP` | A list of commands. |
| `STOP` | No more messages. Send `JOIN` to start again. |

## Reading an article

| Send | What happens |
|---|---|
| `READ Kumase` | Opens the article, or lists matching articles to choose from. |
| `2` | Chooses item 2 from a list, such as a search result or a section. |
| `MORE` | The next page of the section. |
| `BACK` | The previous page. |
| `MENU` | The list of sections again. |
| `CHARS` | The special letters again, to copy and paste. |
| `LANG` | Switch to another language wiki. |

Each page starts with a header such as `[Kumase §2 p1/4]`: section 2, page 1 of 4.

## Fixing an article (E)

You can only edit **the page you last received**. Open it first, then send your changes.

1. Open the page: `READ Kumase`, then `2` (the section number).
2. Copy the page text and change what you want: fix a word, add a sentence, or remove one.
3. Send it back with `E` and a space in front:
   ```
   E Kumase abakɔsɛm firi Asantehene Nana Osei Tutu ...
   ```
   You can paste the whole SMS, header and footer included. They are removed automatically.
4. You get a preview of only what changed:
   ```
   Your edit to Kumase §2:
   - …firi Asantehene Nana…
   + …firi [[Asantehene]] Nana…
   Reply YES to save, NO to cancel, REF <link> to add a source.
   ```
5. Reply `YES` to save, or `NO` to cancel. **Nothing changes on Wikipedia until you reply YES.**

To edit another page of the open section, send `E 2.3 <text>`: section 2, page 3.

If you send any other command instead of YES or NO, the edit is cancelled. An unanswered
preview expires after 30 minutes.

## Adding a paragraph (ADD)

```
ADD Kumase yɛ kuro a ɛbɛn Nkran.
```
This adds a new paragraph at the end of the open section. To add to section 3 instead, send
`ADD 3 <text>`. You get a preview, then reply `YES`.

## Links and sources

- **Link:** put two square brackets around a word: `[[Kumase]]`. To show different text, use
  `[[Kumase|the city]]`. If no article exists for the link yet, the preview tells you.
- **Source:** after the preview of an `E` or `ADD`, send `REF` and a link or a book:
  ```
  REF https://en.wikipedia.org/wiki/Kumasi
  ```
  The source is attached to the sentence you changed, and you get the preview again. Then reply
  `YES`. Send `REF` more than once to add several sources.

Send `REF` as **its own message**. Don't put it inside the `E` text, or it will be added to the
article as words.

## Writing a new article (NEW)

| Send | What happens |
|---|---|
| `NEW Keta` | Starts a draft. If the title already exists, you are told. Similar titles are shown so you don't write a duplicate. |
| *any text* | Added to the draft. Messages are joined together, and a blank line starts a new paragraph. |
| `SECTION Abrabɔ` | Starts a new section with that heading. |
| `REF <link>` | Adds a source to the last sentence you sent. |
| `SHOW` | Shows the draft so far. |
| `DONE` | Checks the draft (length, sources) and asks you to confirm. |
| `PUBLISH` | Creates the article. |
| `LATER` | Pauses the draft so you can read other articles. `SHOW` continues it. Drafts are kept for 14 days. |
| `CANCEL` | Asks first, then deletes the draft if you send `CANCEL` again. |

While you are writing, every message that isn't one of these commands is added as article text.

A new article needs at least 30 words, and it should have sources. `DONE` warns you about
sentences with no source.

## Tips

- Long messages are fine. Your phone splits them, and the service joins them back together.
- Letters like ɛ and ɔ are sent to you so you can copy them if your keyboard doesn't have them.
- If an edit is refused, the reply says why. For example, some text comes from a template and
  can't be edited by SMS.
