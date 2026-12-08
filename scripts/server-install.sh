#!/usr/bin/env bash
# Onyx — serverga BITTA BUYRUQ bilan o'rnatish (Ubuntu 22.04/24.04, Debian 12).
#
#   curl -fsSL https://raw.githubusercontent.com/abubakr11223/onyx-sklad-app/main/scripts/server-install.sh -o onyx-install.sh
#   sudo bash onyx-install.sh
#
# Nima qiladi (hammasi o'zi, savollar — faqat kerakli joyda):
#   1. Docker, git va boshqa kerakli dasturlarni o'rnatadi (bor bo'lsa — tegmaydi).
#   2. Xotira kam bo'lsa (< 3 GB) swap qo'shadi — aks holda build yiqiladi.
#   3. Kodni /opt/onyx ga oladi (bor bo'lsa — yangilaydi).
#   4. .env.production yaratadi: barcha maxfiy kalitlar avtomatik, tasodifiy.
#   5. Domen berilsa — HTTPS (Let's Encrypt) o'zi; berilmasa — http://<IP>.
#   6. Neon (eski baza) manzili berilsa — butun bazani ko'chiradi va jadval
#      bo'yicha qator sonlarini solishtiradi (bitta ham yo'qolmasin).
#   7. Ilovani ishga tushiradi, rasmlarni o'z diskiga ko'chiradi.
#   8. Kunlik zaxira (pg_dump, 14 kun saqlanadi) va `onyx` buyrug'ini qo'yadi.
#
# QAYTA YURGIZISH XAVFSIZ: mavjud .env.production va baza saqlanadi. Ma'lumoti
# bor bazaga import QILINMAYDI (ONYX_FORCE_IMPORT=1 bermasangiz) — va baribir
# oldin zaxira olinadi.
#
# Savolsiz (avtomatik) rejim — o'zgaruvchilar bilan:
#   sudo DOMAIN=onyx.uz ACME_EMAIL=me@gmail.com \
#        IMPORT_DATABASE_URL='postgresql://…neon.tech/neondb?sslmode=require' \
#        TELEGRAM_BOT_TOKEN=… ONYX_YES=1 bash onyx-install.sh

set -Eeuo pipefail

ONYX_DIR="${ONYX_DIR:-/opt/onyx}"
ONYX_REPO="${ONYX_REPO:-https://github.com/abubakr11223/onyx-sklad-app.git}"
ONYX_BRANCH="${ONYX_BRANCH:-main}"
ONYX_YES="${ONYX_YES:-0}"
COMPOSE_FILE_NAME="docker-compose.prod.yml"

# ─────────────────────────────── yordamchilar ───────────────────────────────
c_ok=$'\033[32m'; c_warn=$'\033[33m'; c_err=$'\033[31m'; c_b=$'\033[1m'; c_0=$'\033[0m'
step() { echo; echo "${c_b}▶ $*${c_0}"; }
ok()   { echo "  ${c_ok}✓${c_0} $*"; }
warn() { echo "  ${c_warn}!${c_0} $*"; }
die()  { echo; echo "${c_err}✗ $*${c_0}" >&2; exit 1; }
trap 'die "Xato ${LINENO}-qatorda. Yuqoridagi xabarni o'"'"'qing va skriptni qayta yurgizing — u xavfsiz."' ERR

interactive() { [ "$ONYX_YES" != "1" ] && { [ -t 0 ] || [ -r /dev/tty ]; }; }

# ask VAR "Savol" "default" — VAR allaqachon berilgan bo'lsa so'ramaydi.
ask() {
  local var="$1" q="$2" def="${3:-}" ans=""
  if [ -n "${!var:-}" ]; then return 0; fi
  if interactive; then
    if [ -n "$def" ]; then read -r -p "  $q [$def]: " ans </dev/tty || true
    else read -r -p "  $q: " ans </dev/tty || true; fi
  fi
  printf -v "$var" '%s' "${ans:-$def}"
}

