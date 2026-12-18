// Страница установки Android-приложения (public/onyx.apk). Открывается без
// входа: ссылку /ilova кидают сотрудникам в Telegram, или они сканируют QR с
// экрана. Приложение открывает этот же сайт, поэтому обновлять его не нужно.
import type { Metadata } from "next";
import { cookies, headers } from "next/headers";
import { buttonClass } from "@/components/ui/Button";
import {
  PUBLIC_LOCALE_COOKIE,
  htmlLangOf,
  isPublicLocale,
  resolvePublicLocale,
  type PublicLocale,
} from "@/lib/public-i18n";
import { publicBaseUrl, qrSvg } from "@/lib/qr";

export const dynamic = "force-dynamic";

const APK_HREF = "/onyx.apk";
const APK_SIZE = "3,7 MB";

const T = {
  ru: {
    meta: "Onyx — приложение для Android",
    title: "Приложение Onyx",
    lead: "Для Android-телефона. Ставится за минуту.",
    download: `Скачать (${APK_SIZE})`,
    stepsTitle: "Как установить",
    steps: [
      "Нажмите «Скачать».",
      "Откройте скачанный файл onyx.apk.",
      "Если телефон спросит — разрешите установку из этого источника и вернитесь назад.",
      "Нажмите «Установить». Если появится предупреждение — «Всё равно установить».",
      "Откройте Onyx и войдите своим логином.",
    ],
    iphone: "iPhone: откройте сайт в Safari → «Поделиться» → «На экран „Домой“».",
    qrTitle: "Наведите камеру телефона",
    other: "O‘zbekcha",
  },
  uz: {
    meta: "Onyx — Android uchun ilova",
    title: "Onyx ilovasi",
    lead: "Android telefon uchun. Bir daqiqada o‘rnatiladi.",
    download: `Yuklab olish (${APK_SIZE})`,
    stepsTitle: "Qanday o‘rnatiladi",
    steps: [
      "«Yuklab olish» tugmasini bosing.",
      "Yuklangan onyx.apk faylini oching.",
      "Telefon so‘rasa — shu manbadan o‘rnatishga ruxsat bering va orqaga qayting.",
      "«O‘rnatish»ni bosing. Ogohlantirish chiqsa — «Baribir o‘rnatish».",
      "Onyx’ni oching va o‘z loginingiz bilan kiring.",
    ],
    iphone: "iPhone: saytni Safari’da oching → «Ulashish» → «Bosh ekranga».",
    qrTitle: "Telefon kamerasini qarating",
    other: "Русский",
  },
} as const;

async function pageLocale(lang: string | undefined): Promise<PublicLocale> {
  if (isPublicLocale(lang)) return lang;
  const [c, h] = await Promise.all([cookies(), headers()]);
  return resolvePublicLocale({
    cookie: c.get(PUBLIC_LOCALE_COOKIE)?.value,
    acceptLanguage: h.get("accept-language"),
  });
}

type Props = { searchParams: Promise<{ lang?: string }> };

export async function generateMetadata({ searchParams }: Props): Promise<Metadata> {
  const locale = await pageLocale((await searchParams).lang);
  return { title: T[locale].meta, robots: { index: false, follow: false } };
}

export default async function IlovaPage({ searchParams }: Props) {
  const locale = await pageLocale((await searchParams).lang);
  const t = T[locale];
  const otherLocale: PublicLocale = locale === "ru" ? "uz" : "ru";
  const qr = await qrSvg(`${publicBaseUrl()}/ilova`);

  return (
    // Витрина: тёмная тема гостя (globals.css .pub), как каталог и вход.
    <div className="dark pub min-h-[100dvh]">
    <main
      lang={htmlLangOf(locale)}
      className="mx-auto flex min-h-[100dvh] w-full max-w-[560px] flex-col gap-6 bg-travertine px-4 pt-[max(24px,env(safe-area-inset-top))] pb-[max(32px,env(safe-area-inset-bottom))]"
    >
      <div className="flex flex-col-reverse gap-1 sm:flex-row sm:items-start sm:justify-between sm:gap-4">
        <div className="flex min-w-0 items-center gap-3">
          {/* eslint-disable-next-line @next/next/no-img-element -- статичная иконка из public */}
          <img src="/icon-192.png" alt="" width={56} height={56} className="size-14 rounded-[14px]" />
          <div>
            <h1 className="font-display text-[34px] font-medium leading-9 text-ink">{t.title}</h1>
            <p className="mt-1 text-[17px] text-ink-2">{t.lead}</p>
          </div>
        </div>
        <a
          href={`/ilova?lang=${otherLocale}`}
          className="inline-flex min-h-11 shrink-0 items-center self-end text-[15px] font-semibold text-honey-ink sm:self-auto"
        >
          {t.other}
        </a>
      </div>

      <a href={APK_HREF} download="onyx.apk" className={buttonClass("primary", "lg", "w-full text-[19px]")}>
        {t.download}
      </a>

      <section aria-labelledby="ilova-steps" className="rounded-[20px] bg-marble p-5">
        <h2 id="ilova-steps" className="text-[20px] font-semibold text-ink">
          {t.stepsTitle}
        </h2>
        <ol className="mt-4 flex flex-col gap-4">
          {t.steps.map((s, i) => (
            <li key={i} className="flex gap-3">
              <span
                aria-hidden
                className="tnum flex size-8 shrink-0 items-center justify-center rounded-full bg-honey-soft text-[17px] font-semibold text-honey-ink"
              >
                {i + 1}
              </span>
              <span className="pt-0.5 text-[17px] leading-6 text-ink">{s}</span>
            </li>
          ))}
        </ol>
      </section>

      <p className="text-[15px] leading-5 text-ink-2">{t.iphone}</p>

      <section className="flex flex-col items-center gap-3 rounded-[20px] bg-marble p-5">
        <p className="text-[17px] font-medium text-ink">{t.qrTitle}</p>
        <div className="size-52 rounded bg-white p-2 [&_svg]:size-full" dangerouslySetInnerHTML={{ __html: qr }} />
      </section>
    </main>
    </div>
  );
}
