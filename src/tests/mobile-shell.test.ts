// M1 — оболочка Android/iOS и страница «нет интернета»: статические файлы,
// которые не импортируют словарь и не проходят через сборку Next, сверяются
// здесь, чтобы правка в одном месте не разошлась с другим.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import offline from "@/i18n/offline";
import config, { APP_ID, DEFAULT_SERVER_URL, resolveServerUrl } from "../../capacitor.config";

const read = (p: string) => readFileSync(join(process.cwd(), p), "utf8");

describe("public/offline.html", () => {
  const html = read("public/offline.html");
  for (const locale of ["ru", "uz"] as const) {
    it(`тексты ${locale} совпадают со словарём src/i18n/offline.ts`, () => {
      const m = offline[locale];
      for (const key of ["pageTitle", "pageBody", "retry", "appErrorTitle", "appErrorBody"] as const) {
        expect(html, `${locale}.${key}`).toContain(JSON.stringify(m[key]).slice(1, -1));
      }
    });
  }
  it("приложение: сам повторяет (не больше 2 раз в минуту), назад — на прежнюю страницу", () => {
    expect(html).toContain("onyx-error-retries");
    expect(html).toContain("tries.length < 2");
    expect(html).toContain("history.back()");
  });
  it("без внешних файлов (работает без сети)", () => {
    expect(html).not.toMatch(/<(link|script)[^>]+(href|src)=/i);
  });
  it("основной <script> на месте — scripts/cap-sync.ts вставляет перед ним адрес сайта", () => {
    expect(html).toContain("<script>\n(function () {");
  });
});

describe("capacitor.config.ts", () => {
  it("id и сайт по умолчанию", () => {
    expect(config.appId).toBe(APP_ID);
    expect(config.appName).toBe("Onyx");
    expect(resolveServerUrl(undefined)).toBe(DEFAULT_SERVER_URL);
    expect(resolveServerUrl("")).toBe(DEFAULT_SERVER_URL);
  });
  it("CAP_SERVER_URL: только https (http — лишь локальная сеть), без хвоста", () => {
    expect(resolveServerUrl(" https://onyx.uz/ ")).toBe("https://onyx.uz");
    expect(resolveServerUrl("https://onyx.uz/some/path")).toBe("https://onyx.uz");
    expect(resolveServerUrl("http://192.168.1.10:3000")).toBe("http://192.168.1.10:3000");
    expect(() => resolveServerUrl("http://onyx.uz")).toThrow();
    expect(() => resolveServerUrl("onyx")).toThrow();
  });
  it("переходы — только на свой сайт; страница ошибки — своя", () => {
    const host = new URL(config.server!.url!).hostname;
    expect(config.server!.allowNavigation).toEqual([host]);
    expect(config.server!.errorPath).toBe("offline.html");
    expect(config.ios!.limitsNavigationsToAppBoundDomains).toBe(true);
  });
});

