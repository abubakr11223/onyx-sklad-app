// ТЗ №20 G (§8.3) — печать QR-этикеток.
//
// /qr/print?codes=ONX-..,ONX-..&format=a4|stand|label  (или повторяющийся ?code=)
//   • a4    — лист A4 на 12 этикеток (3 × 4) с линиями реза;
//   • stand — табличка для витрины шоу-рума: одна на лист A4, QR 100 мм (W1-C);
//   • label — одна этикетка 60×40 мм на страницу (термопринтер).
// /qr/print?all=1&page=N — все этикетки склада (lib/qr-reprint.ts) страницами
// по QR_PRINT_MAX: одна кнопка, чтобы перепечатать всё разом.
// Печать — через браузер (⌘/Ctrl+P или кнопка «Печать»): при печати на бумаге
// остаются только этикетки — меню, нижняя панель, тосты и кнопки скрыты
// правилами ниже. Правила живут в <style> этой страницы, поэтому на другие
// страницы (накладные и т. п.) не влияют.
// QR — inline-SVG с сервера (lib/qr.ts), тихая зона 4 модуля, без внешних
// сервисов. Размер QR на бумаге — не меньше 30 мм (§8.3, «не меньше 3×3 см»).
//
// Язык: сама этикетка/табличка (то, что уходит на бумагу) — всегда по-русски
// (QR_LABEL_LOCALE, решение владельца). Заголовок, кнопки, выбор формата и
// предупреждения вокруг (print:hidden) — на языке сотрудника.
//
// Доступ (§15): весь персонал — canPrintQr. Партнёр — нет.
import type { Metadata } from "next";
import Link from "next/link";
import { db } from "@/lib/db";
import { getCapabilities } from "@/lib/session";
import {
  QR_A4_PER_SHEET,
  QR_LABEL_LOCALE,
  QR_PRINT_FORMATS,
  QR_PRINT_MAX,
  loadQrLabels,
  parseQrPrintParams,
  publicBaseUrl,
  qrPrintHref,
  qrSvg,
  stoneCodeUrl,
  type QrLabel,
  type QrPrintFormat,
} from "@/lib/qr";
import { loadAllStockCodes } from "@/lib/qr-reprint";
import Alert from "@/components/ui/Alert";
import NoAccess from "@/components/NoAccess";
import PrintButton from "./PrintButton";
import { getLocale } from "@/lib/i18n/server";
import qrPrint from "@/i18n/qr-print";

export const dynamic = "force-dynamic";
export async function generateMetadata(): Promise<Metadata> {
  return { title: qrPrint[await getLocale()].metaTitle };
}

const LOGO_SRC = "/logo/onyx-sphere.jpg";

// Бумага всегда белая, текст чёрный — это не экранная тема, а этикетка.
const LABEL_CSS = `
.qr-sheet { display: flex; flex-wrap: wrap; gap: 4mm; }
.qr-label {
  box-sizing: border-box; background: #fff; color: #000;
  display: flex; overflow: hidden; break-inside: avoid; page-break-inside: avoid;
  font-family: var(--font-sans);
  -webkit-print-color-adjust: exact; print-color-adjust: exact;
}
.qr-label--label { width: 60mm; height: 40mm; padding: 1.5mm; gap: 1.5mm; align-items: center; }
.qr-label--label .qr-code { width: 34mm; height: 34mm; flex: none; }
.qr-label--label .qr-text { font-size: 2.3mm; }
.qr-label--a4 { width: 64mm; height: 68mm; padding: 2.5mm; flex-direction: column; align-items: center; gap: 1mm; }
.qr-label--a4 .qr-code { width: 35mm; height: 35mm; flex: none; }
.qr-label--a4 .qr-text { font-size: 2.7mm; text-align: center; align-items: center; }
/* Длинные названия не выталкивают код за край этикетки. */
.qr-label--a4 .qr-name, .qr-label--label .qr-name,
.qr-label--label .qr-muted { display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; overflow: hidden; }
.qr-label--a4 .qr-muted { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 100%; }
.qr-label--stand {
  width: 180mm; max-width: 100%; min-height: 250mm; padding: 12mm;
  flex-direction: column; align-items: center; justify-content: center; gap: 6mm;
}
.qr-label--stand .qr-code { width: 100mm; height: 100mm; max-width: 100%; flex: none; }
.qr-label--stand .qr-text { font-size: 5mm; text-align: center; align-items: center; gap: 1.5mm; }
.qr-label--stand .qr-name { font-size: 2em; line-height: 1.1; }
.qr-label--stand .qr-brand img { width: 9mm; height: 9mm; }
.qr-label--stand .qr-hint { font-size: 0.8em; margin-top: 3mm; }
.qr-code svg { width: 100%; height: 100%; display: block; }
.qr-text { display: flex; flex-direction: column; gap: 0.4mm; min-width: 0; line-height: 1.15; }
.qr-name { font-weight: 600; font-size: 1.15em; overflow-wrap: anywhere; }
.qr-muted { opacity: 0.8; overflow-wrap: anywhere; }
.qr-codeline {
  font-family: var(--font-mono); font-weight: 500;
  letter-spacing: 0.04em; font-variant-numeric: tabular-nums; margin-top: 0.6mm;
}
.qr-brand { display: flex; align-items: center; gap: 1mm; font-weight: 600; letter-spacing: 0.12em; font-size: 0.9em; }
.qr-brand img { width: 4mm; height: 4mm; border-radius: 50%; }
@media screen {
  .qr-label { border: 1px dashed var(--color-line-strong); border-radius: 2mm; }
}
@media print {
  /* Только этикетки: меню, нижняя панель, тосты, баннеры — прочь. */
  body > *:not(:has(.qr-print-root)) { display: none !important; }
  body > div:has(.qr-print-root) { padding: 0 !important; margin: 0 !important; min-height: 0 !important; }
  .qr-print-root { margin: 0 !important; padding: 0 !important; max-width: none !important; }
  .qr-sheet { gap: 0; }
}
`;

