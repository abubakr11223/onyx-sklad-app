"use client";

// Push на телефон (только внутри приложения Android/iOS, Capacitor). В браузере
// ничего не делает и плагины не грузит.
//
//  • спрашивает разрешение (один раз — дальше система помнит ответ) и
//    регистрирует телефон: FCM-токен уходит на /api/push/token за вошедшим;
//  • нажатие на push открывает раздел уведомления (data.href);
//  • push при открытом приложении — колокольчик обновляется сразу.
//
// Android: если в сборке нет Firebase (google-services.json), плагин при
// регистрации роняет приложение — поэтому сначала спрашиваем оболочку
// (OnyxPushPlugin.java), готова ли она. Старые сборки без плагинов — тихо мимо.

import { useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import { PUSH_TOKEN_URL, pushHref, pushPlatform } from "@/lib/push-client";
import { SHELL_COUNTS_REFRESH } from "@/components/shell/useShellCounts";

type CapacitorGlobal = { isNativePlatform?: () => boolean; getPlatform?: () => string };

export default function PushRegistrar() {
  const router = useRouter();
  const routerRef = useRef(router);
  useEffect(() => {
    routerRef.current = router;
  }, [router]);

  useEffect(() => {
    const platform = pushPlatform((window as unknown as { Capacitor?: CapacitorGlobal }).Capacitor);
    if (!platform) return;
    let cancelled = false;
    const handles: { remove: () => Promise<void> }[] = [];

    (async () => {
      if (platform === "android") {
        const { registerPlugin } = await import("@capacitor/core");
        const shell = registerPlugin<{ available(): Promise<{ value: boolean }> }>("OnyxPush");
        const ready = await shell.available().then((r) => r.value === true, () => false);
        if (!ready || cancelled) return;
      }
      const { PushNotifications } = await import("@capacitor/push-notifications");
      handles.push(
        await PushNotifications.addListener("registration", ({ value }) => {
          void fetch(PUSH_TOKEN_URL, {
            method: "POST",
            credentials: "same-origin",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ token: value, platform }),
          }).catch(() => {});
        }),
        await PushNotifications.addListener("registrationError", (e) => {
          console.warn("[push] регистрация:", e.error);
        }),
        await PushNotifications.addListener("pushNotificationReceived", () => {
          window.dispatchEvent(new Event(SHELL_COUNTS_REFRESH));
        }),
        await PushNotifications.addListener("pushNotificationActionPerformed", (a) => {
          routerRef.current.push(pushHref(a.notification?.data));
        }),
      );
      if (cancelled) {
        for (const h of handles) void h.remove().catch(() => {});
        return;
      }
      let perm = await PushNotifications.checkPermissions();
      if (perm.receive === "prompt" || perm.receive === "prompt-with-rationale") {
        perm = await PushNotifications.requestPermissions();
      }
      if (perm.receive !== "granted" || cancelled) return;
      await PushNotifications.register();
    })().catch(() => {
      // Сборка без плагина push / без Firebase — приложение работает без push.
    });

    return () => {
      cancelled = true;
      for (const h of handles) void h.remove().catch(() => {});
    };
  }, []);

  return null;
}
