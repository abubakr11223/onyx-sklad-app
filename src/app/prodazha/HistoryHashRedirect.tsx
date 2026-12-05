"use client";

// U2-C — старые ссылки «/prodazha#sales» (история продаж жила под формой)
// ведут во вкладку «История». Хэш сервер не видит — переводим на клиенте.

import { useEffect } from "react";
import { useRouter } from "next/navigation";

export default function HistoryHashRedirect() {
  const router = useRouter();
  useEffect(() => {
    if (window.location.hash === "#sales") router.replace("/prodazha?view=history");
  }, [router]);
  return null;
}
