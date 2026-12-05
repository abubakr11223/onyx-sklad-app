"use client";

// Мост «флеш-параметр → тост»: server actions делают redirect с ?photo=ok /
// ?leadErr=... — тут читаем их, показываем тост и ЧИСТИМ URL (replace), чтобы при
// перезагрузке тост не повторялся. Курируемый набор ключей (не глобальный ok/error,
// чтобы не дублировать баннеры страниц). useSearchParams требует Suspense (в layout).
import { useEffect, useRef } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { toast, type ToastVariant } from "@/components/ui/toast";
import { useLocale } from "@/lib/i18n/client";
import type { Locale } from "@/lib/i18n/locale";
import { leadErrorText, photoErrorText } from "@/lib/flash-errors";
import common from "@/i18n/common";

type Messages = (typeof common)["ru"];

type Rule = {
  key: string;
  variant: ToastVariant;
  // Ключ фиксированного текста в словаре, либо текст по КОДУ ошибки из
  // параметра (src/lib/flash-errors.ts) — на языке интерфейса.
  message: "flashPhotoSent" | "flashLeadSent" | "@photoErr" | "@leadErr";
};

const RULES: Rule[] = [
  { key: "photo", variant: "success", message: "flashPhotoSent" },
  { key: "photoErr", variant: "danger", message: "@photoErr" },
  { key: "lead", variant: "success", message: "flashLeadSent" },
  { key: "leadErr", variant: "danger", message: "@leadErr" },
];

function ruleMessage(r: Rule, raw: string, m: Messages, locale: Locale): string {
  if (r.message === "@photoErr") return photoErrorText(raw, locale);
  if (r.message === "@leadErr") return leadErrorText(raw, locale);
  return m[r.message];
}

export default function FlashToaster() {
  const sp = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const locale = useLocale();
  const m = common[locale];
  // Один показ на комбинацию параметров (StrictMode/повторные рендеры).
  const shown = useRef<string>("");

  useEffect(() => {
    const hits = RULES.filter((r) => sp.has(r.key));
    if (hits.length === 0) return;

    const signature = hits.map((r) => `${r.key}=${sp.get(r.key)}`).join("&");
    if (shown.current === signature) return;
    shown.current = signature;

    for (const r of hits) {
      const raw = sp.get(r.key) ?? "";
      // W9-A: photo=nodelivery must not look like success (was fixed "отправлен").
      if (r.key === "photo" && raw === "nodelivery") {
        toast(m.flashPhotoNoDelivery, "danger");
        continue;
      }
      toast(ruleMessage(r, raw, m, locale), r.variant);
    }

    // Убрать обработанные ключи из URL, остальные сохранить.
    const next = new URLSearchParams(sp.toString());
    for (const r of hits) next.delete(r.key);
    const qs = next.toString();
    router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
  }, [sp, router, pathname, m, locale]);

  return null;
}
