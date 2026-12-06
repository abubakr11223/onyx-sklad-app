"use client";

// F2-B — лист действий (iOS sheet) поверх kit Modal для экранов продаж.
// Что добавляет к Modal (kit не трогаем):
//  • стабильный onClose (useCallback): Modal держит onClose в зависимостях
//    эффекта фокуса — новая функция на каждый ре-рендер возвращала фокус на
//    первое поле при каждом нажатии клавиши в форме листа;
//  • серый фон тела листа (травертин), чтобы белые inset-списки внутри
//    читались как на экране (Modal сам белый);
//  • кнопка «Закрыть» внизу — на телефоне фон за листом почти не виден.
//  • закрывается сам, когда меняется URL (?ok= / ?err= после server action).

import { useCallback, useState, type ReactNode } from "react";
import { useSearchParams } from "next/navigation";
import Modal from "@/components/ui/Modal";
import Button from "@/components/ui/Button";
import { useLocale } from "@/lib/i18n/client";
import common from "@/i18n/common";

export function useSheetState(initial = false) {
  const [open, setOpen] = useState(initial);
  // Действие в листе завершилось редиректом — лист закрывается, итог виден
  // на странице. Ошибки форм с useActionState URL не меняют — лист остаётся.
  const spKey = useSearchParams()?.toString() ?? "";
  const [seenKey, setSeenKey] = useState(spKey);
  if (spKey !== seenKey) {
    setSeenKey(spKey);
    setOpen(false);
  }
  const close = useCallback(() => setOpen(false), []);
  const show = useCallback(() => setOpen(true), []);
  return { open, setOpen, close, show };
}

export default function Sheet({
  open,
  onClose,
  title,
  children,
  titleId,
}: {
  open: boolean;
  /** Должна быть стабильной (useSheetState().close). */
  onClose: () => void;
  title: ReactNode;
  children: ReactNode;
  /** id заголовка (несколько листов на странице — разные id). */
  titleId?: string;
}) {
  const c = common[useLocale()];
  return (
    <Modal open={open} onClose={onClose} title={title} size="lg" labelledById={titleId}>
      <div className="-mx-4 -mb-[max(1rem,env(safe-area-inset-bottom))] bg-travertine px-4 pt-4 pb-[max(1rem,env(safe-area-inset-bottom))] md:-mx-6 md:-mb-6 md:px-6 md:pb-6">
        {children}
        <Button type="button" variant="ghost" size="lg" className="w-full" onClick={onClose}>
          {c.close}
        </Button>
      </div>
    </Modal>
  );
}