ask_secret() {
  local var="$1" q="$2" ans=""
  if [ -n "${!var:-}" ]; then return 0; fi
  if interactive; then read -r -s -p "  $q: " ans </dev/tty || true; echo; fi
  printf -v "$var" '%s' "$ans"
}

rand_hex() { openssl rand -hex "$1"; }

# ONYX_COMPOSE_OVERRIDE — qo'shimcha compose fayli (masalan, maxsus tarmoq/proxy). Ixtiyoriy.
dc() {
  local extra=()
  [ -n "${ONYX_COMPOSE_OVERRIDE:-}" ] && extra=(-f "$ONYX_COMPOSE_OVERRIDE")
  docker compose -f "$ONYX_DIR/$COMPOSE_FILE_NAME" "${extra[@]}" --project-directory "$ONYX_DIR" "$@"
}

env_get() { grep -E "^$1=" "$ONYX_DIR/.env.production" 2>/dev/null | tail -n1 | cut -d= -f2- || true; }

env_set() {
  local key="$1" val="$2" f="$ONYX_DIR/.env.production"
  if grep -qE "^${key}=" "$f"; then
    local tmp; tmp="$(mktemp)"
    awk -v k="$key" -v v="$val" 'BEGIN{FS=OFS="="} $1==k {print k "=" v; next} {print}' "$f" >"$tmp"
    cat "$tmp" >"$f"; rm -f "$tmp"
  else
    printf '%s=%s\n' "$key" "$val" >>"$f"
  fi
}

db_sql() { # db_sql "SQL" — ichki bazada, natija toza matn
  dc exec -T db sh -c 'psql -X -At -U "$POSTGRES_USER" -d "$POSTGRES_DB" -v ON_ERROR_STOP=1' <<<"$1"
}

# Jadval → qator soni (public sxema). Natija: "jadval|son" qatorlari.
COUNT_SQL="SELECT table_name || '|' || (xpath('/row/c/text()', query_to_xml(format('SELECT count(*) AS c FROM public.%I', table_name), false, true, '')))[1]::text FROM information_schema.tables WHERE table_schema='public' AND table_type='BASE TABLE' ORDER BY 1;"

# ─────────────────────────────── 0. tekshiruv ───────────────────────────────
[ "$(id -u)" -eq 0 ] || die "Root huquqi kerak: sudo bash $0"

echo "${c_b}Onyx — serverga o'rnatish${c_0}  (papka: $ONYX_DIR)"

# ─────────────────────────────── 1. dasturlar ───────────────────────────────
step "1/8 Kerakli dasturlar"
if command -v apt-get >/dev/null 2>&1; then
  missing=()
  for p in git curl openssl ca-certificates; do
    dpkg -s "$p" >/dev/null 2>&1 || missing+=("$p")
  done
  if [ "${#missing[@]}" -gt 0 ]; then
    DEBIAN_FRONTEND=noninteractive apt-get update -qq
    DEBIAN_FRONTEND=noninteractive apt-get install -y -qq "${missing[@]}" >/dev/null
  fi
fi
command -v git >/dev/null || die "git o'rnatilmadi."
if ! command -v docker >/dev/null 2>&1; then
  [ "${ONYX_SKIP_DOCKER_INSTALL:-0}" = "1" ] && die "Docker yo'q."
  echo "  Docker o'rnatilmoqda (1–2 daqiqa)…"
  curl -fsSL https://get.docker.com | sh >/dev/null
fi
docker compose version >/dev/null 2>&1 || die "docker compose plagini topilmadi."
ok "Docker $(docker --version | awk '{print $3}' | tr -d ,)"

