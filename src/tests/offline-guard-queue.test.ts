// Весь Onyx без интернета: любая помеченная форма уходит в очередь на телефоне
// (OfflineSubmitGuard → IndexedDB → /api/offline/replay → GUARD_ACTIONS).

import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { GUARD_KINDS, OUTBOX_KINDS, SELF_RECEIPT_KINDS, isGuardKind } from "@/lib/offline/outbox";
import { isErrorParam, outcomeFromAnyState, outcomeFromRedirect } from "@/lib/offline/replay-outcome";
import { offlineQueueKindOf } from "@/components/OfflineSubmitGuard";
import { effectiveOffline } from "@/lib/offline/reachability";
import { isDetailPath } from "@/lib/offline-prefetch";
import offlineQueue from "@/i18n/offline-queue";

function form(attrs: Record<string, string>) {
  return { getAttribute: (n: string) => attrs[n] ?? null };
}

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (p.endsWith(".tsx")) out.push(p);
  }
  return out;
}

describe("виды записей очереди", () => {
  it("общие и собственные не пересекаются", () => {
    for (const k of GUARD_KINDS) expect(SELF_RECEIPT_KINDS as readonly string[]).not.toContain(k);
    expect(new Set(OUTBOX_KINDS).size).toBe(OUTBOX_KINDS.length);
  });
  it("isGuardKind — только общие", () => {
    expect(isGuardKind("move")).toBe(true);
    expect(isGuardKind("sale")).toBe(false);
    expect(isGuardKind("intake")).toBe(false);
    expect(isGuardKind("nope")).toBe(false);
    expect(isGuardKind(undefined)).toBe(false);
  });
  it("у каждого вида есть название на обоих языках", () => {
    for (const k of OUTBOX_KINDS) {
      expect(offlineQueue.ru.kind[k]).toBeTruthy();
      expect(offlineQueue.uz.kind[k]).toBeTruthy();
    }
  });
  it("каждая data-offline-kind в приложении — известный вид", () => {
    const files = walk(join(process.cwd(), "src/app"));
    const used = new Set<string>();
    for (const f of files) {
      for (const m of readFileSync(f, "utf8").matchAll(/data-offline-kind="([^"]+)"/g)) {
        expect(isGuardKind(m[1]), `${f}: ${m[1]}`).toBe(true);
        used.add(m[1]);
      }
      for (const m of readFileSync(f, "utf8").matchAll(/offlineKind="([^"]+)"/g)) {
        expect(isGuardKind(m[1]), `${f}: ${m[1]}`).toBe(true);
        used.add(m[1]);
      }
    }
    // Ни один вид не забыт: у каждого есть хотя бы одна форма.
    for (const k of GUARD_KINDS) expect(used.has(k), k).toBe(true);
  });
});

describe("offlineQueueKindOf", () => {
  it("берёт ключ формы", () => {
    expect(offlineQueueKindOf(form({ "data-offline-kind": "move" }))).toBe("move");
  });
  it("без ключа, с чужим ключом или GET — null", () => {
    expect(offlineQueueKindOf(form({}))).toBeNull();
    expect(offlineQueueKindOf(form({ "data-offline-kind": "sale" }))).toBeNull();
    expect(offlineQueueKindOf(form({ "data-offline-kind": "move", method: "get" }))).toBeNull();
  });
});

describe("ответ действия при повторе из очереди", () => {
  it("любой параметр *Err / err / error — не принято", () => {
    expect(isErrorParam("locErr")).toBe(true);
    expect(isErrorParam("err")).toBe(true);
    expect(isErrorParam("error")).toBe(true);
    expect(isErrorParam("ok")).toBe(false);
    expect(isErrorParam("Err")).toBe(false);
    expect(outcomeFromRedirect("/kamen/5?locErr=%D0%9C%D0%B0%D0%BB%D0%BE#loc")).toEqual({
      result: "rejected",
      message: "Мало",
    });
    expect(outcomeFromRedirect("/kamen/5?saved=1#loc")).toEqual({ result: "ok", url: "/kamen/5?saved=1#loc" });
  });
  it("состояние: ошибки в любом поле — не принято, иначе принято", () => {
    expect(outcomeFromAnyState(undefined)).toEqual({ result: "ok", url: null });
    expect(outcomeFromAnyState({ okSeq: 1, error: null })).toEqual({ result: "ok", url: null });
    expect(outcomeFromAnyState({ error: "Нет остатка" })).toEqual({ result: "rejected", message: "Нет остатка" });
    expect(outcomeFromAnyState({ errors: { qty: ["Больше остатка"] } })).toEqual({
      result: "rejected",
      message: "Больше остатка",
    });
    expect(outcomeFromAnyState({ ok: false, message: "x" }).result).toBe("rejected");
  });
});

describe("нет интернета", () => {
  it("браузер офлайн или сервер не отвечает дважды подряд", () => {
    expect(effectiveOffline(false, 0)).toBe(true);
    expect(effectiveOffline(true, 0)).toBe(false);
    expect(effectiveOffline(true, 1)).toBe(false);
    expect(effectiveOffline(true, 2)).toBe(true);
  });
});

describe("карточки заранее", () => {
  it("какие адреса — карточки", () => {
    expect(isDetailPath("/kamen/12")).toBe(true);
    expect(isDetailPath("/k/AB12")).toBe(true);
    expect(isDetailPath("/zayavki/bron/7")).toBe(true);
    expect(isDetailPath("/kamen")).toBe(false);
    expect(isDetailPath("/kamen/12/edit")).toBe(false);
    expect(isDetailPath("/podborki/dobavit")).toBe(false);
    expect(isDetailPath("/accounts/3")).toBe(false);
  });
});
