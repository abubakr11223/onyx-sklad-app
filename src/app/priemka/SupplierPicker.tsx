"use client";

// Тендер ТЗ §4.3.1 (T-21) — выбор поставщика в приёмке (и в правке партии).
//
// Самостоятельный блок: свой state, свои имена полей формы —
//   supplierId       — id из справочника, "" (не указан) или "__new__";
//   newSupplierName  — имя нового поставщика (только при "__new__").
// Сервер (priemka/actions.ts → lib/suppliers.ts) находит или заводит
// поставщика в той же транзакции, что и партию. Значения контролируемые —
// React 19 не сбрасывает их после вызова action (контракт форм onyx-ui).

import { useState } from "react";
import Field, { inputClass } from "@/components/ui/Field";
import { useLocale } from "@/lib/i18n/client";
import specsDict from "@/i18n/specs";
import { NEW_SUPPLIER_VALUE } from "@/lib/suppliers";

/** С какого размера справочника над списком появляется фильтр по названию. */
export const SUPPLIER_FILTER_FROM = 15;

export interface SupplierOption {
  id: string;
  name: string;
}

export default function SupplierPicker({
  suppliers,
  defaultId = "",
  error,
  idPrefix = "supplier",
}: {
  suppliers: readonly SupplierOption[];
  defaultId?: string;
  /** Ошибка сервера по полю supplierId (поставщик в архиве, нет имени). */
  error?: string;
  idPrefix?: string;
}) {
  const t = specsDict[useLocale()].picker;
  const [id, setId] = useState(defaultId);
  const [newName, setNewName] = useState("");
  const [filter, setFilter] = useState("");
  const isNew = id === NEW_SUPPLIER_VALUE;
  const q = filter.trim().toLowerCase();
  // Выбранный поставщик остаётся в списке при любом фильтре.
  const shown = q ? suppliers.filter((s) => s.id === id || s.name.toLowerCase().includes(q)) : suppliers;
  const selectId = `${idPrefix}Id`;
  const nameId = `${idPrefix}NewName`;

  return (
    <div className="flex flex-col gap-3">
      {suppliers.length >= SUPPLIER_FILTER_FROM && (
        <input
          type="search"
          value={filter}
          onChange={(ev) => setFilter(ev.target.value)}
          placeholder={t.filterPh}
          aria-label={t.filterPh}
          aria-controls={selectId}
          autoComplete="off"
          enterKeyHint="search"
          // Enter в фильтре не отправляет форму приёмки.
          onKeyDown={(ev) => {
            if (ev.key === "Enter") ev.preventDefault();
          }}
          className={inputClass}
        />
      )}
      <Field id={selectId} label={t.label} error={isNew ? undefined : error}>
        <select
          id={selectId}
          name="supplierId"
          value={id}
          onChange={(ev) => setId(ev.target.value)}
          className={inputClass}
          aria-invalid={error && !isNew ? true : undefined}
        >
          <option value="">{t.none}</option>
          {shown.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
          <option value={NEW_SUPPLIER_VALUE}>{t.newOption}</option>
        </select>
      </Field>
      {isNew && (
        <Field
          id={nameId}
          name="newSupplierName"
          label={t.newLabel}
          required
          placeholder={t.newPh}
          value={newName}
          onChange={(ev: React.ChangeEvent<HTMLInputElement>) => setNewName(ev.target.value)}
          maxLength={120}
          autoComplete="off"
          error={error}
        />
      )}
    </div>
  );
}
