// M1 — `npm run cap:sync [-- android|ios] [--release]`.
// Готовит то, что Capacitor кладёт внутрь приложения, и синхронизирует
// нативные проекты (docs/mobile-app.md):
//  1. адрес сайта из CAP_SERVER_URL (для --release — обязателен);
//  2. mobile/www/: index.html (запасная, обычно не видна) и offline.html —
//     копия public/offline.html, кнопка «Повторить» ведёт на сайт;
//  3. iOS: WKAppBoundDomains в ios/App/App/Info.plist = [хост сайта, localhost]
//     (без этого в WKWebView не работает service worker);
//  4. `npx cap sync [платформа]`.
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { resolveServerUrl } from "../capacitor.config";

const ROOT = join(__dirname, "..");
const args = process.argv.slice(2);
const release = args.includes("--release");
const platform = args.find((a) => a === "android" || a === "ios");

if (release && !process.env.CAP_SERVER_URL?.trim()) {
  console.error(
    "CAP_SERVER_URL не задан. Для релизной сборки укажите адрес сайта, например:\n" +
      "  CAP_SERVER_URL=https://onyx-sklad-app.vercel.app npm run android:apk",
  );
  process.exit(1);
}

const serverUrl = resolveServerUrl();
const host = new URL(serverUrl).hostname;
console.log(`[cap:sync] сайт: ${serverUrl}`);

// 2. mobile/www
const www = join(ROOT, "mobile/www");
mkdirSync(www, { recursive: true });
const jsUrl = JSON.stringify(serverUrl).replace(/</g, "\\u003c");
writeFileSync(
  join(www, "index.html"),
  `<!doctype html><html lang="ru"><head><meta charset="utf-8">` +
    `<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">` +
    `<title>Onyx</title><style>html,body{margin:0;height:100%;background:#16130F}</style></head>` +
    `<body><script>location.replace(${jsUrl});</script></body></html>\n`,
);
const offline = readFileSync(join(ROOT, "public/offline.html"), "utf8");
const marker = "<script>\n(function () {";
if (!offline.includes(marker)) throw new Error("public/offline.html: не найден основной <script>");
writeFileSync(
  join(www, "offline.html"),
  offline.replace(marker, `<script>window.ONYX_APP = { retryUrl: ${jsUrl} };</script>\n${marker}`),
);

// 3. iOS App-Bound Domains
const plistPath = join(ROOT, "ios/App/App/Info.plist");
if (existsSync(plistPath)) {
  const plist = readFileSync(plistPath, "utf8");
  const domains = [host, "localhost"]
    .map((d) => `\t\t<string>${d}</string>`)
    .join("\n");
  const block = `<key>WKAppBoundDomains</key>\n\t<array>\n${domains}\n\t</array>`;
  const re = /<key>WKAppBoundDomains<\/key>\s*<array>[\s\S]*?<\/array>/;
  if (!re.test(plist)) throw new Error("Info.plist: нет ключа WKAppBoundDomains");
  writeFileSync(plistPath, plist.replace(re, block));
  console.log(`[cap:sync] iOS WKAppBoundDomains: ${host}, localhost`);
}

// 4. Capacitor
execFileSync("npx", ["cap", "sync", ...(platform ? [platform] : [])], {
  cwd: ROOT,
  stdio: "inherit",
});
