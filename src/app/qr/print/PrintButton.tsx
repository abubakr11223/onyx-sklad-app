"use client";
// ТЗ №20 G — кнопка «Печать»: открывает системный диалог печати браузера
// (§8.3: печать через браузер / PDF, без интеграции с принтером).
import { buttonClass } from "@/components/ui/Button";
import { useLocale } from "@/lib/i18n/client";
import common from "@/i18n/common";

export default function PrintButton({ disabled = false }: { disabled?: boolean }) {
  const c = common[useLocale()];
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={() => window.print()}
      className={buttonClass("primary", "lg", "w-full md:w-auto md:px-10")}
    >
      {c.print}
    </button>
  );
}