const PRINT_CSS: Record<QrPrintFormat, string> = {
  label: `@media print {
  @page { size: 60mm 40mm; margin: 0; }
  .qr-label--label { break-after: page; page-break-after: always; }
}`,
  a4: `@media print {
  @page { size: A4; margin: 8mm; }
  .qr-sheet { display: grid; grid-template-columns: repeat(3, 64mm); grid-auto-rows: 68mm; gap: 1mm; }
  .qr-label--a4 { border: 0.2mm dashed #9a9184; }
  .qr-page-break { break-after: page; page-break-after: always; }
}`,
  stand: `@media print {
  @page { size: A4; margin: 15mm; }
  .qr-sheet { display: block; }
  .qr-label--stand { width: 100%; min-height: 0; height: 262mm; padding: 0; margin: 0 auto; }
  .qr-label--stand:not(:last-child) { break-after: page; page-break-after: always; }
}`,
};

type Props = {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

export default async function QrPrintPage({ searchParams }: Props) {
  const [caps, locale] = await Promise.all([getCapabilities(), getLocale()]);
  const m = qrPrint[locale];
  if (!caps.canPrintQr) {
    return (
      <main className="mx-auto w-full max-w-[1200px] p-4 pb-12 md:p-6 xl:p-8">
        <NoAccess />
      </main>
    );
  }

  const sp = await searchParams;
  const params = parseQrPrintParams(sp);
  const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
  // «Все этикетки склада»: коды берём из БД, а не из адреса; страницами.
  const all = one(sp.all) === "1";
  let allTotal = 0;
  let pages = 1;
  let pageNo = 1;
  if (all) {
    const allCodes = await loadAllStockCodes(db);
    allTotal = allCodes.length;
    pages = Math.max(1, Math.ceil(allTotal / QR_PRINT_MAX));
    const asked = Number.parseInt(one(sp.page) ?? "1", 10);
    pageNo = Number.isFinite(asked) ? Math.min(Math.max(1, asked), pages) : 1;
    params.codes = allCodes.slice((pageNo - 1) * QR_PRINT_MAX, pageNo * QR_PRINT_MAX);
    params.invalid = 0;
    params.truncated = 0;
  }
  const allHref = (f: QrPrintFormat, p: number) => `/qr/print?all=1&format=${f}&page=${p}`;
  // Данные этикетки (единицы, «Бой»/«Остаток») — для бумаги, всегда RU.
  const labels = await loadQrLabels(db, params.codes, QR_LABEL_LOCALE);
  const base = publicBaseUrl();
  const svgs = await Promise.all(labels.map((l) => qrSvg(stoneCodeUrl(l.code, base))));
  const missing = params.codes.length - labels.length;
  const format = params.format;

  // A4: по 12 на лист — каждый лист отдельной сеткой, чтобы разрыв страницы
  // приходился ровно между листами.
  const sheets: number[][] = [];
  if (format === "a4") {
    for (let i = 0; i < labels.length; i += QR_A4_PER_SHEET) {
      sheets.push(labels.slice(i, i + QR_A4_PER_SHEET).map((_, j) => i + j));
    }
  }

  return (
    <main className="qr-print-root mx-auto w-full max-w-[1200px] p-4 pb-12 md:p-6 xl:p-8">
      <style>{LABEL_CSS + PRINT_CSS[format]}</style>

      <div className="mb-6 print:hidden">
        <h1 className="text-display font-bold text-ink">{m.title}</h1>
        {all && <p className="mt-1 text-[15px] text-ink-2">{m.allIntro(allTotal)}</p>}
        <p className="mt-1 text-[15px] text-ink-2">
          {labels.length > 0 ? (
            <>
              {m.labelsCount} <span className="tnum">{labels.length}</span>.
            </>
          ) : (
            m.noLabels
          )}
        </p>

        <div className="mt-4 flex flex-col gap-3 md:flex-row md:items-center">
          {/* F2-A — формат как сегмент-контрол iOS (ссылки: без JS). */}
          <nav className="flex rounded-full bg-ink/[0.06] p-1 md:inline-flex">
            {QR_PRINT_FORMATS.map((f) => (
              <Link
                key={f}
                href={all ? allHref(f, pageNo) : qrPrintHref(params.codes, f)}
                aria-current={f === format ? "page" : undefined}
                className={
                  "flex min-h-11 flex-1 items-center justify-center rounded-full px-4 text-center text-[15px] leading-tight transition-colors md:flex-none " +
                  (f === format ? "bg-marble font-semibold text-ink shadow-sm" : "text-ink-2 active:bg-ink/[0.06]")
                }
              >
                {m.format[f]}
              </Link>
            ))}
          </nav>
          <PrintButton disabled={labels.length === 0} />
        </div>

        {all && pages > 1 && (
          <nav className="mt-4 flex items-center gap-3 text-[15px]">
            {pageNo > 1 ? (
              <Link href={allHref(format, pageNo - 1)} className="min-h-11 content-center font-semibold text-honey-ink">
                {m.prevPage}
              </Link>
            ) : null}
            <span className="tnum text-ink-2">{m.allPage(pageNo, pages)}</span>
            {pageNo < pages ? (
              <Link href={allHref(format, pageNo + 1)} className="min-h-11 content-center font-semibold text-honey-ink">
                {m.nextPage}
              </Link>
            ) : null}
          </nav>
        )}

        {(missing > 0 || params.invalid > 0 || params.truncated > 0) && (
          <div className="mt-4">
            <Alert variant="warning">
              {[
                missing > 0 ? m.missing(missing) : null,
                params.invalid > 0 ? m.invalid(params.invalid) : null,
                params.truncated > 0 ? m.truncated(params.truncated) : null,
              ]
                .filter(Boolean)
                .join(" ")}
            </Alert>
          </div>
        )}
        {params.codes.length === 0 && !all && (
          <div className="mt-4 flex flex-col items-start gap-3">
            <p className="text-[15px] text-ink-2">{m.howToOpen}</p>
            <Link
              href={allHref("a4", 1)}
              className="inline-flex min-h-11 items-center rounded-full bg-honey px-5 text-[15px] font-semibold text-ink"
            >
              {m.allButton}
            </Link>
          </div>
        )}
      </div>

      {format === "a4" ? (
        sheets.map((idx, s) => (
          <div
            key={s}
            className={`qr-sheet ${s < sheets.length - 1 ? "qr-page-break mb-6 print:mb-0" : ""}`}
          >
            {idx.map((i) => (
              <QrLabelView key={labels[i].code} label={labels[i]} svg={svgs[i]} variant="a4" m={m} />
            ))}
          </div>
        ))
      ) : (
        <div className="qr-sheet">
          {labels.map((l, i) => (
            <QrLabelView key={l.code} label={l} svg={svgs[i]} variant={format} m={m} />
          ))}
        </div>
      )}
    </main>
  );
}

function QrLabelView({
  label,
  svg,
  variant,
  m,
}: {
  label: QrLabel;
  svg: string;
  variant: QrPrintFormat;
  m: (typeof qrPrint)["ru"];
}) {
  // Печатный текст этикетки — на языке бумаги (RU), не сотрудника.
  const printed = qrPrint[QR_LABEL_LOCALE];
  return (
    <section className={`qr-label qr-label--${variant}`} aria-label={m.labelAria(label.code)}>
      {/* SVG собран библиотекой qrcode из нашей же ссылки — не пользовательский HTML. */}
      <div className="qr-code" dangerouslySetInnerHTML={{ __html: svg }} />
      <div className="qr-text">
        <span className="qr-brand">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={LOGO_SRC} alt="" />
          ONYX
        </span>
        <span className="qr-name">{label.name}</span>
        {label.rockColor && <span className="qr-muted">{label.rockColor}</span>}
        {label.detail && <span className="qr-muted">{label.detail}</span>}
        {(label.size || label.thickness) && (
          <span>{[label.size, label.thickness].filter(Boolean).join(" · ")}</span>
        )}
        <span className="qr-codeline">{label.code}</span>
        {variant === "stand" && (
          <span className="qr-muted qr-hint">{printed.standHint}</span>
        )}
      </div>
    </section>
  );
}
