// Rasm proksisi (TG-B2). storageKey uch shaklda (lib/storage/photo-storage.ts):
// https URL → redirect, `local:` → diskdan, qolgani — Telegram file_id (eski /
// ko'chirib bo'lmagan bot rasmlari): getFile → file_path → downloadFile. Ochiq GET.
//
// BATCH-B (perf): rasm mazmuni id bo'yicha O'ZGARMAS — shuning uchun uzoq muddatli
// CDN kesh (bir viewer'ga bir marta Telegram'dan olinadi, keyin CDN'dan). `dynamic`
// force-dynamic OLIB TASHLANDI: keshni sarlavhalar boshqaradi, handler cache-miss'da
// baribir dinamik ishlaydi (DB + tashqi fetch). Content-Type file_path kengaytmasidan
// (png/jpeg/webp) — hardcoded jpeg emas.
// DEFER: baytlar hali ham to'liq buferlanadi (streaming — telegram.ts downloadFile'ni
// o'zgartirishni talab qiladi, u bu batch lock'ida emas). Kichik thumbnail saqlash ham
// webhook o'zgarishini talab qiladi (kelgusi batch).
import { db } from "@/lib/db";
import { downloadFile, getFile } from "@/lib/telegram";
import {
  contentTypeFromPath,
  isLocalKey,
  readLocalObject,
} from "@/lib/storage/photo-storage";

export async function GET(
  _req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params; // Next 16: params — Promise.

  // Аудит ТЗ №7 #26 — маршрут по дизайну открытый (QR show-room, §6.7): id — cuid
  // без предсказуемости, весь контент здесь b2c-ориентированный. Явный allowlist
  // по kind защищает от будущих регрессий: если в PhotoKind добавится внутренний
  // вид (например AUDIT/PRIVATE), он не станет автоматически публично доступен —
  // нужно явно расширить список.
  //
  // ТЗ №16 B — BATCH добавлен ОСОЗНАННО. Складские страницы (карточка камня,
  // редактирование партии) показывают фото через этот же маршрут, и без него
  // картинка отдавала бы 404 сотруднику. Фактической разницы в доступе это не
  // создаёт: фото партии лежит в Vercel Blob с `access: "public"`, то есть его
  // URL открыт и так, а маршрут лишь прячет URL за cuid.
  //
  // ВАЖНО: на клиентскую QR-карточку фото партии НЕ попадает — там свой,
  // более узкий список `QR_PUBLIC_PHOTO_KINDS` (INTERIOR_AI / SAMPLE / SLAB),
  // и BATCH в него не входит. Клиент видит камень, а не паллету на складе.
  const photo = await db.photo.findFirst({
    where: {
      id,
      kind: {
        // ТЗ №20 J — INTERIOR: фото готовых работ (публичная галерея «В интерьере»).
        in: ["SAMPLE", "SLAB", "PIECE", "INTERIOR_AI", "INTERIOR", "DRAWING", "BATCH"],
      },
    },
    select: { storageKey: true },
  });
  if (!photo) {
    return new Response("not found", { status: 404 });
  }

  // §6.7 «B» — AI-интерьеры хранятся в Vercel Blob: storageKey = публичный URL
  // (а не Telegram file_id). Отдаём редиректом на blob (сам кэшируется CDN).
  if (/^https?:\/\//.test(photo.storageKey)) {
    return Response.redirect(photo.storageKey, 308);
  }

  // O'z diskimizdagi rasm (PHOTO_STORAGE=local — ega serveri). Redirect emas,
  // baytlarni o'zimiz beramiz: fayl tashqaridan ochiq emas, faqat shu marshrut
  // orqali ko'rinadi.
  if (isLocalKey(photo.storageKey)) {
    const obj = await readLocalObject(photo.storageKey);
    if (!obj) return new Response("not found", { status: 404 });
    return new Response(obj.bytes as unknown as BodyInit, {
      headers: {
        "Content-Type": obj.contentType,
        "Cache-Control": "public, max-age=31536000, immutable",
        "CDN-Cache-Control": "public, s-maxage=31536000",
      },
    });
  }

  // storageKey — Telegram file_id. Token yo'q bo'lsa getFile null qaytaradi →
  // yiqilmasdan 404. file_path olishda xato bo'lsa ham 404.
  let file;
  try {
    file = await getFile(photo.storageKey);
  } catch {
    return new Response("upstream error", { status: 502 });
  }
  if (!file?.file_path) {
    return new Response("not found", { status: 404 });
  }

  let bytes;
  try {
    bytes = await downloadFile(file.file_path);
  } catch {
    return new Response("upstream error", { status: 502 });
  }
  if (!bytes) {
    return new Response("not found", { status: 404 });
  }

  // Uint8Array<ArrayBufferLike> — BodyInit sifatida qabul qilinadi (runtime OK),
  // lekin DOM lib tipi SharedArrayBuffer'ni istisno qilmagani uchun cast qilamiz.
  return new Response(bytes as unknown as BodyInit, {
    headers: {
      "Content-Type": contentTypeFromPath(file.file_path),
      // Brauzer keshi + CDN keshi (Vercel): id bo'yicha mazmun o'zgarmas.
      "Cache-Control": "public, max-age=31536000, immutable",
      "CDN-Cache-Control": "public, s-maxage=31536000",
    },
  });
}
