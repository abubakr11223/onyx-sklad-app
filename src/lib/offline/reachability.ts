// «Сеть есть, а интернета нет» (Wi-Fi склада без выхода в интернет, слабый
// сигнал): navigator.onLine === true, а server action повиснет и упадёт.
// Раз в 30 с (и по событию online) спрашиваем /api/version с таймаутом —
// не ответил дважды подряд → считаем офлайн, формы уходят в очередь.

const PROBE_URL = "/api/version";
const PROBE_TIMEOUT_MS = 4000;
const PROBE_EVERY_MS = 30_000;
/** Сколько неудач подряд — уже «нет интернета». Одна — случайность. */
const FAILS_FOR_OFFLINE = 2;

let fails = 0;
let started = false;
let inFlight: Promise<boolean> | null = null;

/** Чистое правило — покрыто тестом. */
export function effectiveOffline(onLine: boolean, failsInRow: number): boolean {
  return !onLine || failsInRow >= FAILS_FOR_OFFLINE;
}

/** Нет интернета: браузер так говорит или сервер не отвечает. */
export function isEffectivelyOffline(): boolean {
  const onLine = typeof navigator === "undefined" ? true : navigator.onLine !== false;
  return effectiveOffline(onLine, fails);
}

export function probeNow(): Promise<boolean> {
  if (inFlight) return inFlight;
  if (typeof fetch === "undefined") return Promise.resolve(true);
  const ctrl = typeof AbortController !== "undefined" ? new AbortController() : null;
  const timer = ctrl ? setTimeout(() => ctrl.abort(), PROBE_TIMEOUT_MS) : null;
  inFlight = fetch(PROBE_URL, { cache: "no-store", credentials: "same-origin", signal: ctrl?.signal })
    .then((r) => r.ok || (r.status > 0 && r.status < 500))
    .catch(() => false)
    .then((ok) => {
      fails = ok ? 0 : fails + 1;
      return ok;
    })
    .finally(() => {
      if (timer) clearTimeout(timer);
      inFlight = null;
    });
  return inFlight;
}

/** Запустить проверку один раз на приложение. */
export function startReachabilityWatch(): void {
  if (started || typeof window === "undefined") return;
  started = true;
  const tick = () => {
    if (document.visibilityState === "visible" && navigator.onLine !== false) void probeNow();
  };
  window.addEventListener("online", () => {
    fails = 0;
    void probeNow();
  });
  window.addEventListener("offline", () => {
    fails = FAILS_FOR_OFFLINE;
  });
  document.addEventListener("visibilitychange", tick);
  setInterval(tick, PROBE_EVERY_MS);
  tick();
}
