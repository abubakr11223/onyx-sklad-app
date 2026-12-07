---
name: onyx-ui
description: Onyx design system — native-iOS look on Konsta UI with Onyx colours: exact tokens, component vocabulary (ListSection/ListRow, PageHeader, BottomActionBar…), role-hub app shell, form contracts and warehouse-field rules. Use whenever building or changing ANY user-facing screen, form, list or component in this repo, and before adding a new page.
---

# Onyx UI — native iOS on Konsta UI (F1, 2026-12)

The whole site looks like a native iOS app on every platform (iPhone, Android, iPad, desktop): **Konsta UI 5.6 (`konsta`, iOS theme everywhere)**, iOS system font, inset grouped lists, large titles, a glass tab bar — but **only Onyx colours**. The reference prototype is `p3` (Konsta-only flows).

Sources of truth: `src/app/globals.css` (Tailwind v4 `@theme` + Konsta theme import; there is **no** `tailwind.config.*`), `src/components/ui/*` (the kit), `src/components/ui/ios.ts` (Konsta class recipes for server components), `src/lib/hubs.ts` (role hubs). When code and this file disagree, the code wins — fix this file in the same change.

Never invent a colour, radius or font size that is not below.

---

## 1. Tokens (use the Tailwind utility, not the hex)

Konsta's iOS colour roles are remapped to Onyx in `globals.css` (`--color-brand-primary` = honey, `--color-ios-light-surface` = travertine, `--color-ios-*-surface-1` = cells, `--color-black` = ink).

| Token | Light | Dark (`.dark`) | Use for |
|---|---|---|---|
| `travertine` | `#F4F1EC` | `#16130F` (onyx-950) | grouped page background |
| `marble` | `#FFFFFF` | `#211D18` | cells, list blocks, cards, sheets |
| `ink` | `#1C1915` | `#F4F1EC` | text, headings |
| `ink-2` | `#6B6359` | `#B5AC9F` | secondary text, labels, section titles |
| `ink-3` | `#9A9184` | `#847B70` | placeholders, disabled |
| `line` | `#E2DCD2` | `#3A332B` | separators (`--k-hairline-color` too) |
| `stone-100` | `#EDE8E0` | `#2E2822` | skeleton, photo placeholder |
| `honey` | `#D4A24C` | same | **tint**: primary fill, active tab, focus ring, selected |
| `honey-ink` | `#8A5A14` | `#D4A24C` | honey as TEXT on white: links, active row, clear buttons |
| `honey-press` | `#C08F3D` | same | primary button pressed |
| `on-gold` | `#1C1915` | same | text on honey — **always dark, never white** |

Statuses (text + tint pair `bg-*-bg text-*`, lighter in dark): `malachite` (в наличии, готово), `amber` (к отгрузке, бронь), `carnelian` (долг, ошибка, удаление — the destructive colour), `slate` (шоу-рум, образец), `neutral` (архив). Aliases `success` / `warning` / `danger`.

**Dark theme** is real: class `dark` on `<html>` (Konsta `dark:` variant), set before first paint by `THEME_SCRIPT` (`src/lib/theme.ts`). Default «Авто» follows `prefers-color-scheme`, light otherwise; the choice (Авто / Светлая / Тёмная) lives in the profile sheet (`localStorage onyx-theme`). Because every token is remapped under `.dark`, pages built from tokens darken automatically — **never hard-code `bg-white`/`text-black`/hex**. Print forces black on white.

**Type.** iOS system stack `font-ios` (= `font-sans`): SF Pro on Apple, **Inter** elsewhere (next/font `--font-inter`). IBM Plex Mono (`font-mono`) only for block codes, batch numbers, stone codes and dimensions. Figures are tabular everywhere.
- Large title: `text-display` (34/41 bold on phone, 30/36 from 768px) — the page `<h1>`, use `PageHeader`.
- Cell title 17px; secondary line 15px `ink-2`; section title 17px semibold `ink-2`; footnote 13px.
- Field label 15px `ink-2` (13px with a mouse); field text 16px on touch, 14px with a mouse.

**Radii.** `rounded-field` 12px (fields), `rounded-badge` 8px, `rounded-card` 20px (inset list blocks, cards, dialogs), `rounded-full` for buttons, chips, tab bar, glass buttons, sheets `rounded-t-4xl` (2rem).

