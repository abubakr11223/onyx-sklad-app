"use server";

// Правка 9 — «Применение» вида камня правят владелец, менеджер и зав. складом
// (canEditStoneApplications, по РЕАЛЬНОЙ сессии — как характеристики).
// Владелец правит его и в общей форме «Характеристики и теги»; здесь — только
// применение, без стран/плотности/тегов. Изменение + AuditLog(STONE_EDIT) —
// одной транзакцией.

import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { getRealSessionUser } from "@/lib/session";
import { capabilitiesForUser } from "@/lib/permissions";
import { STONE_APPLICATIONS } from "@/lib/stone-specs";
import { formError, formOk, type ActionFormState } from "@/lib/action-form-state";

export async function saveStoneApplications(
  _prev: ActionFormState,
  formData: FormData,
): Promise<ActionFormState> {
  const stoneTypeId = String(formData.get("stoneTypeId") ?? "").trim();
  const me = await getRealSessionUser();
  if (!me || !capabilitiesForUser(me).canEditStoneApplications) return formError("denied");
  if (!stoneTypeId) return formError("notfound");

  const wanted = formData.getAll("applications").map(String);
  const apps = STONE_APPLICATIONS.filter((a) => wanted.includes(a));

  const found = await db.stoneType.findUnique({
    where: { id: stoneTypeId },
    select: { id: true, name: true, applications: true },
  });
  if (!found) return formError("notfound");

  try {
    await db.$transaction(async (tx) => {
      await tx.stoneType.update({
        where: { id: stoneTypeId },
        data: { applications: { set: [...apps] } },
      });
      await tx.auditLog.create({
        data: {
          userId: me.id,
          action: "STONE_EDIT",
          entityType: "StoneType",
          entityId: stoneTypeId,
          payload: {
            kind: "stonetype.applications",
            name: found.name,
            from: found.applications,
            to: [...apps],
          },
        },
      });
    });
  } catch (e) {
    console.error("[kamen] applications save:", e);
    return formError("failed");
  }

  revalidatePath(`/kamen/${stoneTypeId}`);
  revalidatePath("/poisk");
  revalidatePath("/katalog");
  return formOk("saved");
}
