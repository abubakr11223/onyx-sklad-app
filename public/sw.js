// M1 — service worker «офлайн-просмотр» (docs/mobile-app.md, раздел «Офлайн»).
//
// Рукописный, без сборщика: Next 16 собирает Turbopack'ом, а @serwist/next —
// плагин webpack. Файл отдаётся как есть из public/, регистрируется
// src/components/ServiceWorkerRegister.tsx только в production-сборке.
//
// Что делает:
//  • навигации (HTML) — NetworkFirst с таймаутом 1,5 с → сохранённая копия
//    страницы этого же пользователя → /offline.html;
//  • /_next/static/* — CacheFirst (имена с хешем, не меняются);
//  • картинки — StaleWhileRevalidate, не больше IMAGE_MAX записей;
//  • страницы, открытые без перезагрузки (клиентская навигация Next), клиент
//    сообщает сообщением {type:"page"} — SW один раз скачивает их HTML;
//  • разделы приложения (ссылки меню и хабов) клиент присылает заранее
//    {type:"prefetch", urls} — SW сохраняет их вместе с файлами сборки, чтобы
//    без интернета открывались и ещё не открытые разделы.
//
// Чего НЕ делает никогда: не трогает POST и server actions, /api/* (кроме
// неизменяемых картинок /api/photo и /api/texture-preview), вход/выход
// (/login, /logout, /tg, ссылки с token), RSC-запросы Next, редиректы и
// ответы не 200.
//
// Страницы — личные. Каждая копия помечена id пользователя, который берётся из
// самого HTML (<body data-onyx-uid>, ставит layout.tsx). Копия отдаётся только
// если её id совпадает с текущим пользователем. Сменился пользователь или
// выход (клиент присылает {type:"session", uid:""}) — кэш страниц удаляется
// целиком: на общем телефоне чужие данные не показываются.

const VERSION = "v4";
const STATIC_CACHE = `onyx-static-${VERSION}`;
const PAGES_CACHE = `onyx-pages-${VERSION}`;
const IMAGES_CACHE = `onyx-images-${VERSION}`;
const META_CACHE = `onyx-meta-${VERSION}`;
const KEEP = [STATIC_CACHE, PAGES_CACHE, IMAGES_CACHE, META_CACHE];

const OFFLINE_URL = "/offline.html";
const PRECACHE = [OFFLINE_URL, "/icon-192.png"];

/** Сеть не ответила за это время — показать сохранённую копию (если есть).
 *  Срок большой намеренно: копия при живой сети бывает от прошлой сборки
 *  сайта, и её скрипты в iOS-приложении обрывали загрузку («Onyx не
 *  открылся»). Копия — для плохой связи и офлайна, а не для скорости. */
const NAV_TIMEOUT_MS = 4000;
/** Запуск приложения (открытых окон нет) — чуть короче, заставка уже видна. */
const LAUNCH_NAV_TIMEOUT_MS = 3000;
/** Дольше не ждём вовсе: копия или страница «нет связи» — навигация не виснет. */
const NAV_GIVE_UP_MS = 15000;
const PAGES_MAX = 250;
const STATIC_MAX = 400;
const IMAGE_MAX = 200;
const IMAGE_MAX_BYTES = 8 * 1024 * 1024;
/** Повторно качать HTML страницы после клиентской навигации не чаще раза в 2 мин. */
const WARM_MIN_AGE_MS = 2 * 60 * 1000;
/** Разделы, сохраняемые заранее (ещё не открытые), — не чаще раза в 30 мин. */
const PREFETCH_MIN_AGE_MS = 30 * 60 * 1000;
/** Пауза между разделами при сохранении заранее. */
const PREFETCH_GAP_MS = 400;
/** Не больше стольких разделов за одно сообщение клиента. */
const PREFETCH_MAX = 36;
/**
 * Фоновое сохранение разделов уступает пользователю: пока он переходит по
 * приложению или сохраняет форму, SW ждёт столько тишины. Иначе десятки
 * фоновых загрузок страниц шли одновременно с его нажатиями, и переход
 * с одной кнопки на другую на телефоне заметно запаздывал.
 */
