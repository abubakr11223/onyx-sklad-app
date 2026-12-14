// M1 — public/sw.js: правила «что можно сохранять» и главное требование —
// на общем телефоне страницы одного пользователя никогда не показываются
// другому (и после выхода). SW выполняется в изолированном vm-контексте с
// поддельными caches/fetch; события install/fetch/message вызываются вручную.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import vm from "node:vm";
import { beforeEach, describe, expect, it } from "vitest";

const SOURCE = readFileSync(join(process.cwd(), "public/sw.js"), "utf8");
const ORIGIN = "https://onyx.test";

type Rules = {
  isUserActivityRequest(h: Headers): boolean;
  navTimeoutMs(isLaunch: boolean): number;
  wantsFreshPage(cacheMode: string): boolean;
  isNeverCachePath(p: string): boolean;
  isCacheablePageUrl(u: URL): boolean;
  isCacheableImageUrl(u: URL, origin: string, destination: string): boolean;
  extractUid(html: string): string;
  extractStaticAssets(html: string): string[];
  markCached(html: string): string;
  isStorablePageResponse(res: Response): boolean;
};

/** Простейший Cache API: ключ — URL без учёта заголовков. */
class FakeCache {
  store = new Map<string, Response>();
  private key(r: string | { url: string }) {
    return typeof r === "string" ? new URL(r, ORIGIN).toString() : r.url;
  }
  async match(r: string | { url: string }) {
    const hit = this.store.get(this.key(r));
    return hit ? hit.clone() : undefined;
  }
  async put(r: string | { url: string }, res: Response) {
    const k = this.key(r);
    this.store.delete(k);
    this.store.set(k, res);
  }
  async add(r: string | { url: string }) {
    await this.put(r, page(`<html><body>${this.key(r)}</body></html>`));
  }
  async addAll(rs: (string | { url: string })[]) {
    for (const r of rs) await this.add(r);
  }
  async delete(r: string | { url: string }) {
    return this.store.delete(this.key(r));
  }
  async keys() {
    return [...this.store.keys()].map((url) => ({ url }));
  }
}

class FakeCaches {
  map = new Map<string, FakeCache>();
  async open(name: string) {
    if (!this.map.has(name)) this.map.set(name, new FakeCache());
    return this.map.get(name)!;
  }
  async delete(name: string) {
    return this.map.delete(name);
  }
  async keys() {
    return [...this.map.keys()];
  }
  async match(r: string | { url: string }) {
    for (const c of this.map.values()) {
      const hit = await c.match(r);
      if (hit) return hit;
    }
    return undefined;
  }
}

function page(html: string, init: { status?: number; type?: string; redirected?: boolean } = {}) {
  const res = new Response(html, {
    status: init.status ?? 200,
    headers: { "content-type": "text/html; charset=utf-8" },
  });
  return patch(res, init.type ?? "basic", init.redirected ?? false);
}

/** Node-Response: type/redirected как у ответа браузера, и clone() их сохраняет. */
function patch(res: Response, type: string, redirected: boolean): Response {
  const clone = res.clone.bind(res);
  Object.defineProperty(res, "type", { value: type });
  Object.defineProperty(res, "redirected", { value: redirected });
  Object.defineProperty(res, "clone", { value: () => patch(clone(), type, redirected) });
  return res;
}

const html = (uid: string, text: string) =>
  `<!DOCTYPE html><html lang="ru"><head></head><body class="antialiased" data-onyx-uid="${uid}"><main>${text}</main></body></html>`;

type Listener = (e: unknown) => void;