# ─────────────────────────────── 2. swap ───────────────────────────────
step "2/8 Xotira"
mem_mb=$(awk '/MemTotal/ {print int($2/1024)}' /proc/meminfo)
swap_mb=$(awk '/SwapTotal/ {print int($2/1024)}' /proc/meminfo)
if [ "$mem_mb" -lt 3000 ] && [ "$swap_mb" -lt 1500 ] && [ "${ONYX_SKIP_SWAP:-0}" != "1" ]; then
  if [ ! -f /swapfile ]; then
    fallocate -l 2G /swapfile 2>/dev/null || dd if=/dev/zero of=/swapfile bs=1M count=2048 status=none
    chmod 600 /swapfile && mkswap /swapfile >/dev/null
  fi
  swapon /swapfile 2>/dev/null || true
  grep -q '^/swapfile' /etc/fstab || echo '/swapfile none swap sw 0 0' >>/etc/fstab
  ok "RAM ${mem_mb} MB — 2 GB swap qo'shildi (build yiqilmasin)"
else
  ok "RAM ${mem_mb} MB, swap ${swap_mb} MB — yetarli"
fi

# ─────────────────────────────── 3. kod ───────────────────────────────
step "3/8 Ilova kodi"
if [ "${ONYX_SKIP_CLONE:-0}" = "1" ]; then
  ok "Kod: $ONYX_DIR (yuklab olish o'tkazib yuborildi)"
elif [ -d "$ONYX_DIR/.git" ]; then
  git -C "$ONYX_DIR" fetch -q origin "$ONYX_BRANCH"
  git -C "$ONYX_DIR" checkout -q "$ONYX_BRANCH"
  git -C "$ONYX_DIR" merge -q --ff-only "origin/$ONYX_BRANCH"
  ok "Yangilandi: $(git -C "$ONYX_DIR" log -1 --format='%h %s' | cut -c1-70)"
else
  git clone -q --depth 50 -b "$ONYX_BRANCH" "$ONYX_REPO" "$ONYX_DIR"
  ok "Yuklab olindi: $ONYX_DIR"
fi
[ -f "$ONYX_DIR/$COMPOSE_FILE_NAME" ] || die "$ONYX_DIR ichida $COMPOSE_FILE_NAME yo'q."
mkdir -p "$ONYX_DIR/backups"
chmod 700 "$ONYX_DIR/backups"

# ─────────────────────────────── 4. sozlamalar ───────────────────────────────
step "4/8 Sozlamalar (.env.production)"
ENV_FILE="$ONYX_DIR/.env.production"
if [ -f "$ENV_FILE" ]; then
  ok "Mavjud sozlamalar saqlandi (kalitlar o'zgarmaydi)"
  # Eski fayllarda bo'lmagan, lekin endi majburiy qatorlar:
  [ -n "$(env_get DATABASE_URL_UNPOOLED)" ] || env_set DATABASE_URL_UNPOOLED "$(env_get DATABASE_URL)"
  [ -n "$(env_get SITE_ADDRESS)" ] || {
    d="$(env_get DOMAIN)"; env_set SITE_ADDRESS "${d:-:80}"; }
  [ -n "$(env_get ACME_EMAIL)" ] || env_set ACME_EMAIL "admin@example.com"
else
  echo "  Domen bo'lsa yozing (masalan onyx.uz). Domen yo'q bo'lsa — Enter (IP orqali ishlaydi)."
  ask DOMAIN "Domen" ""
  DOMAIN="$(echo "${DOMAIN:-}" | sed -E 's#^https?://##; s#/.*$##' | tr 'A-Z' 'a-z')"
  if [ -n "$DOMAIN" ]; then
    ask ACME_EMAIL "Email (HTTPS sertifikati ogohlantirishlari uchun)" "admin@$DOMAIN"
  fi
  echo "  Telegram bot (ixtiyoriy — keyin ham qo'shsa bo'ladi: onyx config)."
  ask TELEGRAM_BOT_TOKEN "Telegram bot tokeni (Enter — o'tkazish)" ""
  if [ -n "${TELEGRAM_BOT_TOKEN:-}" ]; then
    ask TELEGRAM_BOT_USERNAME "Bot useri (@'siz)" ""
  fi
  ask ANTHROPIC_API_KEY "Anthropic API kaliti — AI qidiruv uchun (Enter — o'tkazish)" ""

  db_pass="$(rand_hex 16)"
  db_url="postgresql://onyx:${db_pass}@db:5432/onyx?schema=public"
  if [ -n "$DOMAIN" ]; then site="$DOMAIN"; base="https://$DOMAIN"; else
    site=":80"
    ip="$(curl -fsS -m 5 https://api.ipify.org 2>/dev/null || hostname -I | awk '{print $1}')"
    base="http://${ip}"
  fi
  umask 077
  cat >"$ENV_FILE" <<EOF
