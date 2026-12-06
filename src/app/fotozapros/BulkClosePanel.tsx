// Client panel: bulk close PENDING photo requests.
// Intent protection (no stray tap):
//  1) collapsed <details> — must expand first;
//  2) required checkbox «Понимаю»;
//  3) submit button shows the exact count for the selected scope;
//  4) server re-checks confirm token + ack + canRequestPhoto.
"use client";

import { useMemo, useState } from "react";
import { bulkClosePhotoRequests } from "./actions";
import {
  BULK_CLOSE_CONFIRM_TOKEN,
  BULK_CLOSE_DEFAULT_DAYS,
  type BulkCloseScope,
} from "./bulk-close";
import SubmitButton from "@/components/ui/SubmitButton";
import { useLocale } from "@/lib/i18n/client";
import fotozapros from "@/i18n/fotozapros";

export default function BulkClosePanel({
  pendingAll,
  pendingOlder,
  defaultDays = BULK_CLOSE_DEFAULT_DAYS,
}: {
  /** Count of all PENDING requests (server). */
  pendingAll: number;
  /** Count of PENDING older than defaultDays. */
  pendingOlder: number;
  defaultDays?: number;
}) {
  const m = fotozapros[useLocale()];
  const [scope, setScope] = useState<BulkCloseScope>("older");
  const [ack, setAck] = useState(false);

  const closeCount = useMemo(
    () => (scope === "all" ? pendingAll : pendingOlder),
    [scope, pendingAll, pendingOlder],
  );

  if (pendingAll === 0) return null;

  return (
    <details className="group mb-6 max-w-[760px] overflow-hidden rounded-card bg-marble">
      <summary className="flex min-h-11 cursor-pointer list-none flex-wrap items-center gap-x-2 px-4 py-3 text-[17px] text-carnelian marker:content-none focus-visible:outline-none focus-visible:bg-ink/[0.06] desk:text-[15px] [&::-webkit-details-marker]:hidden">
        <span>{m.bulkSummary}</span>
        <span className="tnum text-[15px] text-ink-2">
          ({m.bulkOpen(pendingAll)}
          {pendingOlder > 0 ? m.bulkOlderCount(defaultDays, pendingOlder) : ""}
          )
        </span>
      </summary>

      <div className="border-t border-line px-4 pb-4 pt-3">
        <form action={bulkClosePhotoRequests} className="flex flex-col gap-3">
          <input
            type="hidden"
            name="confirm"
            value={BULK_CLOSE_CONFIRM_TOKEN}
          />
          <input
            type="hidden"
            name="olderThanDays"
            value={String(defaultDays)}
          />

          <fieldset className="flex flex-col gap-2">
            <legend className="mb-1 text-[15px] font-medium text-ink-2">
              {m.bulkWhat}
            </legend>
            <label className="flex min-h-11 cursor-pointer items-start gap-3 rounded-field bg-ink/[0.04] px-3 py-2.5 text-[15px] has-[:checked]:bg-honey/15">
              <input
                type="radio"
                name="scope"
                value="older"
                checked={scope === "older"}
                onChange={() => setScope("older")}
                className="mt-1 size-5 shrink-0 accent-honey"
              />
              <span>
                <span className="font-semibold text-ink">
                  {m.bulkOnlyOlder(defaultDays)}
                </span>
                <span className="block text-ink-2">
                  {m.bulkFreshKept(pendingOlder)}
                </span>
              </span>
            </label>
            <label className="flex min-h-11 cursor-pointer items-start gap-3 rounded-field bg-ink/[0.04] px-3 py-2.5 text-[15px] has-[:checked]:bg-honey/15">
              <input
                type="radio"
                name="scope"
                value="all"
                checked={scope === "all"}
                onChange={() => setScope("all")}
                className="mt-1 size-5 shrink-0 accent-honey"
              />
              <span>
                <span className="font-semibold text-ink">
                  {m.bulkAllOpen(pendingAll)}
                </span>
                <span className="block text-ink-2">
                  {m.bulkInclToday}
                </span>
              </span>
            </label>
          </fieldset>

          <label className="flex min-h-11 cursor-pointer items-start gap-3 text-[15px] text-ink">
            <input
              type="checkbox"
              name="ack"
              value="1"
              required
              checked={ack}
              onChange={(e) => setAck(e.target.checked)}
              className="mt-0.5 size-5 shrink-0 accent-honey"
            />
            <span>
              {m.bulkAck}
            </span>
          </label>

          <SubmitButton
            variant="danger"
            disabled={!ack || closeCount === 0}
            size="lg"
            className="w-full"
          >
            {closeCount === 0
              ? scope === "older"
                ? m.bulkNoneOlder(defaultDays)
                : m.bulkNoneOpen
              : m.bulkCloseN(closeCount)}
          </SubmitButton>
        </form>
      </div>
    </details>
  );
}
