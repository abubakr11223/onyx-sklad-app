// Политика конфиденциальности и контакты поддержки приложения Onyx.
// Открывается без входа: этот адрес указан в App Store (Privacy Policy URL и
// Support URL). Контакты — src/lib/support-contacts.ts (почта, телефон,
// Telegram-бот со страницы входа); нет ни одного — блок контактов скрыт.
import type { Metadata } from "next";
import { cookies, headers } from "next/headers";
import {
  PUBLIC_LOCALE_COOKIE,
  htmlLangOf,
  isPublicLocale,
  resolvePublicLocale,
  type PublicLocale,
} from "@/lib/public-i18n";
import { supportContacts } from "@/lib/support-contacts";

export const dynamic = "force-dynamic";

type Section = { title: string; body: readonly string[] };

const UPDATED = "14.12.2026";

const T: Record<
  PublicLocale,
  {
    meta: string;
    title: string;
    updated: string;
    sections: readonly Section[];
    contactTitle: string;
    email: string;
    phone: string;
    telegram: string;
    other: string;
  }
> = {
  ru: {
    meta: "Onyx — политика конфиденциальности",
    title: "Политика конфиденциальности",
    updated: `Обновлено ${UPDATED}`,
    sections: [
      {
        title: "Для кого приложение",
        body: [
          "Onyx — рабочая система склада натурального камня. Приложением и сайтом onyxstone.uz пользуются только сотрудники и партнёры компании, которым администратор выдал учётную запись. Самостоятельной регистрации нет.",
        ],
      },
      {
        title: "Какие данные хранятся",
        body: [
          "Данные учётной записи: имя, логин, телефон, роль, язык интерфейса. Пароль хранится только в виде хеша.",
          "Рабочие данные, которые вводят сотрудники: камни, партии, плиты, цены, брони, продажи, отгрузки, клиенты и их контакты, заявки.",
          "Фотографии плит и партий, которые сотрудник снимает камерой или выбирает из галереи.",
          "Журнал действий: кто, когда и что изменил в системе.",
          "Технические данные запросов (IP-адрес, время, тип устройства) — в журналах сервера для защиты от взлома.",
        ],
      },
      {
        title: "Камера и фото",
        body: [
          "Приложение обращается к камере и галерее только когда сотрудник сам нажимает кнопку съёмки или выбора фото. Снимки отправляются на сервер компании и видны сотрудникам с доступом к этому камню.",
        ],
      },
      {
        title: "Зачем используются данные",
        body: [
          "Только для работы склада: учёт камня, продажи, отгрузки, отчёты и безопасность входа.",
          "Мы не показываем рекламу, не отслеживаем пользователей в других приложениях и на сайтах, не продаём и не передаём данные для рекламы.",
        ],
      },
      {
        title: "Где хранятся данные",
        body: [
          "На защищённых серверах хостинг-провайдеров, соединение шифруется (HTTPS). Доступ к данным ограничен ролью сотрудника.",
        ],
      },
      {
        title: "Хранение и удаление",
        body: [
          "Данные хранятся, пока компания ведёт учёт в Onyx. Чтобы удалить учётную запись или исправить данные, обратитесь к администратору компании или по контактам ниже.",
        ],
      },
      {
        title: "Изменения",
        body: ["Новая редакция публикуется на этой странице с датой обновления."],
      },
    ],
    contactTitle: "Поддержка",
    email: "Почта",
    phone: "Телефон",
    telegram: "Telegram",
    other: "O‘zbekcha",
  },
  uz: {
    meta: "Onyx — maxfiylik siyosati",
    title: "Maxfiylik siyosati",
    updated: `Yangilangan: ${UPDATED}`,
    sections: [
      {
        title: "Ilova kim uchun",
        body: [
          "Onyx — tabiiy tosh omborining ish tizimi. Ilova va onyxstone.uz saytidan faqat administrator hisob ochib bergan xodimlar va hamkorlar foydalanadi. O‘zi ro‘yxatdan o‘tish yo‘q.",
        ],
      },
      {
        title: "Qanday ma’lumotlar saqlanadi",
        body: [
          "Hisob ma’lumotlari: ism, login, telefon, rol, interfeys tili. Parol faqat xesh ko‘rinishida saqlanadi.",
          "Xodimlar kiritadigan ish ma’lumotlari: toshlar, partiyalar, plitalar, narxlar, bronlar, sotuvlar, jo‘natmalar, mijozlar va ularning kontaktlari, zayavkalar.",
          "Xodim kamerada oladigan yoki galereyadan tanlaydigan plita va partiya rasmlari.",
          "Amallar jurnali: kim, qachon, nimani o‘zgartirgani.",
          "So‘rovlarning texnik ma’lumotlari (IP-manzil, vaqt, qurilma turi) — buzib kirishdan himoya uchun server jurnallarida.",
        ],
      },
      {
        title: "Kamera va rasmlar",
        body: [
          "Ilova kamera va galereyaga faqat xodim o‘zi rasm olish yoki tanlash tugmasini bosganda murojaat qiladi. Rasmlar kompaniya serveriga yuboriladi va shu toshga ruxsati bor xodimlarga ko‘rinadi.",
        ],
      },
      {
        title: "Ma’lumotlar nima uchun ishlatiladi",
        body: [
          "Faqat ombor ishi uchun: tosh hisobi, sotuv, jo‘natma, hisobotlar va kirish xavfsizligi.",
          "Reklama ko‘rsatmaymiz, foydalanuvchilarni boshqa ilova va saytlarda kuzatmaymiz, ma’lumotlarni sotmaymiz va reklama uchun bermaymiz.",
        ],
      },
      {
        title: "Ma’lumotlar qayerda saqlanadi",
        body: [
          "Hosting provayderlarining himoyalangan serverlarida, ulanish shifrlangan (HTTPS). Ma’lumotlarga kirish xodimning roliga qarab cheklangan.",
        ],
      },
      {
        title: "Saqlash va o‘chirish",
        body: [
          "Ma’lumotlar kompaniya Onyx’da hisob yuritar ekan saqlanadi. Hisobni o‘chirish yoki ma’lumotni tuzatish uchun kompaniya administratoriga yoki quyidagi kontaktlarga murojaat qiling.",
        ],
      },
      {
        title: "O‘zgarishlar",
        body: ["Yangi tahriri shu sahifada yangilangan sanasi bilan e’lon qilinadi."],
      },
    ],
    contactTitle: "Yordam",
    email: "Pochta",
    phone: "Telefon",
    telegram: "Telegram",
    other: "Русский",
  },
};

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
  return { title: T[locale].meta };
}

