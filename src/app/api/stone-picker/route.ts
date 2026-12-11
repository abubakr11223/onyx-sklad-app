// Единый выбор камня — данные для src/components/stone-picker. GET, JSON.
// Route handler (не server action): при каждой букве прежний запрос отменяется
// AbortController'ом (как /api/search). Права — по контексту экрана
// (PICKER_CONTEXTS[context].cap): нет сессии → 401, нет права → 403.
//
//   ?op=home&context=…                         → категории по породе
//   ?op=types&context=…&q=&rock=&offset=       → страница видов (30)
//   ?op=units&context=…&type=<id>&kind=&q=&offset= → единицы вида
//   ?op=type&context=…&type=<id>               → один вид («Недавние»)
//   ?op=unit&context=…&value=<значение поля>   → одна единица
//   ?op=code&context=…&code=<ONX-…>            → скан QR
import { db } from "@/lib/db";
import { capabilitiesForUser } from "@/lib/permissions";
import { getCurrentUser } from "@/lib/session";
import { getLocale } from "@/lib/i18n/server";
import {
  PICKER_QUERY_MAX,
  isPickerContext,
  loadPickerHome,
  loadPickerType,
  loadPickerUnits,
  pickerAllowed,
  resolvePickerCode,
  resolvePickerUnit,
  searchPickerTypes,
  type PickerKind,
} from "@/lib/stone-picker";

export const dynamic = "force-dynamic";

const json = (body: unknown, status = 200) =>
  Response.json(body, { status, headers: { "Cache-Control": "private, no-store" } });

function intParam(v: string | null): number {
  const n = Number(v ?? "0");
  return Number.isInteger(n) && n > 0 && n < 100_000 ? n : 0;
}

export async function GET(req: Request) {
  const user = await getCurrentUser();
  if (!user) return new Response("unauthorized", { status: 401 });
  const sp = new URL(req.url).searchParams;
  const context = sp.get("context");
  if (!isPickerContext(context)) return new Response("bad context", { status: 400 });
  if (!pickerAllowed(context, capabilitiesForUser(user))) {
    return new Response("forbidden", { status: 403 });
  }
  const locale = await getLocale();
  const q = (sp.get("q") ?? "").slice(0, PICKER_QUERY_MAX);
  const op = sp.get("op");

  if (op === "home") return json(await loadPickerHome(db, context));
  if (op === "types") {
    return json(
      await searchPickerTypes(db, {
        context,
        q,
        rockType: (sp.get("rock") ?? "").slice(0, 80),
        offset: intParam(sp.get("offset")),
        locale,
      }),
    );
  }
  if (op === "units") {
    const kindRaw = sp.get("kind");
    const kind: PickerKind | null =
      kindRaw === "batch" || kindRaw === "slab" || kindRaw === "piece" ? kindRaw : null;
    const page = await loadPickerUnits(db, {
      context,
      stoneTypeId: sp.get("type") ?? "",
      kind,
      q,
      offset: intParam(sp.get("offset")),
      locale,
    });
    return page ? json(page) : new Response("not found", { status: 404 });
  }
  if (op === "type") {
    const type = await loadPickerType(db, { context, stoneTypeId: sp.get("type") ?? "", locale });
    return type ? json(type) : new Response("not found", { status: 404 });
  }
  if (op === "unit") {
    const unit = await resolvePickerUnit(db, { context, value: (sp.get("value") ?? "").slice(0, 120), locale });
    return unit ? json(unit) : new Response("not found", { status: 404 });
  }
  if (op === "code") {
    const hit = await resolvePickerCode(db, { context, code: (sp.get("code") ?? "").slice(0, 200), locale });
    return hit ? json(hit) : new Response("not found", { status: 404 });
  }
  return new Response("bad op", { status: 400 });
}