function loadSw() {
  const listeners: Record<string, Listener[]> = {};
  const caches = new FakeCaches();
  // Ответы сервера: URL → фабрика (каждый fetch получает свежий Response).
  const net = { online: true, pages: new Map<string, () => Response>(), calls: [] as string[] };
  const fetchImpl = async (input: string | { url: string }) => {
    const url = typeof input === "string" ? input : input.url;
    net.calls.push(url);
    if (!net.online) throw new TypeError("Failed to fetch");
    const make = net.pages.get(url);
    return make ? make() : page("not found", { status: 404 });
  };
  const self: Record<string, unknown> = {
    location: new URL(ORIGIN + "/sw.js"),
    navigator: { get onLine() { return net.online; } },
    registration: { navigationPreload: undefined },
    clients: { claim: async () => {} },
    skipWaiting: () => {},
    addEventListener: (type: string, fn: Listener) => {
      (listeners[type] ??= []).push(fn);
    },
  };
  const ctx = vm.createContext({
    self,
    caches,
    fetch: fetchImpl,
    Request: class {
      url: string;
      constructor(u: string) {
        this.url = new URL(u, ORIGIN).toString();
      }
    },
    Response,
    Headers,
    URL,
    setTimeout,
    clearTimeout,
    Promise,
    console,
  });
  vm.runInContext(SOURCE, ctx);

  async function dispatch(type: string, extra: Record<string, unknown>) {
    const pending: Promise<unknown>[] = [];
    let responded: Promise<Response> | undefined;
    const event = {
      ...extra,
      waitUntil: (p: Promise<unknown>) => pending.push(p),
      respondWith: (p: Promise<Response>) => {
        responded = p;
      },
    };
    for (const fn of listeners[type] ?? []) fn(event);
    const res = responded ? await responded : undefined;
    // waitUntil может добавлять новые обещания, пока выполняются старые.
    for (let i = 0; i < pending.length; i++) await pending[i];
    return res;
  }

  const navigate = (path: string) =>
    dispatch("fetch", {
      request: {
        url: ORIGIN + path,
        method: "GET",
        mode: "navigate",
        destination: "document",
        headers: new Headers({ accept: "text/html" }),
      },
      preloadResponse: Promise.resolve(undefined),
    });

  const rsc = (path: string, extra: Record<string, string> = {}) =>
    dispatch("fetch", {
      request: {
        url: ORIGIN + path,
        method: "GET",
        mode: "cors",
        destination: "",
        headers: new Headers({ RSC: "1", ...extra }),
      },
    });

  return {
    rsc,
    rules: (self.__onyxSw as Rules),
    caches,
    net,
    install: () => dispatch("install", {}),
    message: (data: unknown) => dispatch("message", { data }),
    navigate,
  };
}

describe("sw.js — правила", () => {
  const { rules } = loadSw();
  const u = (p: string) => new URL(p, ORIGIN);

  it("ожидание сети до копии: запуск 3 с, иначе 4 с (копия — для плохой связи, не для скорости)", () => {
    expect(rules.navTimeoutMs(true)).toBe(3000);
    expect(rules.navTimeoutMs(false)).toBe(4000);
  });

  it("файлы сборки из HTML страницы: теги и встроенные данные Next, без дублей", () => {
    const h = `<script src="/_next/static/chunks/a-1.js?dpl=dpl_9"></script><link href="/_next/static/css/b.css">` +
      `<script>self.__next_f.push([1,"\\"/_next/static/chunks/c.js\\""])</script><script src="/_next/static/chunks/a-1.js?dpl=dpl_9"></script>` +
      `<link rel="preload" href="/_next/static/media/f.woff2"><img src="/logo.png">`;
    expect(rules.extractStaticAssets(h)).toEqual([
      "/_next/static/chunks/a-1.js?dpl=dpl_9",
      "/_next/static/css/b.css",
      "/_next/static/chunks/c.js",
      "/_next/static/media/f.woff2",
    ]);
  });

  it("перезагрузка страницы — ждёт сеть, а не копию старой сборки", () => {
    expect(rules.wantsFreshPage("reload")).toBe(true);
    expect(rules.wantsFreshPage("no-cache")).toBe(true);
    expect(rules.wantsFreshPage("default")).toBe(false);
  });

  it("не сохраняет вход, выход, API, Telegram-вход, токены и RSC", () => {
    for (const p of ["/login", "/login?next=/x", "/logout", "/tg", "/tg/auth", "/api/karta", "/api/photo/1", "/_next/static/a.js", "/sw.js"]) {
      expect(rules.isCacheablePageUrl(u(p)), p).toBe(false);
    }
    expect(rules.isCacheablePageUrl(u("/poisk?token=abc"))).toBe(false);
    expect(rules.isCacheablePageUrl(u("/otgruzki?_rsc=1x2"))).toBe(false);
  });

  it("сохраняет обычные страницы, включая фильтры", () => {
    for (const p of ["/", "/otgruzki", "/poisk?q=оникс", "/kamen/abc123", "/loginx"]) {
      expect(rules.isCacheablePageUrl(u(p)), p).toBe(true);
    }
  });

  it("картинки: статика, /api/photo, /api/texture-preview, Vercel Blob — да; прочие /api и чужие хосты — нет", () => {
    expect(rules.isCacheableImageUrl(u("/api/photo/ck1"), ORIGIN, "image")).toBe(true);
    expect(rules.isCacheableImageUrl(u("/api/texture-preview/ck1"), ORIGIN, "image")).toBe(true);
    expect(rules.isCacheableImageUrl(u("/icon-192.png"), ORIGIN, "")).toBe(true);
    expect(rules.isCacheableImageUrl(u("/_next/image"), ORIGIN, "image")).toBe(true);
    expect(rules.isCacheableImageUrl(u("/api/texture/ONX-1"), ORIGIN, "image")).toBe(false);
    expect(rules.isCacheableImageUrl(u("/api/photo/ck1/extra"), ORIGIN, "image")).toBe(false);
    expect(rules.isCacheableImageUrl(new URL("https://x.public.blob.vercel-storage.com/a.jpg"), ORIGIN, "image")).toBe(true);
    expect(rules.isCacheableImageUrl(new URL("https://evil.example/a.jpg"), ORIGIN, "image")).toBe(false);
  });

  it("id пользователя читается из <body data-onyx-uid>, пустой — не вошёл", () => {
    expect(rules.extractUid(html("u1", "x"))).toBe("u1");
    expect(rules.extractUid(html("", "x"))).toBe("");
    expect(rules.extractUid("<html><body>x</body></html>")).toBe("");
  });

  it("метка data-onyx-copy ставится на <html>, а не на DOCTYPE; старой метки нет", () => {
    const out = rules.markCached(html("u1", "x"));
    expect(out.startsWith('<!DOCTYPE html><html data-onyx-copy="1" lang="ru">')).toBe(true);
    // Старый код копий реагировал на data-onyx-cached и обрывал загрузку в iOS.
    expect(out).not.toContain("data-onyx-cached");
  });

  it("сохраняется только 200 / basic / без редиректа / text/html", () => {
    expect(rules.isStorablePageResponse(page("x"))).toBe(true);
    expect(rules.isStorablePageResponse(page("x", { status: 500 }))).toBe(false);
    expect(rules.isStorablePageResponse(page("x", { type: "opaqueredirect", status: 200 }))).toBe(false);
    expect(rules.isStorablePageResponse(page("x", { redirected: true }))).toBe(false);
  });
});