**Depth.** Cells are white on travertine with **no border and no shadow**; separators are Konsta hairlines (`hairline-b`) inset after the icon. `shadow-pop` only for floating menus, dialogs. Glass (Konsta `Glass`, `bg-ios-light-glass`) only for the shell: navbar buttons, tab bar, toasts.

**Forbidden:** blue/indigo/any non-Onyx colour (including Konsta's default iOS blue), white text on honey, emoji, sparkles/"AI" badges, decorative gradients outside the shell's glass, sparklines and invented percentages, greetings.

## 2. The kit — `src/components/ui/*` (reuse, never re-roll)

All primitives keep their old props API. Server-safe ones (no `"use client"`) get their look from Konsta class recipes in `ios.ts` (`iosButtonClass`, `LIST_ITEM`, `LIST_BLOCK`, `merge` = tailwind-merge); client-only ones use Konsta React components (they must render inside `KonstaRoot`, which the root layout provides).

- **Button** — Konsta iOS button: `primary` = fill honey + ink text · `secondary` = outline honey, honey-ink text · `ghost` = clear honey-ink · `danger` = tonal carnelian. Sizes: `lg` 52px/17px semibold (44px with a mouse) — the ONE main action; `md` 44px/17px (36px/15px mouse); `sm` 36px. `pending` = spinner + disabled. `buttonClass(variant, size, extra)` for `<Link>`. Caller classes win (tailwind-merge).
- **SubmitButton** (useFormStatus) for every `<form action>` submit; **ConfirmSubmitButton** — destructive submit: opens a Konsta iOS alert dialog («Отмена» / «Подтвердить» in carnelian) and then submits the form with that very button (`requestSubmit(button)`). Prefer an undo toast when the action is reversible.
- **Field** — iOS list-input look: label above (15px ink-2, 13px mouse), filled pill field `bg-ink/[0.06]` without border, honey focus ring, carnelian ring + 13px carnelian error. `required` → carnelian `*`. `suffix` unit inside. Exports `inputClass` (also for `<select>`/`<textarea>`), `labelClass`, `hintClass`, `errorClass`, `requiredMark`.
- **ListSection / ListRow / RowIcon** (`List.tsx`) — THE building block (Konsta `List strong inset` + `ListItem`): `ListSection title footer titleAfter` = section title + white rounded block; `ListRow` = `media` (icon / thumbnail), `title`, `subtitle`, `header`, `after` (count, status, money — tabular), `chevron` (default on links), `href` (next/link) | `onClick`, `active` (honey tint), `tone`, `dense` (compact with a mouse). `RowIcon` = Settings-style 30px tinted square. Use for hubs, detail pages (key/value rows), settings, short lists.
- **PageHeader** — large title `h1` + subtitle + actions. The navbar collapses it into a small centred title on scroll automatically — do not add another title or a back link.
- **Card** — inset block (`rounded-card bg-marble p-4 md:p-5`, `cardClass`); for free-form content that is not rows.
- **Kpi** — iOS large-number cell. **Badge** (status pill) and **Chip** / `chipClass(active)` (Konsta Chip — filters). **Alert** (tinted block, icon + text; danger → role=alert). **EmptyState** (17px title + text + action, verbatim texts). **Skeleton** (stone-100 pulse). **CollapsibleList** (iOS disclosure on `<details>`).
- **SegmentedControl** (radios) and **Tabs** (links + counts) — Konsta Segmented look: grey track, white selected pill. Tabs scroll horizontally when long.
- **Modal** — phone: Konsta Sheet (bottom, grabber, safe area); ≥768px: centred dialog 480/640px. Esc, backdrop, focus, scroll lock, portal.
- **toast(msg, variant, { action })** — Konsta Toast (glass pill above the tab bar); `action: { label: t.undo /* «Отменить» */, onClick }` for undo.
- **PhotoGrid / PhotoTile** — 2 columns phone, 3 tablet, 4 desktop; square rounded photos + caption.
- **BottomActionBar** — sticky main action above the tab bar (`--onyx-tabbar-h` + safe area), blurred travertine.
- **Stepper** — iOS «− | +» with a hidden `name` input for plain forms.
- **Tables** — `.onyx-table-wrap` + `.onyx-table` restyled (white block, 15px, hairline rows). Use tables **only ≥1280px**; below that render the same data as `ListSection`/`ListRow` (pattern: `hidden xl:block` table + `xl:hidden` list).
- **SearchResults** + `Highlight` — dropdown results (iOS menu look).

### Touch vs mouse — sizes follow the pointer, not the width

`@custom-variant desk (@media (hover: hover) and (pointer: fine))`. Control sizes step down only with `desk:` (an iPad with a finger gets phone sizes). Touch: controls ≥44px, field text ≥16px (iOS zoom). Layout (sidebar vs tab bar, columns, gutters) stays width-based `md:`/`xl:`.

## 3. Shell — role hubs (`src/lib/hubs.ts`, `src/components/shell/*`)

`layout.tsx`: `<KonstaRoot>` (Konsta `App theme="ios" safeAreas`) → `OfflineBanner` → **AppShell** (only when logged in) → Toaster etc. Pages stay server components.

**Hubs per role** (bottom tabs on phone, sidebar groups on iPad/desktop):
- кладовщик / зав. складом — Сегодня · Приёмка · Отгрузка · Камни (+ QR button in navbar)
- менеджер — Сегодня · Камни · Продажи · Клиенты (+ QR)
- владелец — Сегодня · Камни · Продажи · Клиенты · Отчёты (+ QR); **«Управление»** (сотрудники, Telegram-бот, импорт) from the avatar → profile sheet
- партнёр — Каталог · Мои заявки

Every section a role can see lands in **exactly one** hub (`SECTION_HUBS` candidates in order; unknown sections fall into the last tab hub — nothing gets lost; guarded by `src/tests/nav-role-tabs.test.tsx`). Tab target: «Сегодня» → `/`; one-section hub → that section; otherwise the hub page `/hub/<key>` (`src/app/hub/[hub]/page.tsx`: hub tasks with counts from `loadHomeTasks` + section rows). **Existing URLs never change.** Adding a section: add it to `NAV_DEFS` (nav-items), `NAV_REQUIRED_CAPABILITY` (nav-access) and `SECTION_HUBS` (hubs) + RU/UZ labels.

- **Phone <768:** Konsta Navbar (sticky, safe-area top; glass back button on inner pages — history back if navigated in-app, else `parentHref`; right: QR for warehouse/manager/owner + avatar). The page's own `h1` is the large title; the small centred title fades in when it scrolls under the bar. Bottom: Konsta Tabbar (floating glass pill, filled icon + honey-ink label when active). Content bottom padding = `--onyx-tabbar-h` (80px) + safe area.
- **Tablet 768–1279:** iPad split view — fixed sidebar `--onyx-sidebar-w` (280px; 300 at ≥1280) on travertine: «Onyx», profile cell, «Сегодня», then each hub as a section title + inset list of its sections; active row honey tint. No tab bar. No back button on sidebar-level sections.
- **Desktop ≥1280:** same sidebar; content column `max-w-[1200px]`; forms keep `max-w-[760px]`.
- **Profile sheet** (avatar / profile cell): account, «Управление» rows (owner), language RU|UZ, appearance Авто/Светлая/Тёмная, «Выйти». Esc closes.
- **QR sheet**: type the label code or scan with the camera (BarcodeDetector where present, else jsQR on video frames — iPhone Safari, app WebView; `src/lib/qr-scan.ts`) → `/k/<CODE>`.
- Native app (Capacitor): `body[data-shell]` → the navbar owns the top safe area; `NativeAppBridge` switches status-bar icons with the theme.
- Sticky CTAs inside pages must sit at `bottom-[calc(var(--onyx-tabbar-h)+env(safe-area-inset-bottom))]` (or use `BottomActionBar`).
- Shell chrome carries `onyx-shell-chrome` (hidden in print).

Page skeleton:

```tsx
<main className="max-w-[760px] p-4 pb-12 md:p-6 xl:p-8">
  <PageHeader title={t.title} subtitle={…} actions={…} />
  <ListSection title={t.section}>
    <ListRow href="/klienty/12" title="ООО Ривьера" subtitle="+998 …" after={<Badge variant="danger">$400</Badge>} />
  </ListSection>
  <BottomActionBar><SubmitButton size="lg" className="flex-1">{t.save}</SubmitButton></BottomActionBar>
</main>
```

---

## 4. Forms — the contract

These rules exist because each was a real, shipped bug.

1. **Never lose typed input.** React 19 resets uncontrolled fields after every action call. Use the controlled + `useActionState` pattern from `SaleForm` / `IntakeForm` / `SellSampleForm`: values live in one `values` state object; the decision to clear is a pure function of the server result (see `src/app/bron/reserve-form-values.ts`), applied during render — not in an effect.
2. **Render every error you set.** A field error set on a step the user cannot see is the same as silence. Page-level failures go to an `Alert`; field errors go through `Field`.
3. **No optimistic success.** Never toast «готово» from `onSubmit`. Success comes from the server result or the post-redirect banner.
4. **Guard double submission on the server**, not only in the UI. Disable the button while pending (`SubmitButton`) *and* carry a `mutationId` receipt. A double tap must never create two rows.
5. **Money and dimensions have one parser each.** Prices: `parseBoundedDecimal` / `validateSalePayment`; thickness: `parseThicknessCm`. Never `Number(raw)`. Currency and payment method are required.
6. **Destructive actions confirm, and reversible ones say so.** `ConfirmSubmitButton` (iOS alert) or a two-step reveal, and enforce the confirmation **server-side**. If an action can be undone, ship the undo (toast action «Отменить») in the same change.

---

## 5. Data presentation

1. **Numbers line up.** Every quantity, area, price and dimension is tabular (`.tnum`) and right-aligned — in a table column or in `ListRow after`.
2. **Phone = lists, wide = tables.** Rows of the same shape are `ListSection`/`ListRow` below 1280px and an `.onyx-table` from 1280px.
3. **Lists that grow get keyset pagination** (sort key + id, ~50, «Показать ещё» keeps filters in the URL). Reference: `/dolzhniki`, `src/lib/shipments.ts`, `src/lib/leads.ts`.
4. **Totals stay global** — sum the whole result set, never the page.
5. **Show the stone** — stone lists carry a photo (PhotoGrid / ListRow media); no photo → marked placeholder with «запросить фото».
6. **Availability comes from the shared helpers only** — `src/lib/batch-remainders.ts`, `src/lib/volume-holds.ts`.
7. **UZS and USD are never summed.** Group by currency.

---

## 6. The warehouse-field rules

Phone, outdoors, sun, gloves, dusty hands.

- Touch targets ≥44px; the main action is `Button size="lg"` (52px), sticky at the bottom (`BottomActionBar`).
- Numeric fields set `inputMode` (`decimal` / `numeric`), never `type="number"`.
- One primary action per screen. A long form is a sequence of short steps.
- Offline is honest: the «нужен интернет» banner is correct. Never queue sales/reservations offline.

---

## 7. Copy (RU + UZ)

- Every new string goes into `src/i18n/*` for both `ru` and `uz` (`uz: typeof ru`, Latin script, ‘ ’ apostrophes — docs/i18n.md). Shell/kit strings: `src/i18n/hubs.ts`.
- Name things as the worker says them: «плита», «остаток», «бой», «партия», «ориентир».
- Buttons say what happens («Принять партию», «Снять бронь»); errors say what went wrong and what to do.

---

## 8. Checklist before you call a screen done

- [ ] Only tokens above — no hex, no `bg-white`/`text-black`; checked in light **and** dark
- [ ] `PageHeader` large title; no own back link (the navbar has it)
- [ ] Lists as `ListSection`/`ListRow` on phone; tables only ≥1280
- [ ] `loading.tsx` and `error.tsx` exist; empty state written
- [ ] Failed submit keeps every typed value; error visible where the user is
- [ ] Submit disabled while pending; server-side idempotency for writes
- [ ] Works at 390 / 820 / 1440 without horizontal scroll; targets ≥44px on touch
- [ ] Sticky actions clear the tab bar (`--onyx-tabbar-h`) and the safe area
- [ ] Focus ring visible (`focus-visible:ring-honey/40`)
- [ ] New section placed in a hub (`SECTION_HUBS`), RU + UZ labels
- [ ] Role gate on the page **and** on every server action (deny by default)
