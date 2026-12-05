"use client";

// §7/§8 — индикатор офлайна. Склад — большая территория со слабым сигналом;
// складчику важно ВИДЕТЬ, что связи нет (тогда он знает: приёмка сохранится
// черновиком, продажа/бронь недоступны до связи). Липкая полоса сверху.
import { useEffect, useState } from "react";
import { useLocale } from "@/lib/i18n/client";
import common from "@/i18n/common";

export default function OfflineBanner() {
  const [offline, setOffline] = useState(false);
  const m = common[useLocale()];

  useEffect(() => {
    const update = () => setOffline(!navigator.onLine);
    update();
    window.addEventListener("online", update);
    window.addEventListener("offline", update);
    return () => {
      window.removeEventListener("online", update);
      window.removeEventListener("offline", update);
    };
  }, []);

  if (!offline) return null;
  return (
    <div
      role="status"
      className="sticky top-0 z-50 border-b border-amber/25 bg-amber-bg px-4 py-2 text-center text-sm font-medium text-amber"
    >
      {m.offline}
    </div>
  );
}
