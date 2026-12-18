import { describe, expect, it } from "vitest";
import { guestRootTarget, isEmbeddedWebView, legacyRedirectTarget, LEGACY_HOST } from "@/lib/legacy-domain";
import { primaryWebhookUrl, webhookNeedsMove } from "@/lib/telegram-bot-setup";
import { DEFAULT_SERVER_URL } from "../../capacitor.config";
import { DEFAULT_PUBLIC_BASE_URL } from "@/lib/domains";

const SAFARI =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1";
const IOS_APP =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148";
const ANDROID_APP =
  "Mozilla/5.0 (Linux; Android 14; SM-A546E Build/UP1A; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0 Mobile Safari/537.36";
const CHROME_ANDROID =
  "Mozilla/5.0 (Linux; Android 14; SM-A546E) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36";
const DESKTOP =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36";

const BASE = "https://onyxstone.uz";

function req(over: Partial<{ host: string; method: string; pathname: string; search: string; ua: string; extra: Record<string, string> }> = {}) {
  const headers = new Headers({ "user-agent": over.ua ?? SAFARI, ...(over.extra ?? {}) });
  return {
    host: over.host ?? LEGACY_HOST,
    method: over.method ?? "GET",
    pathname: over.pathname ?? "/k/ONX-7K3QD",
    search: over.search ?? "",
    headers,
  };
}

describe("переезд на свой домен", () => {
  it("по умолчанию сайт и приложения — onyxstone.uz", () => {
    expect(DEFAULT_PUBLIC_BASE_URL).toBe(BASE);
    expect(DEFAULT_SERVER_URL).toBe(BASE);
  });

  it("WebView приложений и мессенджеров — не браузер", () => {
    expect(isEmbeddedWebView(IOS_APP)).toBe(true);
    expect(isEmbeddedWebView(ANDROID_APP)).toBe(true);
    expect(isEmbeddedWebView("")).toBe(true);
    expect(isEmbeddedWebView(SAFARI)).toBe(false);
    expect(isEmbeddedWebView(CHROME_ANDROID)).toBe(false);
    expect(isEmbeddedWebView(DESKTOP)).toBe(false);
  });

  it("браузер на старом адресе → тот же путь на основном домене", () => {
    expect(legacyRedirectTarget(req({ search: "?x=1" }), BASE)).toBe(`${BASE}/k/ONX-7K3QD?x=1`);
    expect(legacyRedirectTarget(req({ ua: CHROME_ANDROID, pathname: "/" }), BASE)).toBe(`${BASE}/`);
    expect(legacyRedirectTarget(req({ ua: DESKTOP, method: "HEAD" }), BASE)).toBe(`${BASE}/k/ONX-7K3QD`);
  });

  it("старые приложения, API, фоновые запросы и не-GET не трогаем", () => {
    expect(legacyRedirectTarget(req({ ua: IOS_APP }), BASE)).toBeNull();
    expect(legacyRedirectTarget(req({ ua: ANDROID_APP }), BASE)).toBeNull();
    expect(legacyRedirectTarget(req({ pathname: "/api/telegram/webhook" }), BASE)).toBeNull();
    expect(legacyRedirectTarget(req({ pathname: "/api/version" }), BASE)).toBeNull();
    expect(legacyRedirectTarget(req({ method: "POST" }), BASE)).toBeNull();
    expect(legacyRedirectTarget(req({ extra: { rsc: "1" } }), BASE)).toBeNull();
    expect(legacyRedirectTarget(req({ extra: { "next-action": "abc" } }), BASE)).toBeNull();
    expect(legacyRedirectTarget(req({ extra: { "sec-fetch-dest": "empty" } }), BASE)).toBeNull();
    expect(legacyRedirectTarget(req({ extra: { "sec-fetch-dest": "document" } }), BASE)).toBe(`${BASE}/k/ONX-7K3QD`);
  });

  it("другие хосты и основной = старый — без переадресации", () => {
    expect(legacyRedirectTarget(req({ host: "onyxstone.uz" }), BASE)).toBeNull();
    expect(legacyRedirectTarget(req({ host: "onyx-sklad-app-git-x.vercel.app" }), BASE)).toBeNull();
    expect(legacyRedirectTarget(req(), "https://onyx-sklad-app.vercel.app")).toBeNull();
    expect(legacyRedirectTarget(req(), "мусор")).toBeNull();
  });

  it("вебхук бота: перенос со старого нашего адреса на основной", () => {
    const hosts = ["onyxstone.uz", "onyx-sklad-app.vercel.app"];
    expect(primaryWebhookUrl(`${BASE}/`)).toBe(`${BASE}/api/telegram/webhook`);
    expect(webhookNeedsMove("https://onyx-sklad-app.vercel.app/api/telegram/webhook", BASE, hosts)).toBe(true);
    expect(webhookNeedsMove(`${BASE}/api/telegram/webhook`, BASE, hosts)).toBe(false);
    expect(webhookNeedsMove("https://evil.example/api/telegram/webhook", BASE, hosts)).toBe(false);
    expect(webhookNeedsMove("", BASE, hosts)).toBe(false);
  });
});

describe("гость на главной — витрина", () => {
  const at = (ua: string, over: Partial<{ method: string; pathname: string; extra: Record<string, string> }> = {}) =>
    guestRootTarget({
      method: over.method ?? "GET",
      pathname: over.pathname ?? "/",
      headers: new Headers({ "user-agent": ua, ...(over.extra ?? {}) }),
    });

  it("браузер (телефон и компьютер) → /katalog", () => {
    expect(at(SAFARI)).toBe("/katalog");
    expect(at(CHROME_ANDROID)).toBe("/katalog");
    expect(at(DESKTOP, { extra: { "sec-fetch-dest": "document" } })).toBe("/katalog");
  });

  it("приложение, Telegram, пустой UA → как раньше (вход)", () => {
    expect(at(IOS_APP)).toBeNull();
    expect(at(ANDROID_APP)).toBeNull();
    expect(at("")).toBeNull();
  });

  it("только главная и только переход страницы", () => {
    expect(at(SAFARI, { pathname: "/sklad" })).toBeNull();
    expect(at(SAFARI, { method: "POST" })).toBeNull();
    expect(at(SAFARI, { extra: { "sec-fetch-dest": "empty" } })).toBeNull();
    expect(at(SAFARI, { extra: { rsc: "1" } })).toBeNull();
  });
});
