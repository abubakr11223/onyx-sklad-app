// Eski bot rasmlarini (Photo.storageKey = Telegram file_id) o'z omborimizga
// ko'chirish — bir chaqiruvda bitta porsiya (standart 50, maks 100).
//
// vercel.json crons'ga QO'SHILMAGAN: bir martalik ko'chirish, qo'lda ishga
// tushiriladi. Qayta chaqirish xavfsiz (ko'chirilgan yozuv qayta olinmaydi).
//
//   curl -H "Authorization: Bearer $CRON_SECRET" \
//     "https://<host>/api/cron/telegram-photos?limit=50"
//   → { ok, scanned, copied, failed, nextCursor }
//   nextCursor null bo'lmaguncha `&after=<nextCursor>` bilan takrorlanadi.
//
// Xavfsizlik: `Authorization: Bearer ${CRON_SECRET}` (lib/cron-auth).
import { db } from "@/lib/db";
import { isCronAuthorized } from "@/lib/cron-auth";
import { putPhotoBlob } from "@/lib/photo-blob";
import { downloadFile, getFile } from "@/lib/telegram";
import {
  BACKFILL_DEFAULT_LIMIT,
  backfillTelegramPhotos,
} from "@/lib/telegram-photo-copy";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 300;

export async function GET(req: Request): Promise<Response> {
  if (!isCronAuthorized(req, "cron/telegram-photos")) {
    return Response.json({ ok: false, error: "unauthorized" }, { status: 401 });
  }
  const url = new URL(req.url);
  const limitRaw = Number(url.searchParams.get("limit"));
  const limit = Number.isFinite(limitRaw) && limitRaw > 0 ? limitRaw : BACKFILL_DEFAULT_LIMIT;
  const after = url.searchParams.get("after")?.trim() || null;

  const stats = await backfillTelegramPhotos(
    db,
    { getFile, downloadFile, putPhotoBlob },
    { limit, after },
  );
  console.info(`[cron/telegram-photos] ${JSON.stringify(stats)}`);
  return Response.json({ ok: true, ...stats });
}