# Onyx — server sozlamalari. scripts/server-install.sh yaratgan: $(date -u +%F)
# ⚠️ MAXFIY. Hech kimga yubormang, git'ga qo'shmang. Nusxasini xavfsiz joyda saqlang.
DOMAIN=${DOMAIN}
SITE_ADDRESS=${site}
ACME_EMAIL=${ACME_EMAIL:-admin@example.com}
POSTGRES_USER=onyx
POSTGRES_PASSWORD=${db_pass}
POSTGRES_DB=onyx
DATABASE_URL=${db_url}
DATABASE_URL_UNPOOLED=${db_url}
APP_PASSWORD=$(rand_hex 12)
AUTH_COOKIE_SECRET=$(rand_hex 32)
APP_BASE_URL=${base}
TELEGRAM_BOT_TOKEN=${TELEGRAM_BOT_TOKEN:-}
TELEGRAM_WEBHOOK_SECRET=$(rand_hex 24)
TELEGRAM_BOT_USERNAME=${TELEGRAM_BOT_USERNAME:-}
NEXT_PUBLIC_TELEGRAM_BOT_USERNAME=${TELEGRAM_BOT_USERNAME:-}
PHOTO_STORAGE=local
PHOTO_STORAGE_DIR=/data/photos
CRON_SECRET=$(rand_hex 32)
EXPORT_SECRET=$(rand_hex 32)
BACKUP_ENCRYPTION_KEY=$(rand_hex 32)
ANTHROPIC_API_KEY=${ANTHROPIC_API_KEY:-}
TZ=Asia/Tashkent
EOF
  umask 022
  ok "Yaratildi. Barcha kalitlar tasodifiy. Manzil: $base"
fi
chmod 600 "$ENV_FILE"

# ─────────────────────────────── 5. baza ───────────────────────────────
step "5/8 Baza"
dc up -d db >/dev/null
for i in $(seq 1 60); do
  if dc exec -T db sh -c 'pg_isready -q -U "$POSTGRES_USER" -d "$POSTGRES_DB"' 2>/dev/null; then break; fi
  sleep 2
  [ "$i" -eq 60 ] && die "Baza 2 daqiqada ko'tarilmadi: onyx logs db"
done
ok "Postgres ishlayapti"

users_now="$(db_sql 'SELECT CASE WHEN to_regclass('"'"'public."User"'"'"') IS NULL THEN 0 ELSE (SELECT count(*) FROM "User") END;' 2>/dev/null || echo 0)"

echo "  Eski bazadan (Neon) ko'chirish kerakmi? Neon Console → Connect → manzilni nusxalang."
echo "  Kerak bo'lmasa (yangi, bo'sh o'rnatish) — Enter."
if [ "$users_now" -gt 0 ] && [ "${ONYX_FORCE_IMPORT:-0}" != "1" ]; then
  ok "Bazada allaqachon ma'lumot bor ($users_now foydalanuvchi) — import o'tkazib yuborildi"
  IMPORT_DATABASE_URL=""
else
  ask_secret IMPORT_DATABASE_URL "Neon manzili (postgresql://…, ekranda ko'rinmaydi)"
fi