const USER_IDLE_MS = 2500;
/** Дольше не ждём: сохранение для офлайна тоже нужно. */
const USER_IDLE_MAX_WAIT_MS = 20000;
/** Не больше стольких файлов сборки на одну страницу. */
const ASSETS_MAX = 120;

const UID_KEY = "/__onyx/uid";
const UID_HEADER = "x-onyx-uid";
const CACHED_AT_HEADER = "x-onyx-cached-at";
const BLOB_HOST_SUFFIX = ".public.blob.vercel-storage.com";

// ───────────────────────── чистые правила (покрыты тестом) ─────────────────────────

/** Сколько ждать сеть, прежде чем показать сохранённую копию. */
function navTimeoutMs(isLaunch) {
  return isLaunch ? LAUNCH_NAV_TIMEOUT_MS : NAV_TIMEOUT_MS;
}

/** Перезагрузка страницы (location.reload) — нужна свежая, не копия по таймауту. */
function wantsFreshPage(cacheMode) {
  return cacheMode === "reload" || cacheMode === "no-cache";
}

/** Пути, которые нельзя сохранять ни при каких условиях. */
function isNeverCachePath(pathname) {
  return (
    /^\/(login|logout|tg|api)(\/|$)/.test(pathname) ||
    pathname.startsWith("/_next/") ||
    pathname === "/sw.js"
  );
}

/** Можно ли сохранить HTML этой страницы (по адресу). */
function isCacheablePageUrl(url) {
  if (isNeverCachePath(url.pathname)) return false;
  // Магические ссылки и одноразовые токены.
  if (/(^|[?&])(token|t|code)=/i.test(url.search)) return false;
  // RSC-запросы Next (клиентская навигация) — не страница.
  if (url.searchParams.has("_rsc")) return false;
  return true;
}

/** Неизменяемые картинки: статика, /api/photo/<id>, /api/texture-preview/<id>, Vercel Blob. */
function isCacheableImageUrl(url, selfOrigin, destination) {
  if (url.origin === selfOrigin) {
    if (/^\/api\/(photo|texture-preview)\/[^/]+$/.test(url.pathname)) return true;
    if (url.pathname.startsWith("/api/")) return false;
    if (url.pathname === "/_next/image") return true;
    return (
      destination === "image" ||
      /\.(png|jpe?g|webp|gif|svg|avif|ico)$/i.test(url.pathname)
    );
  }
  return url.protocol === "https:" && url.hostname.endsWith(BLOB_HOST_SUFFIX);
}

/** id пользователя из HTML страницы: <body data-onyx-uid="…">. "" — не вошёл. */
function extractUid(html) {
  const m = /<body[^>]*\sdata-onyx-uid="([^"]*)"/.exec(html);
  return m ? m[1] : "";
}

/**
 * Файлы сборки (/_next/static: js, css, шрифты), на которые ссылается HTML
 * страницы — в тегах и во встроенных данных Next. Без них сохранённая
 * страница офлайн открылась бы без скриптов.
 */
function extractStaticAssets(html) {
  const out = new Set();
  const re = /\/_next\/static\/[A-Za-z0-9_\-.\/~%]+\.(?:js|css|woff2?)(?:\?dpl=[A-Za-z0-9_\-]+)?/g;
  let m;
  while ((m = re.exec(html)) && out.size < ASSETS_MAX) out.add(m[0]);
  return Array.from(out);
}

/**
 * Метка «показано из сохранённого» — её читает OfflineBanner. Имя новое
 * (было data-onyx-cached): старые копии страниц несут старый код, который по
 * прежней метке сразу обновлял страницу и в iOS-приложении обрывал загрузку.
 * Старый код новую метку не узнаёт и ничего не делает.
 */
function markCached(html) {
  return html.replace(/<html(\s|>)/i, '<html data-onyx-copy="1"$1');
}

