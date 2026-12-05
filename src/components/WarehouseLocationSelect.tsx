"use client";

// ТЗ №17 §6 — выбор локации из справочника вместо свободного ввода.
//
// Заменяет пару input+datalist (WarehouseGridDatalists): datalist только
// ПОДСКАЗЫВАЛ, а набрать можно было что угодно — так и рос второй справочник из
// опечаток. Здесь нативный <select>: значения только из сетки склада.
//
// Почему нативный контрол, а не JS-комбобокс с поиском: склад работает с
// телефона на слабой сети, нативный список открывается системным виджетом,
// поиск по коду работает набором с клавиатуры (type-ahead), и он остаётся
// доступным без JS. Блоков десятки, не тысячи — этого достаточно.
//
// Ориентиры реактивны: список зависит от выбранного блока. При смене блока
// ориентир сбрасывается — «ориентир 5» из другого блока это другое место.
//
// ВАЖНО: селекты НЕ делаются disabled даже когда выбирать нечего. Локации в
// форме — параллельные массивы (locBlock[i] ↔ locLandmark[i]); disabled-контрол
// не отправляется, индексы съезжают, и третья локация получила бы ориентир
// второй. Пустой список = только placeholder-опция.

import { useState } from "react";
import Field, { inputClass } from "@/components/ui/Field";
import { useLocale } from "@/lib/i18n/client";
import common from "@/i18n/common";

export interface WarehouseBlockOption {
  letter: string;
  landmarks: string[];
}

interface Props {
  blocks: WarehouseBlockOption[];
  /** Индекс строки локации в форме — для id и ключей ошибок. */
  index: number;
  block: string;
  landmark: string;
  onBlockChange: (value: string) => void;
  onLandmarkChange: (value: string) => void;
  blockError?: string;
  landmarkError?: string;
  /** Имена полей формы (в приёмке — locBlock/locLandmark). */
  blockName?: string;
  landmarkName?: string;
}

export default function WarehouseLocationSelect({
  blocks,
  index,
  block,
  landmark,
  onBlockChange,
  onLandmarkChange,
  blockError,
  landmarkError,
  blockName = "locBlock",
  landmarkName = "locLandmark",
}: Props) {
  const m = common[useLocale()];
  const current = blocks.find((b) => b.letter === block);
  const landmarks = current?.landmarks ?? [];

  // Сетка пуста — блоков ещё не завели. Молча показывать пустой список нельзя:
  // складчик решит, что форма сломана. Говорим, что делать и кому.
  const gridEmpty = blocks.length === 0;

  return (
    <>
      <Field
        id={`locBlock-${index}`}
        label={
          <>
            {m.locBlock} <span className="text-danger">*</span>
          </>
        }
        error={blockError}
        hint={
          gridEmpty
            ? m.locGridEmpty
            : undefined
        }
      >
        <select
          id={`locBlock-${index}`}
          name={blockName}
          className={inputClass}
          value={block}
          aria-invalid={blockError ? true : undefined}
          onChange={(ev) => onBlockChange(ev.target.value)}
        >
          <option value="">{m.locPickBlock}</option>
          {/* Значение, которого уже нет в сетке (блок переименовали, пока форма
              была открыта): показываем, чтобы поле не «обнулилось» молча. */}
          {block !== "" && !current && (
            <option value={block}>
              {block} {m.locNotOnMap}
            </option>
          )}
          {blocks.map((b) => (
            <option key={b.letter} value={b.letter}>
              {b.letter}
            </option>
          ))}
        </select>
      </Field>

      <Field
        id={`locLandmark-${index}`}
        // ТЗ №18 §2 — ориентир НЕОБЯЗАТЕЛЕН: звёздочки нет. Блок остаётся со
        // звёздочкой — без него у локации нет адреса.
        label={m.locLandmark}
        error={landmarkError}
        hint={
          // ТЗ №18 §4 — подсказка вместо запрета. Прежний текст «в этом блоке
          // нет ориентиров — добавьте их в „Карте склада"» читался как ошибка и
          // был ею: форма не давала сохранить. Теперь говорим, что будет, если
          // не выбирать — и показываем это в обоих случаях: и когда ориентиров
          // в блоке нет, и когда они есть, но складчик их не выбрал.
          block && landmark === "" && !landmarkError
            ? m.locLandmarkHint
            : undefined
        }
      >
        <select
          id={`locLandmark-${index}`}
          name={landmarkName}
          className={inputClass}
          value={landmark}
          aria-invalid={landmarkError ? true : undefined}
          onChange={(ev) => onLandmarkChange(ev.target.value)}
        >
          <option value="">
            {block ? m.locNoLandmark : m.locBlockFirst}
          </option>
          {landmark !== "" && !landmarks.includes(landmark) && (
            <option value={landmark}>
              {landmark} {m.locNotOnMap}
            </option>
          )}
          {landmarks.map((n) => (
            <option key={n} value={n}>
              {n}
            </option>
          ))}
        </select>
      </Field>
    </>
  );
}

/**
 * Неконтролируемый вариант — для форм, которые читают значения из DOM при
 * сабмите (BatchEditForm на defaultValue). Внутреннее состояние нужно только
 * ради реактивности списка ориентиров: сама форма по-прежнему берёт значения
 * из name'ов при отправке.
 */
export function UncontrolledWarehouseLocationSelect({
  blocks,
  index,
  defaultBlock = "",
  defaultLandmark = "",
  blockError,
  landmarkError,
  blockName,
  landmarkName,
}: {
  blocks: WarehouseBlockOption[];
  index: number;
  defaultBlock?: string;
  defaultLandmark?: string;
  blockError?: string;
  landmarkError?: string;
  blockName?: string;
  landmarkName?: string;
}) {
  const [block, setBlock] = useState(defaultBlock);
  const [landmark, setLandmark] = useState(defaultLandmark);
  return (
    <WarehouseLocationSelect
      blocks={blocks}
      index={index}
      block={block}
      landmark={landmark}
      onBlockChange={(v) => {
        setBlock(v);
        setLandmark(""); // другой блок — другой смысл у номера ориентира
      }}
      onLandmarkChange={setLandmark}
      blockError={blockError}
      landmarkError={landmarkError}
      blockName={blockName}
      landmarkName={landmarkName}
    />
  );
}
