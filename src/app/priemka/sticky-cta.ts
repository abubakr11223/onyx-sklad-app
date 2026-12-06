// U2 → F2-C — липкая панель главной кнопки формы (приёмка, правка партии,
// «Разбить»): тот же вид, что у BottomActionBar из набора (размытый
// травертин, без рамки), и на всех ширинах липкая:
//  • телефон — над нижним меню (--onyx-tabbar-h + безопасная зона);
//  • планшет/компьютер (нижнего меню нет) — у края экрана с безопасной зоной.
// Отрицательные поля повторяют поля страницы (p-4 / md:p-6), чтобы панель
// шла от края до края; на ≥1280 форма в колонке сетки — без выноса.
export const STICKY_CTA =
  "sticky z-30 -mx-4 flex items-center gap-2 bg-travertine/85 px-4 py-3 backdrop-blur-md [&>*]:min-w-0 " +
  "bottom-[calc(var(--onyx-tabbar-h)+env(safe-area-inset-bottom))] " +
  "md:bottom-0 md:-mx-6 md:px-6 md:pb-[calc(12px+env(safe-area-inset-bottom))] " +
  "xl:mx-0 xl:px-0";