export default async function MaxfiylikPage({ searchParams }: Props) {
  const locale = await pageLocale((await searchParams).lang);
  const t = T[locale];
  const otherLocale: PublicLocale = locale === "ru" ? "uz" : "ru";
  const { email, phone, telegram } = supportContacts();

  return (
    // Витрина: тёмная тема гостя (globals.css .pub), как каталог и вход.
    <div className="dark pub min-h-[100dvh]">
    <main
      lang={htmlLangOf(locale)}
      className="mx-auto flex min-h-[100dvh] w-full max-w-[680px] flex-col gap-6 bg-travertine px-4 pt-[max(24px,env(safe-area-inset-top))] pb-[max(32px,env(safe-area-inset-bottom))]"
    >
      <div className="flex flex-col-reverse gap-1 sm:flex-row sm:items-start sm:justify-between sm:gap-4">
        <div className="flex min-w-0 items-center gap-3">
          {/* eslint-disable-next-line @next/next/no-img-element -- статичная иконка из public */}
          <img src="/icon-192.png" alt="" width={56} height={56} className="size-14 rounded-[14px]" />
          <div>
            <h1 className="font-display text-[34px] font-medium leading-9 text-ink">{t.title}</h1>
            <p className="mt-1 text-[15px] text-ink-2">{t.updated}</p>
          </div>
        </div>
        <a
          href={`/maxfiylik?lang=${otherLocale}`}
          className="inline-flex min-h-11 shrink-0 items-center self-end text-[15px] font-semibold text-honey-ink sm:self-auto"
        >
          {t.other}
        </a>
      </div>

      {(email || phone || telegram) && (
        <section id="aloqa" aria-labelledby="maxfiylik-aloqa" className="rounded-[20px] bg-marble p-5">
          <h2 id="maxfiylik-aloqa" className="text-[20px] font-semibold text-ink">
            {t.contactTitle}
          </h2>
          <dl className="mt-3 flex flex-col gap-2 text-[17px] text-ink">
            {email && (
              <div className="flex gap-2">
                <dt className="text-ink-2">{t.email}:</dt>
                <dd>
                  <a href={`mailto:${email}`} className="font-semibold text-honey-ink">
                    {email}
                  </a>
                </dd>
              </div>
            )}
            {telegram && (
              <div className="flex gap-2">
                <dt className="text-ink-2">{t.telegram}:</dt>
                <dd>
                  <a href={`https://t.me/${telegram}`} className="font-semibold text-honey-ink">
                    @{telegram}
                  </a>
                </dd>
              </div>
            )}
            {phone && (
              <div className="flex gap-2">
                <dt className="text-ink-2">{t.phone}:</dt>
                <dd>
                  <a href={`tel:${phone.replace(/[^\d+]/g, "")}`} className="font-semibold text-honey-ink">
                    {phone}
                  </a>
                </dd>
              </div>
            )}
          </dl>
        </section>
      )}

      {t.sections.map((s) => (
        <section key={s.title} className="flex flex-col gap-2">
          <h2 className="text-[20px] font-semibold text-ink">{s.title}</h2>
          {s.body.map((p, i) => (
            <p key={i} className="text-[17px] leading-6 text-ink">
              {p}
            </p>
          ))}
        </section>
      ))}
    </main>
    </div>
  );
}
