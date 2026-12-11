"use client";

// Открыли «PDF» — сразу системный диалог печати (там «Сохранить как PDF»).
// Один раз на загрузку страницы.
import { useEffect } from "react";

export default function AutoPrint() {
  useEffect(() => {
    const id = window.setTimeout(() => window.print(), 400);
    return () => window.clearTimeout(id);
  }, []);
  return null;
}