/** Ответ на навигацию, который можно сохранить: 200, свой origin, HTML, без редиректа. */
function isStorablePageResponse(res) {
  if (!res || res.status !== 200 || res.type !== "basic" || res.redirected) return false;
  const ct = res.headers.get("content-type") || "";
  return ct.includes("text/html");
}

/**
 * Запрос, который делает сам пользователь: переход Next (RSC без пометки
 * prefetch) или отправка формы (server action). Фоновые prefetch Next — нет.
 */
function isUserActivityRequest(headers) {
  if (headers.get("Next-Action")) return true;
  return !!headers.get("RSC") && !headers.get("Next-Router-Prefetch");
}

self.__onyxSw = {
  isUserActivityRequest,
  extractStaticAssets,
  navTimeoutMs,
  wantsFreshPage,
  isNeverCachePath,
  isCacheablePageUrl,
  isCacheableImageUrl,
  extractUid,
  markCached,
  isStorablePageResponse,
};

// ───────────────────────── текущий пользователь ─────────────────────────

let currentUid = null; // null = ещё не прочитан из META_CACHE

async function getCurrentUid() {
  if (currentUid !== null) return currentUid;
  const hit = await (await caches.open(META_CACHE)).match(UID_KEY);
  currentUid = hit ? await hit.text() : "";
  return currentUid;
}

/** Новый пользователь (или выход: uid "") — удалить все сохранённые страницы. */
async function setCurrentUid(uid) {
  const prev = await getCurrentUid();
  if (prev === uid) return;
  currentUid = uid;
  await caches.delete(PAGES_CACHE);
  await (await caches.open(META_CACHE)).put(UID_KEY, new Response(uid));
}

// ───────────────────────── кэш страниц ─────────────────────────

async function trim(cacheName, max) {
  const cache = await caches.open(cacheName);
  const keys = await cache.keys();
  // keys() — в порядке добавления; put существующего ключа переносит его в конец.
  for (let i = 0; i < keys.length - max; i++) await cache.delete(keys[i]);
}

/** Сохранить HTML страницы с меткой владельца. Возвращает true, если сохранено. */
async function storePage(url, res) {
  if (!isStorablePageResponse(res)) return false;
  const html = await res.text();
  const uid = extractUid(html);
  if (!uid) return false; // страница без входа (например /login) — не сохраняем
  await setCurrentUid(uid);
  // Только свои заголовки: тело уже раскодировано, content-length/encoding
  // оригинала к нему не относятся.
  const headers = new Headers({
    "content-type": res.headers.get("content-type") || "text/html; charset=utf-8",
    [UID_HEADER]: uid,
    [CACHED_AT_HEADER]: String(Date.now()),
  });
  const cache = await caches.open(PAGES_CACHE);
  await cache.delete(url);
  await cache.put(url, new Response(html, { status: 200, headers }));
  await trim(PAGES_CACHE, PAGES_MAX);
  return true;
}

/** Сохранённая копия страницы — только текущего пользователя. */
async function cachedPage(url) {
  const uid = await getCurrentUid();
  if (!uid) return null;
  const hit = await (await caches.open(PAGES_CACHE)).match(url, { ignoreVary: true });
  if (!hit || hit.headers.get(UID_HEADER) !== uid) return null;
  return new Response(markCached(await hit.text()), {
    status: 200,
    headers: { "content-type": hit.headers.get("content-type") || "text/html; charset=utf-8" },
  });
}

async function offlinePage() {
  const hit = await caches.match(OFFLINE_URL);
  if (hit) return hit;
  return new Response("Offline", {
    status: 200,
    headers: { "content-type": "text/plain; charset=utf-8" },
  });
}

function pageKey(url) {
  const u = new URL(url);
  u.hash = "";
  return u.toString();
}

/** Нет ни одного открытого окна — это запуск приложения (или первая вкладка). */
async function isLaunchNavigation() {
  try {
    const list = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    return list.length === 0;
  } catch {
    return false;
  }
}