IMPORTED=0
if [ -n "${IMPORT_DATABASE_URL:-}" ]; then
  # Neon pooler (pgbouncer) orqali pg_dump ishlamaydi — to'g'ridan-to'g'ri hostga.
  src_url="$(echo "$IMPORT_DATABASE_URL" | sed -E 's#-pooler\.#.#')"
  stamp="$(date -u +%Y%m%d-%H%M%S)"
  if [ "$users_now" -gt 0 ]; then
    dc exec -T db sh -c 'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB"' | gzip >"$ONYX_DIR/backups/before-import-$stamp.sql.gz"
    warn "Mavjud baza zaxiralandi: backups/before-import-$stamp.sql.gz"
  fi
  echo "  Neon'dan yuklab olinmoqda…"
  dump="$ONYX_DIR/backups/neon-$stamp.dump"
  dc exec -T -e SRC="$src_url" db sh -c 'pg_dump --no-owner --no-privileges -Fc "$SRC"' >"$dump" \
    || die "Neon'dan o'qib bo'lmadi. Manzilni tekshiring (parol bilan, sslmode=require)."
  [ -s "$dump" ] || die "Neon'dan bo'sh fayl keldi."
  ok "Yuklab olindi: $(du -h "$dump" | cut -f1)"

  dc stop app cron >/dev/null 2>&1 || true
  db_sql 'DROP SCHEMA IF EXISTS public CASCADE; CREATE SCHEMA public;' >/dev/null
  # Xatolar (masalan Neon'ning o'ziga xos ruxsatlari) to'xtatmaydi — natija
  # pastda jadval-baJadval qator soni bilan TEKSHIRILADI, bu yagona mezon.
  dc exec -T db sh -c 'pg_restore --no-owner --no-privileges -U "$POSTGRES_USER" -d "$POSTGRES_DB"' \
    <"$dump" 2>"$ONYX_DIR/backups/neon-$stamp.restore.log" || true

  src_counts="$(dc exec -T -e SRC="$src_url" db sh -c 'psql -X -At "$SRC"' <<<"$COUNT_SQL")"
  dst_counts="$(db_sql "$COUNT_SQL")"
  if [ "$src_counts" != "$dst_counts" ]; then
    echo "$src_counts" >"$ONYX_DIR/backups/neon-$stamp.src.txt"
    echo "$dst_counts" >"$ONYX_DIR/backups/neon-$stamp.dst.txt"
    diff "$ONYX_DIR/backups/neon-$stamp.src.txt" "$ONYX_DIR/backups/neon-$stamp.dst.txt" | head -20 || true
    die "Qator sonlari mos kelmadi — ilova ishga tushirilmadi. Jurnal: backups/neon-$stamp.restore.log"
  fi
  total="$(echo "$dst_counts" | awk -F'|' '{s+=$2} END {print s+0}')"
  ok "Baza ko'chirildi: $(echo "$dst_counts" | wc -l) jadval, $total qator — hammasi Neon bilan bir xil"
  IMPORTED=1
fi

# ─────────────────────────────── 6. ilova ───────────────────────────────
step "6/8 Ilovani qurish va ishga tushirish (birinchi marta 5–10 daqiqa)"
dc up -d --build app cron caddy
for i in $(seq 1 90); do
  if dc exec -T app node -e "fetch('http://127.0.0.1:3000/login').then(r=>process.exit(r.status<500?0:1)).catch(()=>process.exit(1))" 2>/dev/null; then break; fi
  sleep 2
  [ "$i" -eq 90 ] && die "Ilova 3 daqiqada javob bermadi: onyx logs app"
done
ok "Ilova ishlayapti"

# Yangi (bo'sh) o'rnatish — egasining akkauntini yaratamiz.
users_now="$(db_sql 'SELECT count(*) FROM "User";' 2>/dev/null || echo 0)"
if [ "$users_now" -eq 0 ]; then
  echo "  Baza bo'sh — egasining (OWNER) akkauntini yaratamiz."
  ask OWNER_NAME "Ism" "Owner"
  ask OWNER_EMAIL "Email (login)" ""
  ask_secret OWNER_PASSWORD "Parol (kamida 8 belgi)"
  if [ -n "${OWNER_EMAIL:-}" ] && [ -n "${OWNER_PASSWORD:-}" ]; then
    dc --profile tools run --rm -e OWNER_EMAIL="$OWNER_EMAIL" -e OWNER_PASSWORD="$OWNER_PASSWORD" \
      -e OWNER_NAME="$OWNER_NAME" tools npm run -s seed:owner
    ok "Ega yaratildi: $OWNER_EMAIL"
  else
    warn "Ega yaratilmadi. Keyin: onyx owner"
  fi
