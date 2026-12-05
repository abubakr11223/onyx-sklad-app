"use client";

// U2-B — «Отгрузить» с карточки камня (/k/…) открывает /otgruzki#s-<id>.
// Браузер прокручивает к якорю до гидратации, а роутер Next после неё может
// вернуть страницу наверх — прокручиваем к карточке ещё раз, после монтирования.

import { useEffect } from "react";

export default function ScrollToHash() {
  useEffect(() => {
    const id = decodeURIComponent(window.location.hash.slice(1));
    if (!id) return;
    const el = document.getElementById(id);
    if (!el) return;
    const t = window.setTimeout(() => el.scrollIntoView({ block: "start" }), 50);
    return () => window.clearTimeout(t);
  }, []);
  return null;
}