async function handleNavigation(event) {
  const req = event.request;
  const url = new URL(req.url);
  const key = pageKey(req.url);
  const cacheable = isCacheablePageUrl(url);

  const network = (async () => {
    const preload = await event.preloadResponse;
    return preload || fetch(req);
  })();

  // Ответ сети сохраняется в фоне, даже если пользователь уже видит копию.
  if (cacheable) {
    event.waitUntil(
      network.then((res) => storePage(key, res.clone())).catch(() => false),
    );
  }

  if (!cacheable) {
    return network.catch(() => offlinePage());
  }

  // Явно офлайн — сразу копия.
  if (self.navigator && self.navigator.onLine === false) {
    const hit = await cachedPage(key);
    if (hit) return hit;
  }

  // Перезагрузка (в т.ч. ради новой сборки сайта) — ждать сеть; копия только
  // если сети нет совсем. Иначе снова открылась бы копия старой сборки.
  if (wantsFreshPage(req.cache)) {
    try {
      return await network;
    } catch {
      return (await cachedPage(key)) || (await offlinePage());
    }
  }

  let timer;
  let giveUpTimer;
  const wait = navTimeoutMs(await isLaunchNavigation());
  const timeout = new Promise((resolve) => {
    timer = setTimeout(() => resolve("timeout"), wait);
  });
  const giveUp = new Promise((_, reject) => {
    giveUpTimer = setTimeout(() => reject(new Error("timeout")), NAV_GIVE_UP_MS);
  });
  try {
    const first = await Promise.race([network, timeout]);
    if (first !== "timeout") return first;
    // Сеть медленная: есть копия — показать её, нет — ждать сеть дальше.
    const hit = await cachedPage(key);
    return hit || (await Promise.race([network, giveUp]));
  } catch {
    return (await cachedPage(key)) || (await offlinePage());
  } finally {
    clearTimeout(timer);
    clearTimeout(giveUpTimer);
  }
}

/**
 * Скачать и сохранить HTML страницы вместе с её файлами сборки, чтобы она
 * открывалась без интернета. Клиентская навигация Next не идёт через
 * навигацию SW (minAge 2 мин), разделы — заранее (minAge 30 мин).
 */
async function warmPage(rawUrl, minAge = WARM_MIN_AGE_MS) {
  let url;
  try {
    url = new URL(rawUrl, self.location.origin);
  } catch {
    return;
  }
  if (url.origin !== self.location.origin || !isCacheablePageUrl(url)) return;
  const key = pageKey(url.toString());
  const prev = await (await caches.open(PAGES_CACHE)).match(key, { ignoreVary: true });
  const at = prev ? Number(prev.headers.get(CACHED_AT_HEADER) || 0) : 0;
  if (Date.now() - at < minAge) return;
  try {
    const res = await fetch(key, {
      credentials: "same-origin",
      headers: { accept: "text/html" },
    });
    const copy = res.clone();
    if (await storePage(key, res)) await cacheAssets(await copy.text());
  } catch {
    // нет сети — ничего
  }
}

/** Файлы сборки страницы — в кэш (по одному, уже сохранённые пропускаются). */
async function cacheAssets(html) {
  for (const path of extractStaticAssets(html)) {
    try {
      await cacheFirstStatic(new Request(new URL(path, self.location.origin).toString()));
    } catch {
      // нет сети или файла — пропускаем
    }
  }
}

let lastUserActivityAt = 0;

/** Ждать, пока пользователь не перестанет переходить/сохранять. */
async function waitUserIdle() {
  const started = Date.now();
  for (;;) {
    const quiet = Date.now() - lastUserActivityAt;
    if (quiet >= USER_IDLE_MS || Date.now() - started >= USER_IDLE_MAX_WAIT_MS) return;
    await new Promise((r) => setTimeout(r, USER_IDLE_MS - quiet));
  }
}

/** Разделы приложения — заранее, по одному, чтобы не нагружать сервер. */
async function prefetchPages(urls) {
  for (const u of urls.slice(0, PREFETCH_MAX)) {
    await waitUserIdle();
    if (self.navigator && self.navigator.onLine === false) return;
    await warmPage(u, PREFETCH_MIN_AGE_MS);
    // Пауза: запросы пользователя идут первыми, связь не забивается.
    await new Promise((r) => setTimeout(r, PREFETCH_GAP_MS));
  }
}