describe("sw.js — офлайн-просмотр и разделение пользователей", () => {
  let sw: ReturnType<typeof loadSw>;
  beforeEach(async () => {
    sw = loadSw();
    await sw.install();
  });

  it("открытая онлайн страница показывается офлайн, с меткой «из сохранённых»", async () => {
    sw.net.pages.set(ORIGIN + "/otgruzki", () => page(html("u1", "отгрузки A")));
    const online = await sw.navigate("/otgruzki");
    expect(await online!.text()).toContain("отгрузки A");

    sw.net.online = false;
    const cached = await sw.navigate("/otgruzki");
    const body = await cached!.text();
    expect(body).toContain("отгрузки A");
    expect(body).toContain('data-onyx-copy="1"');
  });

  it("не открытая раньше страница офлайн → /offline.html", async () => {
    sw.net.online = false;
    const res = await sw.navigate("/svodka");
    expect(res!.status).toBe(200);
    expect(await res!.text()).toContain("/offline.html");
  });

  it("после выхода (session uid \"\") страницы прежнего пользователя не показываются", async () => {
    sw.net.pages.set(ORIGIN + "/poisk", () => page(html("u1", "поиск A")));
    await sw.navigate("/poisk");
    await sw.message({ type: "session", uid: "" });

    sw.net.online = false;
    const res = await sw.navigate("/poisk");
    expect(await res!.text()).not.toContain("поиск A");
  });

  it("вошёл другой пользователь — кэш прежнего удалён целиком", async () => {
    sw.net.pages.set(ORIGIN + "/poisk", () => page(html("u1", "поиск A")));
    sw.net.pages.set(ORIGIN + "/otgruzki", () => page(html("u2", "отгрузки B")));
    await sw.navigate("/poisk");
    await sw.navigate("/otgruzki"); // ответ другого пользователя → смена владельца

    sw.net.online = false;
    expect(await (await sw.navigate("/poisk"))!.text()).not.toContain("поиск A");
    expect(await (await sw.navigate("/otgruzki"))!.text()).toContain("отгрузки B");
  });

  it("сообщение session с другим uid тоже очищает кэш", async () => {
    sw.net.pages.set(ORIGIN + "/poisk", () => page(html("u1", "поиск A")));
    await sw.navigate("/poisk");
    await sw.message({ type: "session", uid: "u2" });
    sw.net.online = false;
    expect(await (await sw.navigate("/poisk"))!.text()).not.toContain("поиск A");
  });

  it("страница без входа (uid пустой) и /login не сохраняются", async () => {
    sw.net.pages.set(ORIGIN + "/k/ONX-1", () => page(html("", "карточка")));
    sw.net.pages.set(ORIGIN + "/login", () => page(html("", "вход")));
    await sw.navigate("/k/ONX-1");
    await sw.navigate("/login");
    const pages = await sw.caches.open("onyx-pages-v2");
    expect((await pages.keys()).length).toBe(0);
  });

  it("редирект и ошибка сервера не сохраняются", async () => {
    sw.net.pages.set(ORIGIN + "/bron", () => page(html("u1", "бронь"), { redirected: true }));
    sw.net.pages.set(ORIGIN + "/svodka", () => page(html("u1", "сводка"), { status: 500 }));
    await sw.navigate("/bron");
    await sw.navigate("/svodka");
    const pages = await sw.caches.open("onyx-pages-v2");
    expect((await pages.keys()).length).toBe(0);
  });

  it("{type:'page'} докачивает HTML страницы клиентской навигации, второй раз — не чаще 2 мин", async () => {
    sw.net.pages.set(ORIGIN + "/kamen/1", () => page(html("u1", "камень")));
    await sw.message({ type: "page", url: ORIGIN + "/kamen/1" });
    await sw.message({ type: "page", url: ORIGIN + "/kamen/1" });
    expect(sw.net.calls.filter((c) => c === ORIGIN + "/kamen/1")).toHaveLength(1);
    sw.net.online = false;
    expect(await (await sw.navigate("/kamen/1"))!.text()).toContain("камень");
  });

  it("{type:'prefetch'} заранее сохраняет разделы с их файлами сборки — офлайн открываются", async () => {
    const withAssets = (text: string) =>
      page(html("u1", text).replace("</body>", '<script src="/_next/static/chunks/app.js"></script></body>'));
    sw.net.pages.set(ORIGIN + "/klienty", () => withAssets("клиенты"));
    sw.net.pages.set(ORIGIN + "/hub/kamni", () => withAssets("камни"));
    sw.net.pages.set(ORIGIN + "/_next/static/chunks/app.js", () => page("js"));
    await sw.message({ type: "prefetch", urls: ["/klienty", "/hub/kamni", "/login", "https://evil.example/x"] });
    expect(sw.net.calls).not.toContain(ORIGIN + "/login");
    expect(sw.net.calls.filter((c) => c.endsWith("/_next/static/chunks/app.js"))).toHaveLength(1);
    // повторно (раньше 30 мин) — не качает
    await sw.message({ type: "prefetch", urls: ["/klienty"] });
    expect(sw.net.calls.filter((c) => c === ORIGIN + "/klienty")).toHaveLength(1);
    sw.net.online = false;
    expect(await (await sw.navigate("/klienty"))!.text()).toContain("клиенты");
    expect(await (await sw.navigate("/hub/kamni"))!.text()).toContain("камни");
  });

  it("{type:'page'} не трогает чужой origin и запрещённые пути", async () => {
    await sw.message({ type: "page", url: "https://evil.example/x" });
    await sw.message({ type: "page", url: ORIGIN + "/login" });
    expect(sw.net.calls).toHaveLength(0);
  });
});

