#!/usr/bin/env bash
# Set up a local copy of Twi Wikipedia for Wiki by SMS.
#   ./scripts/setup.sh            install, import the Twi dump, create the bot account
#   ./scripts/setup.sh --no-import   install and create the bot account only (an empty wiki)
# Re-running is safe: finished steps are skipped.
set -euo pipefail
export MSYS_NO_PATHCONV=1   # Git Bash on Windows: don't rewrite /var/... paths

cd "$(dirname "$0")/.."
PORT="${WIKI_PORT:-8080}"
WIKI_LANG="${WIKI_LANG:-tw}"
DUMP="dumps/${WIKI_LANG}wiki-latest-pages-articles.xml.bz2"
IMPORT=1
[ "${1:-}" = "--no-import" ] && IMPORT=0

mw() { docker compose exec -T -u www-data mediawiki "$@"; }
php_run() { mw php maintenance/run.php "$@"; }
random() { local s; s=$(head -c 400 /dev/urandom | LC_ALL=C tr -dc 'a-zA-Z0-9'); echo "${s:0:${1:-20}}"; }

echo "==> Starting MediaWiki on http://localhost:$PORT"
docker compose up -d
for _ in $(seq 1 60); do
  curl -s -o /dev/null "http://localhost:$PORT/" && break
  sleep 2
done

if [ ! -f config/LocalSettings.php ]; then
  ADMIN_PASS="${ADMIN_PASS:-$(random 16)}"
  echo "==> Installing MediaWiki (SQLite, language: $WIKI_LANG)"
  php_run install --dbtype=sqlite --dbpath=/var/www/data --dbname="${WIKI_LANG}wiki" \
    --server="http://localhost:$PORT" --scriptpath="" --lang="$WIKI_LANG" \
    --pass="$ADMIN_PASS" --confpath=/tmp "Local ${WIKI_LANG} Wikipedia" Admin
  docker compose exec -T mediawiki cat /tmp/LocalSettings.php > config/LocalSettings.php
  cat config/LocalSettings.extra.php >> config/LocalSettings.php
  docker compose restart
  sleep 5
  printf 'Admin\t%s\n' "$ADMIN_PASS" > config/admin-password.txt
  echo "    Admin password saved in config/admin-password.txt"
fi

if [ "$IMPORT" = 1 ]; then
  if [ ! -f "$DUMP" ]; then
    echo "==> Downloading the ${WIKI_LANG} Wikipedia dump"
    mkdir -p dumps
    curl -L --fail -o "$DUMP" "https://dumps.wikimedia.org/${WIKI_LANG}wiki/latest/${WIKI_LANG}wiki-latest-pages-articles.xml.bz2"
  fi
  PAGES=$(curl -s "http://localhost:$PORT/api.php?action=query&meta=siteinfo&siprop=statistics&format=json" | grep -o '"pages":[0-9]*' | cut -d: -f2)
  if [ "${PAGES:-0}" -lt 100 ]; then
    echo "==> Importing the dump (this takes 30-40 minutes)"
    mw sh -c "bzip2 -dc /dumps/$(basename "$DUMP") > /var/www/data/import.xml && php maintenance/run.php importDump --quiet /var/www/data/import.xml && rm /var/www/data/import.xml"
    php_run rebuildrecentchanges
    php_run initSiteStats --update
    php_run rebuildtextindex
  else
    echo "==> Content already imported ($PAGES pages), skipping"
  fi
fi

if [ ! -f config/botpassword.txt ]; then
  echo "==> Creating the SmsBot account and its bot password"
  php_run createAndPromote --bot SmsBot "$(random 20)" || true
  BOT_OUT=$(php_run createBotPassword --appid sms --grants basic,editpage,createeditmovepage,highvolume SmsBot)
  BOT_PASS=$(echo "$BOT_OUT" | grep -oE '[a-z0-9]{32}' | tail -1)
  if [ -z "$BOT_PASS" ]; then
    echo "Could not read the bot password from:"; echo "$BOT_OUT"; exit 1
  fi
  printf 'lgname=SmsBot@sms\nlgpassword=%s\n' "$BOT_PASS" > config/botpassword.txt
fi

BOT_PASS=$(grep lgpassword config/botpassword.txt | cut -d= -f2)
cat <<MSG

Done. The wiki is at http://localhost:$PORT

Add these lines to backend/.env:
  WIKIS=$WIKI_LANG=http://localhost:$PORT
  WIKI_BOT_USERNAME=SmsBot@sms
  WIKI_BOT_PASSWORD=$BOT_PASS
MSG