// ───────────────────────── статика и картинки ─────────────────────────

function isNoStore(res) {
  return /no-store/i.test(res.headers.get("cache-control") || "");
}

async function cacheFirstStatic(req) {
  const cache = await caches.open(STATIC_CACHE);
  const hit = await cache.match(req);
  if (hit) return hit;
  const res = await fetch(req);
  if (res.ok && res.type === "basic" && !isNoStore(res)) {
    await cache.put(req, res.clone());
    trim(STATIC_CACHE, STATIC_MAX);
  }
  return res;
}

async function fetchImage(req, url) {
  // Картинки Blob — с CORS, чтобы ответ не был «непрозрачным» (opaque занимает
  // в квоте ~7 МБ и не даёт проверить статус). Без CORS — обычный запрос без кэша.
  if (url.origin !== self.location.origin) {
    try {
      return await fetch(url.toString(), { mode: "cors", credentials: "omit" });
    } catch {
      return fetch(req);
    }
  }
  return fetch(req);
}

function isStorableImage(res) {
  if (!res || !res.ok || (res.type !== "basic" && res.type !== "cors")) return false;
  if (isNoStore(res)) return false;
  const len = Number(res.headers.get("content-length") || 0);
  return len <= IMAGE_MAX_BYTES;
}

async function staleWhileRevalidateImage(event, url) {
  const req = event.request;
  const cache = await caches.open(IMAGES_CACHE);
  const hit = await cache.match(req, { ignoreVary: true });
  const update = fetchImage(req, url).then(async (res) => {
    if (isStorableImage(res)) {
      await cache.put(req, res.clone());
      await trim(IMAGES_CACHE, IMAGE_MAX);
    }
    return res;
  });
  if (hit) {
    event.waitUntil(update.catch(() => null));
    return hit;
  }
  return update;
}

// ───────────────────────── жизненный цикл ─────────────────────────

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(STATIC_CACHE)
      .then((c) => c.addAll(PRECACHE.map((u) => new Request(u, { cache: "reload" })))),
  );
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(
        keys.filter((k) => !KEEP.includes(k)).map((k) => caches.delete(k)),
      );
      if (self.registration.navigationPreload) {
        await self.registration.navigationPreload.enable().catch(() => {});
      }
      await self.clients.claim();
    })(),
  );
});

self.addEventListener("message", (event) => {
  const data = event.data || {};
  if (data.type === "session" && typeof data.uid === "string") {
    event.waitUntil(setCurrentUid(data.uid));
  } else if (data.type === "page" && typeof data.url === "string") {
    event.waitUntil(warmPage(data.url));
  } else if (data.type === "prefetch" && Array.isArray(data.urls)) {
    event.waitUntil(prefetchPages(data.urls.filter((u) => typeof u === "string")));
  }
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.headers && isUserActivityRequest(req.headers)) lastUserActivityAt = Date.now();
  if (req.method !== "GET") return; // POST, server actions — только сеть
  if (req.headers.get("RSC") || req.headers.get("Next-Action")) return;

  const url = new URL(req.url);

  if (req.mode === "navigate" && url.origin === self.location.origin) {
    event.respondWith(handleNavigation(event));
    return;
  }

  if (url.origin === self.location.origin && url.pathname.startsWith("/_next/static/")) {
    event.respondWith(cacheFirstStatic(req));
    return;
  }

  if (url.origin === self.location.origin && url.pathname === OFFLINE_URL) {
    event.respondWith(fetch(req).catch(() => offlinePage()));
    return;
  }

  if (isCacheableImageUrl(url, self.location.origin, req.destination)) {
    event.respondWith(staleWhileRevalidateImage(event, url));
    return;
  }
  // Остальное (в т.ч. /api/*) — обычная сеть, SW не вмешивается.
});