describe("sw.js — фон уступает нажатиям пользователя", () => {
  it("переход и форма — активность; prefetch Next — нет", () => {
    const { rules } = loadSw();
    expect(rules.isUserActivityRequest(new Headers({ RSC: "1" }))).toBe(true);
    expect(rules.isUserActivityRequest(new Headers({ "Next-Action": "abc" }))).toBe(true);
    expect(rules.isUserActivityRequest(new Headers({ RSC: "1", "Next-Router-Prefetch": "1" }))).toBe(false);
    expect(rules.isUserActivityRequest(new Headers({ accept: "text/html" }))).toBe(false);
  });

  it("без нажатий разделы сохраняются сразу", async () => {
    const sw = loadSw();
    sw.net.pages.set(ORIGIN + "/klienty", () => page(html("u1", "клиенты")));
    await sw.message({ type: "session", uid: "u1" });
    const t0 = Date.now();
    await sw.message({ type: "prefetch", urls: ["/klienty"] });
    expect(Date.now() - t0).toBeLessThan(1500);
    expect(sw.net.calls).toContain(ORIGIN + "/klienty");
  });

  it("сразу после перехода фоновая загрузка ждёт тишины", async () => {
    const sw = loadSw();
    sw.net.pages.set(ORIGIN + "/klienty", () => page(html("u1", "клиенты")));
    await sw.message({ type: "session", uid: "u1" });
    await sw.rsc("/prodazha");
    expect(sw.net.calls).not.toContain(ORIGIN + "/prodazha"); // RSC — только сеть, SW не трогает
    const t0 = Date.now();
    await sw.message({ type: "prefetch", urls: ["/klienty"] });
    expect(Date.now() - t0).toBeGreaterThanOrEqual(2000);
    expect(sw.net.calls).toContain(ORIGIN + "/klienty");
  }, 10000);
});
