#!/usr/bin/env bash
# Onyx — serverdagi kundalik buyruqlar. server-install.sh uni /usr/local/bin/onyx
# qilib bog'laydi. Hammasi root bilan: sudo onyx <buyruq>
#
#   onyx status            — konteynerlar holati va manzil
#   onyx logs [xizmat]     — jurnal (app | db | caddy | cron), Ctrl+C — chiqish
#   onyx update            — yangi versiyani olib qayta ishga tushirish (oldin zaxira)
#   onyx restart           — qayta ishga tushirish
#   onyx backup            — bazaning to'liq zaxirasi → backups/ (14 kun saqlanadi)
#   onyx restore <fayl>    — zaxiradan tiklash (hozirgi baza oldin zaxiralanadi)
#   onyx config            — sozlamalarni tahrirlash va qayta ishga tushirish
#   onyx domain <domen>    — domenni ulash (HTTPS o'zi)
#   onyx photos            — qolgan rasmlarni o'z diskiga ko'chirish
#   onyx owner             — egasining akkauntini yaratish / parolini tiklash
#   onyx telegram          — Telegram botni shu serverga ulash

set -Eeuo pipefail

SELF="$(readlink -f "${BASH_SOURCE[0]}")"
ONYX_DIR="${ONYX_DIR:-$(cd "$(dirname "$SELF")/.." && pwd)}"
ENV_FILE="$ONYX_DIR/.env.production"
KEEP_DAYS="${ONYX_KEEP_DAYS:-14}"

dc() {
  local extra=()
  [ -n "${ONYX_COMPOSE_OVERRIDE:-}" ] && extra=(-f "$ONYX_COMPOSE_OVERRIDE")
  docker compose -f "$ONYX_DIR/docker-compose.prod.yml" "${extra[@]}" --project-directory "$ONYX_DIR" "$@"
}
env_get() { grep -E "^$1=" "$ENV_FILE" 2>/dev/null | tail -n1 | cut -d= -f2- || true; }
env_set() {
  local key="$1" val="$2" tmp
  tmp="$(mktemp)"
  if grep -qE "^${key}=" "$ENV_FILE"; then
    awk -v k="$key" -v v="$val" 'BEGIN{FS=OFS="="} $1==k {print k "=" v; next} {print}' "$ENV_FILE" >"$tmp"
    cat "$tmp" >"$ENV_FILE"
  else
    printf '%s=%s\n' "$key" "$val" >>"$ENV_FILE"
  fi
  rm -f "$tmp"
}
say() { echo "[$(date '+%F %T')] $*"; }

backup() {
  mkdir -p "$ONYX_DIR/backups"
  local f
  f="$ONYX_DIR/backups/onyx-$(date +%F-%H%M).sql.gz"
  dc exec -T db sh -c 'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB"' | gzip >"$f.part"
  # Bo'sh yoki buzuq fayl «zaxira bor» deb aldamasin.
  if [ "$(gzip -cd "$f.part" | head -c 100000 | grep -c 'PostgreSQL database dump')" -lt 1 ]; then
    rm -f "$f.part"
    say "XATO: zaxira bo'sh chiqdi"
    return 1
  fi
  mv "$f.part" "$f"
  chmod 600 "$f"
  find "$ONYX_DIR/backups" -name 'onyx-*.sql.gz' -mtime +"$KEEP_DAYS" -delete
  say "Zaxira: $f ($(du -h "$f" | cut -f1))"
}

cmd="${1:-status}"
shift || true

case "$cmd" in
  status)
    dc ps
    echo
    echo "Manzil: $(env_get APP_BASE_URL)"
    last="$(ls -1t "$ONYX_DIR"/backups/onyx-*.sql.gz 2>/dev/null | head -n1)"
    echo "Oxirgi zaxira: ${last:-hali yo‘q}"
    ;;
  logs)
    dc logs -f --tail=200 "${1:-app}"
    ;;
  update)
    backup
    git -C "$ONYX_DIR" pull --ff-only
    dc up -d --build app cron caddy
    say "Yangilandi: $(git -C "$ONYX_DIR" log -1 --format='%h %s')"
    ;;
  restart)
    dc up -d app cron caddy
    dc restart app
    ;;
  backup)
    backup
    ;;
  restore)
    f="${1:-}"
    [ -f "$f" ] || { echo "Foydalanish: onyx restore $ONYX_DIR/backups/onyx-YYYY-MM-DD-HHMM.sql.gz"; exit 1; }
    read -r -p "Hozirgi baza shu fayl bilan ALMASHADI (oldin zaxira olinadi). Davom etamizmi? [yes/N] " a
    [ "$a" = "yes" ] || { echo "Bekor qilindi."; exit 1; }
    backup
    dc stop app cron
    dc exec -T db sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -v ON_ERROR_STOP=1 -c "DROP SCHEMA public CASCADE; CREATE SCHEMA public;"'
    gzip -cd "$f" | dc exec -T db sh -c 'psql -q -U "$POSTGRES_USER" -d "$POSTGRES_DB" -v ON_ERROR_STOP=1'
    dc up -d app cron
    say "Tiklandi: $f"
    ;;
  config)
    "${EDITOR:-nano}" "$ENV_FILE"
    dc up -d --force-recreate app cron caddy
    ;;
  domain)
    d="$(echo "${1:-}" | sed -E 's#^https?://##; s#/.*$##' | tr 'A-Z' 'a-z')"
    [ -n "$d" ] || { echo "Foydalanish: onyx domain onyx.uz"; exit 1; }
    env_set DOMAIN "$d"
    env_set SITE_ADDRESS "$d"
    env_set APP_BASE_URL "https://$d"
    [ "$(env_get ACME_EMAIL)" = "admin@example.com" ] && env_set ACME_EMAIL "admin@$d"
    dc up -d --force-recreate app caddy
    say "Domen ulandi: https://$d (DNS A-yozuvi shu serverga qaragan bo'lsa, sertifikat 1 daqiqada)"
    "$SELF" telegram || true
    ;;
  photos)
    dc --profile tools run --rm tools npm run -s files:to-local -- --execute
    ;;
  owner)
    read -r -p "Email: " e
    read -r -s -p "Yangi parol (kamida 8 belgi): " p; echo
    read -r -p "Ism [Owner]: " n
    dc --profile tools run --rm -e OWNER_EMAIL="$e" -e OWNER_PASSWORD="$p" -e OWNER_NAME="${n:-Owner}" \
      tools npm run -s seed:owner -- --force
    ;;
  telegram)
    t="$(env_get TELEGRAM_BOT_TOKEN)"; d="$(env_get DOMAIN)"
    [ -n "$t" ] && [ -n "$d" ] || { echo "Telegram tokeni va domen kerak (onyx config / onyx domain)."; exit 1; }
    curl -fsS -m 15 "https://api.telegram.org/bot${t}/setWebhook" \
      --data-urlencode "url=https://${d}/api/telegram/webhook" \
      --data-urlencode "secret_token=$(env_get TELEGRAM_WEBHOOK_SECRET)"
    echo
    ;;
  *)
    sed -n '2,16p' "$SELF" | sed 's/^# \{0,1\}//'
    exit 1
    ;;
esac
