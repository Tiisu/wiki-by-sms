# Setup guide

This guide runs the whole system on your computer:
- **A local copy of Twi Wikipedia**, so you can edit freely without touching the real wiki.
- **The Wiki by SMS backend.**
- **Two-way SMS** through the free Africa's Talking sandbox, using its web phone simulator.

It takes about an hour, most of it waiting for the Wikipedia import.

## What you need

| Tool | Version | Get it |
|---|---|---|
| Git | any | https://git-scm.com |
| Node.js | 22.13 or newer | https://nodejs.org |
| Docker Desktop | any recent | https://www.docker.com/products/docker-desktop |
| cloudflared (for SMS only) | any | https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/downloads/ (Windows: `winget install Cloudflare.cloudflared`) |

**On Windows**, run the commands in **Git Bash**, which comes with Git. You also need about 3 GB
of free disk space.

## Step 1: Get the code

```sh
git clone https://github.com/Tiisu/wiki-by-sms.git
cd wiki-by-sms
```

## Step 2: Start the local Twi Wikipedia

Make sure Docker Desktop is running, then:

```sh
cd local-wiki
./scripts/setup.sh
```

The script does all of this:
1. Starts MediaWiki 1.47 in Docker at http://localhost:8080.
2. Installs it with SQLite and Twi as the content language. A random admin password is saved
   in `local-wiki/config/admin-password.txt`.
3. Downloads the latest Twi Wikipedia dump from dumps.wikimedia.org and imports it.
   **This takes 30 to 40 minutes.**
4. Creates the `SmsBot` account and a bot password for the backend.

At the end it prints three lines to copy into the backend's settings, for example:

```
WIKIS=tw=http://localhost:8080
WIKI_BOT_USERNAME=SmsBot@sms
WIKI_BOT_PASSWORD=abc123...
```

When it finishes, open http://localhost:8080/index.php?title=Kumase to check the wiki works.

- **For a quick start with an empty wiki,** run `./scripts/setup.sh --no-import`.
- **If port 8080 is taken,** run `WIKI_PORT=8081 ./scripts/setup.sh`, and use that port in `WIKIS`.
- **Day to day,** `docker compose stop` and `docker compose up -d` stop and start the wiki. Your
  data is kept.

## Step 3: Configure the backend

```sh
cd ../backend
npm install
cp .env.example .env
```

Generate the two security keys:

```sh
node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
```

Open `backend/.env` in a text editor and set:

```
DATA_ENCRYPTION_KEY=<first key>
PHONE_HMAC_KEY=<second key>
WIKIS=tw=http://localhost:8080
WIKI_BOT_USERNAME=SmsBot@sms
WIKI_BOT_PASSWORD=<the bot password printed in step 2>
```

## Step 4: Try it in the terminal (no SMS needed)

```sh
npm run chat
```

You can now type as if you were texting the service:

```
you> JOIN
you> READ Kumase
you> 2
you> MORE
```

The replies show how many SMS parts each message would use. Press Ctrl+C to quit.

To run the HTTP server instead:

```sh
npm run dev
```

It listens on http://localhost:3000 (change it with `PORT` in `.env`). You can send a message
without SMS:

```sh
curl -X POST http://localhost:3000/dev/sms -H "content-type: application/json" \
  -d '{"from":"+233200000001","text":"JOIN"}'
```

## Step 5: Connect real two-way SMS (Africa's Talking sandbox)

The sandbox is free and sends no real SMS. You text from a web phone simulator, and the replies
appear on its screen.

1. **Create an account** at https://africastalking.com and open the **Sandbox** app.
2. **Get an API key:** in the sandbox, go to **Settings > API Key** and generate one. New keys
   can take a few minutes to start working.
3. **Create a short code:** go to **SMS > Shortcodes** and create one, for example `12345`.
4. **Pick a webhook token:** any random string, for example from
   `node -e "console.log(require('crypto').randomBytes(16).toString('hex'))"`.
5. **Update `backend/.env`:**
   ```
   SMS_SENDER=africastalking
   SMS_RECEIVER=africastalking
   AT_USERNAME=sandbox
   AT_API_KEY=<your sandbox API key>
   AT_SHORTCODE=12345
   INBOUND_WEBHOOK_TOKEN=<your token>
   ```
6. **Start the server:** `npm run dev`
7. **Open a tunnel** in a second terminal, because Africa's Talking can't reach `localhost`:
   ```sh
   cloudflared tunnel --url http://localhost:3000
   ```
   It prints an address such as `https://random-words.trycloudflare.com`.
8. **Set the callback:** in the sandbox, go to **SMS > Callback URLs > Incoming Messages** and enter:
   ```
   https://random-words.trycloudflare.com/sms/inbound?token=<your token>
   ```
9. **Text it:** click **Launch Simulator** in the sandbox. Enter a phone number, open
   **Messages**, and send `JOIN` to your short code. Then try `READ Kumase`.

The trycloudflare address changes every time cloudflared restarts. When it does, update the
callback URL in step 8.

To check that everything is connected, open `https://<tunnel>/health`. It should show
`"sender":"africastalking-sandbox"`.

## Step 6: Try editing and new articles

In the simulator (or `npm run chat`), follow the [user guide](USER_GUIDE.md). A good first try:

```
READ Kwame Nkrumah
2
E <copy the page text, change a word, and paste it here>
REF https://en.wikipedia.org/wiki/Kwame_Nkrumah
YES
```

Then open http://localhost:8080/index.php?title=Kwame_Nkrumah&diff=cur to see the saved change.

## Running in production

```sh
cd backend
npm run build
NODE_ENV=production npm start
```

- The `/dev/sms` endpoint is off when `NODE_ENV=production`.
- Set `INBOUND_WEBHOOK_TOKEN`, so only your SMS provider can post messages.
- Keep `DATA_ENCRYPTION_KEY` and `PHONE_HMAC_KEY` safe. Losing them makes stored phone numbers unreadable.

> **Don't point this at a live Wikipedia yet.** Edits are made with one shared bot account. Real
> use needs OAuth, so each person edits under their own Wikimedia account (on the roadmap in
> [DESIGN.md](DESIGN.md)). Live wikis also need a `USER_AGENT` with a contact page, following the
> Wikimedia User-Agent policy.

## Troubleshooting

| Problem | Fix |
|---|---|
| `setup.sh` fails with a path error on Windows | Run it in Git Bash, not PowerShell or cmd. |
| Port 8080 or 3000 already in use | Use `WIKI_PORT=8081 ./scripts/setup.sh` for the wiki, or `PORT=3001` in `.env` for the backend. |
| `Editing is not available on this server yet.` | `WIKI_BOT_USERNAME` and `WIKI_BOT_PASSWORD` are missing from `.env`. Restart the server after adding them. |
| No reply in the simulator | Check the server log for `POST /sms/inbound (via tunnel)`. If it's missing, the callback URL is wrong or the tunnel restarted. |
| `Africa's Talking send failed: HTTP 401` | Wrong API key, or a new key that isn't active yet. Wait a few minutes and try again. |
| Log says `/sms/inbound refused: missing or wrong token` | The `?token=` in the callback URL doesn't match `INBOUND_WEBHOOK_TOKEN`. |
| `That text does not match the page you have open` | Open the section first (`READ …`, then the number), then send `E` with that page's text. |
