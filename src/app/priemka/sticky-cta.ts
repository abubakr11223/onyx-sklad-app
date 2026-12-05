// U2 — липкая панель главной кнопки формы (приёмка, правка партии):
//  • телефон — над нижним меню (56px + безопасная зона);
//  • планшет ≥768 (нижнего меню нет) — у края экрана с безопасной зоной;
//  • мышь (desk:) — обычный поток, без панели.
// Отрицательные поля повторяют поля страницы (p-4 / md:p-6), чтобы
// панель шла от края до края.
export const STICKY_CTA =
  "sticky bottom-[calc(56px+env(safe-area-inset-bottom))] z-30 -mx-4 border-t border-line bg-marble px-4 py-3 " +
  "md:bottom-0 md:-mx-6 md:px-6 md:pb-[calc(12px+env(safe-area-inset-bottom))] " +
  "desk:static desk:mx-0 desk:border-0 desk:bg-transparent desk:p-0";