fi

# ─────────────────────────────── 7. rasmlar ───────────────────────────────
step "7/8 Rasmlar"
if [ "$IMPORTED" = "1" ] || [ "${ONYX_MIGRATE_FILES:-0}" = "1" ]; then
  echo "  Rasmlar Vercel/Telegram'dan serverning o'z diskiga ko'chirilmoqda…"
  if dc --profile tools run --rm tools npm run -s files:to-local -- --execute; then
    ok "Rasmlar ko'chirildi"
  else
    warn "Ba'zi rasmlarni yuklab bo'lmadi (ular o'z joyida qoldi). Keyin qayta: onyx photos"
  fi
else
  ok "Ko'chiriladigan rasm yo'q"
fi

# ─────────────────────────────── 8. zaxira, buyruqlar ───────────────────────────────
step "8/8 Kunlik zaxira va 'onyx' buyrug'i"
chmod +x "$ONYX_DIR/scripts/onyx-cli.sh"
ln -sf "$ONYX_DIR/scripts/onyx-cli.sh" /usr/local/bin/onyx
cat >/etc/cron.d/onyx <<EOF
# Onyx — kunlik zaxira 02:30 (Toshkent), 14 kun saqlanadi. Jurnal: /var/log/onyx-backup.log
SHELL=/bin/bash
PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin
ONYX_DIR=$ONYX_DIR
30 21 * * * root /usr/local/bin/onyx backup >>/var/log/onyx-backup.log 2>&1
EOF
chmod 644 /etc/cron.d/onyx
ok "Zaxira har kuni 02:30 da: $ONYX_DIR/backups"
ok "Buyruq: onyx  (onyx status | logs | update | backup | config)"

if command -v ufw >/dev/null 2>&1; then
  ufw allow 22/tcp >/dev/null 2>&1 || true
  ufw allow 80/tcp >/dev/null 2>&1 || true
  ufw allow 443/tcp >/dev/null 2>&1 || true
fi

tg_token="$(env_get TELEGRAM_BOT_TOKEN)"; domain="$(env_get DOMAIN)"
if [ -n "$tg_token" ] && [ -n "$domain" ]; then
  if curl -fsS -m 15 "https://api.telegram.org/bot${tg_token}/setWebhook" \
       --data-urlencode "url=https://${domain}/api/telegram/webhook" \
       --data-urlencode "secret_token=$(env_get TELEGRAM_WEBHOOK_SECRET)" >/dev/null; then
    ok "Telegram bot yangi serverga ulandi"
  else
    warn "Telegram webhook o'rnatilmadi — domen DNS'i hali tarqalmagan bo'lishi mumkin. Keyin: onyx telegram"
  fi
fi

base="$(env_get APP_BASE_URL)"
echo
echo "${c_ok}${c_b}════════════════════════════════════════════════════${c_0}"
echo "${c_ok}${c_b}  Onyx tayyor:  ${base}${c_0}"
echo "${c_ok}${c_b}════════════════════════════════════════════════════${c_0}"
if [ -n "$domain" ]; then
  echo "  HTTPS sertifikati birinchi ochilishda o'zi olinadi (domen DNS'i shu serverga"
  echo "  qaragan bo'lishi kerak: A-yozuv → $(curl -fsS -m 5 https://api.ipify.org 2>/dev/null || echo '<server IP>'))."
else
  echo "  ${c_warn}Domen yo'q — HTTPS yo'q. Kamera (QR) va telefon ilovasi uchun domen kerak.${c_0}"
  echo "  Domen olgach: onyx domain onyx.uz"
fi
echo "  Sozlamalar: $ENV_FILE  (nusxasini xavfsiz joyda saqlang)"