describe("нативные проекты", () => {
  it("Android: только камера (сканер QR), сеть и push, камера доступна через <queries>", () => {
    const manifest = read("android/app/src/main/AndroidManifest.xml");
    const perms = [...manifest.matchAll(/<uses-permission android:name="([^"]+)"/g)].map((m) => m[1]);
    expect(perms).toEqual([
      "android.permission.CAMERA",
      "android.permission.INTERNET",
      "android.permission.POST_NOTIFICATIONS",
    ]);
    expect(manifest).toContain("android.media.action.IMAGE_CAPTURE");
    expect(manifest).toContain('android:allowBackup="false"');
    // Файлы (отчёты, текстуры, документы) скачивает оболочка — WebView сам не умеет.
    expect(read("android/app/src/main/java/uz/onyx/sklad/MainActivity.java")).toContain("setDownloadListener");
  });
  it("Android: id из capacitor.config, ключ подписи только из окружения", () => {
    const gradle = read("android/app/build.gradle");
    expect(gradle).toContain("applicationId capAppId");
    expect(gradle).toContain("System.getenv('CM_KEYSTORE_PATH')");
    expect(gradle).not.toMatch(/storePassword\s+['"]/);
  });
  it("iOS: App-Bound Domains с хостом сайта и localhost, описания камеры/фото", () => {
    const plist = read("ios/App/App/Info.plist");
    expect(plist).toMatch(/<key>WKAppBoundDomains<\/key>\s*<array>\s*<string>[^<]+<\/string>\s*<string>localhost<\/string>/);
    expect(plist).toContain("NSCameraUsageDescription");
    expect(plist).toContain("NSPhotoLibraryUsageDescription");
  });
  it("iOS: тот же Bundle ID", () => {
    expect(read("ios/App/App.xcodeproj/project.pbxproj")).toContain(`PRODUCT_BUNDLE_IDENTIFIER = ${APP_ID};`);
  });
});

describe("push (FCM) в оболочке", () => {
  it("плагин push подключён в Android и iOS (как после cap sync)", () => {
    expect(read("android/capacitor.settings.gradle")).toContain("@capacitor/push-notifications/android");
    expect(read("android/app/capacitor.build.gradle")).toContain("implementation project(':capacitor-push-notifications')");
    expect(read("ios/App/CapApp-SPM/Package.swift")).toContain('.product(name: "CapacitorPushNotifications"');
  });
  it("Android: без google-services.json сборка идёт без Firebase; оболочка говорит, готов ли push", () => {
    const gradle = read("android/app/build.gradle");
    expect(gradle).toMatch(/googleServicesJson\.exists\(\)[\s\S]*apply plugin: 'com\.google\.gms\.google-services'/);
    expect(read("android/app/src/main/java/uz/onyx/sklad/MainActivity.java")).toContain(
      "registerPlugin(OnyxPushPlugin.class)",
    );
    expect(read("android/app/src/main/java/uz/onyx/sklad/OnyxPushPlugin.java")).toContain('"google_app_id"');
  });
  it("iOS: aps-environment, токен APNs → FCM в AppDelegate, plist Firebase — по наличию", () => {
    expect(read("ios/App/App/App.entitlements")).toContain("<key>aps-environment</key>");
    const pbx = read("ios/App/App.xcodeproj/project.pbxproj");
    expect(pbx).toContain("CODE_SIGN_ENTITLEMENTS = App/App.entitlements;");
    expect(pbx).toContain("APS_ENVIRONMENT = production;");
    expect(pbx).toContain("productName = FirebaseMessaging;");
    expect(pbx).toContain('if [ -f \\"$PLIST\\" ]');
    const delegate = read("ios/App/App/AppDelegate.swift");
    expect(delegate).toContain("didRegisterForRemoteNotificationsWithDeviceToken");
    expect(delegate).toContain("didFailToRegisterForRemoteNotificationsWithError");
    expect(delegate).toContain("Messaging.messaging().apnsToken = deviceToken");
    expect(delegate).toContain('Bundle.main.path(forResource: "GoogleService-Info", ofType: "plist") != nil');
  });
  it("Codemagic кладёт файлы Firebase из base64-переменных, в репозитории их нет", () => {
    const yml = read("codemagic.yaml");
    expect(yml).toContain("GOOGLE_SERVICES_JSON_BASE64");
    expect(yml).toContain("> android/app/google-services.json");
    expect(yml).toContain("GOOGLE_SERVICE_INFO_PLIST_BASE64");
    expect(yml).toContain("> ios/App/App/GoogleService-Info.plist");
    const ignore = read(".gitignore");
    expect(ignore).toContain("android/app/google-services.json");
    expect(ignore).toContain("ios/App/App/GoogleService-Info.plist");
  });
  it("iOS показывает push и при открытом приложении", () => {
    expect(config.plugins?.PushNotifications).toEqual({ presentationOptions: ["badge", "sound", "alert"] });
  });
});
