"use client";

// «Забронировать» для партнёра на карточке /k. Это ЗАПРОС менеджеру: склад
// партнёр не блокирует. Плита / кусок — одна кнопка (+ «Для кого»); вид /
// партия / узор — ещё объём (плиты или м²). Ответ сервера — состоянием:
// ошибка не стирает введённое, двойной тап ловят кнопка и сервер (один
// открытый запрос на камень).

import Link from "next/link";
import { useActionState } from "react";
import { submitKeeping } from "@/lib/submit-keeping";
import { submitReserveRequest, type ReserveRequestState } from "../partner-actions";
import Alert from "@/components/ui/Alert";
import Button from "@/components/ui/Button";
import Field from "@/components/ui/Field";
import type { PartnerCardMessages } from "@/i18n/partner-card";

const INITIAL: ReserveRequestState = {
  status: "idle",
  already: false,
  error: null,
  values: { requestedSlabs: "", requestedAreaM2: "", clientText: "", note: "" },
};

export default function PartnerReserveForm({
  stoneCode,
  unit,
  open,
  t,
}: {
  stoneCode: string;
  /** Конкретная плита / кусок — объём не спрашиваем. */
  unit: boolean;
  /** Открытый запрос на этот камень уже есть (сервер проверил). */
  open: boolean;
  t: PartnerCardMessages;
}) {
  const [state, action, pending] = useActionState(submitReserveRequest, INITIAL);
  const sent = open || state.status === "ok";
  if (sent) {
    return (
      <Alert variant="success">
        {state.status === "ok" && !state.already ? t.reserveOk : t.reserveAlready}{" "}
        <Link href="/moi-zayavki" className="font-semibold underline">
          {t.myLeads}
        </Link>
      </Alert>
    );
  }
  const v = state.values;
  const bad = (f: "slabs" | "area" | "client") =>
    state.error === f || (state.error === "volume" && f !== "client") ? true : undefined;

  return (
    <form onSubmit={submitKeeping(action)} className="flex flex-col gap-3" noValidate>
      <input type="hidden" name="stoneCode" value={stoneCode} />
      {!unit && (
        <div className="grid grid-cols-2 gap-2">
          <Field
            id="rs-slabs"
            name="requestedSlabs"
            label={t.reserveSlabs}
            inputMode="numeric"
            autoComplete="off"
            defaultValue={v.requestedSlabs}
            aria-invalid={bad("slabs")}
            className="tnum"
          />
          <Field
            id="rs-area"
            name="requestedAreaM2"
            label={t.reserveArea}
            inputMode="decimal"
            autoComplete="off"
            defaultValue={v.requestedAreaM2}
            aria-invalid={bad("area")}
            className="tnum"
          />
        </div>
      )}
      <Field
        id="rs-client"
        name="clientText"
        label={t.reserveFor}
        maxLength={120}
        placeholder={t.reserveForPh}
        autoComplete="off"
        defaultValue={v.clientText}
        aria-invalid={bad("client")}
      />
      {state.status === "error" && state.error && (
        <Alert variant="danger">{t.reserveErr[state.error] ?? t.reserveErr.failed}</Alert>
      )}
      <Button type="submit" size="lg" pending={pending} className="w-full">
        {pending ? t.reserveSending : t.reserve}
      </Button>
    </form>
  );
}
