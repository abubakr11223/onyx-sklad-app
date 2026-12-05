"use client";

// «Разбить» — фото куска → контур → стороны (TZ §5.5), прямо в панели.
//
// Телефон: кнопка открывает камеру (capture="environment"); компьютер — выбор
// файла. Снимок ужимается в браузере до 1600 px JPEG (слабая сеть на складе,
// предел ИИ на размер картинки), уходит в outlinePiecePhoto, назад приходит
// ключ фото и контур. Контур рисуется с номерами сторон; складчик вводит длину
// каждой стороны — цифры сразу появляются на чертеже.
//
// Компонент «немой»: всё состояние живёт в строке куска BreakForm (controlled,
// чтобы ошибка сервера ничего не стёрла), здесь только отрисовка и загрузка.

import { useRef, useState, type ChangeEvent } from "react";
import { renderChertyoj, type Vertex } from "@/lib/chertyoj";
import Field from "@/components/ui/Field";
import Button, { ButtonSpinner } from "@/components/ui/Button";
import { CameraIcon } from "@/components/ui/Icons";
import { outlinePiecePhoto } from "./photo-actions";
import { useLocale } from "@/lib/i18n/client";
import razbit from "@/i18n/razbit";
import common from "@/i18n/common";

export interface PiecePhotoValue {
  /** Ключ фото в хранилище ("" — фото нет). */
  photoKey: string;
  /** Контур от ИИ; null — фото есть, а контура нет (вводят вручную). */
  outline: Vertex[] | null;
  /** Длины сторон контура, см (строки — как набраны). */
  sides: string[];
  /** Превью снимка в браузере (object URL); не уходит на сервер. */
  preview: string;
}

export const EMPTY_PHOTO: PiecePhotoValue = {
  photoKey: "",
  outline: null,
  sides: [],
  preview: "",
};

const MAX_EDGE_PX = 1600;

/**
 * Ужать снимок: длинная сторона ≤ 1600 px, JPEG 0.85. Если браузер не умеет
 * декодировать файл (например HEIC на компьютере) — отдаём как есть, сервер
 * ответит понятной ошибкой.
 */
async function shrinkPhoto(file: File): Promise<Blob> {
  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, MAX_EDGE_PX / Math.max(bitmap.width, bitmap.height));
    const w = Math.max(1, Math.round(bitmap.width * scale));
    const h = Math.max(1, Math.round(bitmap.height * scale));
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    if (!ctx) return file;
    ctx.drawImage(bitmap, 0, 0, w, h);
    bitmap.close();
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, "image/jpeg", 0.85),
    );
    return blob ?? file;
  } catch {
    return file;
  }
}

export default function PiecePhoto({
  index,
  value,
  onChange,
  error,
  sidesError,
}: {
  /** Номер строки куска — для id полей. */
  index: number;
  value: PiecePhotoValue;
  onChange: (next: PiecePhotoValue) => void;
  /** Ошибка фото/контура с сервера (p-i-photo). */
  error?: string;
  /** Ошибка сторон с сервера (p-i-sidesMm), когда есть контур. */
  sidesError?: string;
}) {
  const locale = useLocale();
  const m = razbit[locale];
  const fileRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [uploadError, setUploadError] = useState("");

  const pick = async (ev: ChangeEvent<HTMLInputElement>) => {
    const file = ev.target.files?.[0];
    ev.target.value = ""; // тот же файл можно выбрать снова
    if (!file) return;
    setBusy(true);
    setUploadError("");
    try {
      const blob = await shrinkPhoto(file);
      const fd = new FormData();
      const type = blob.type || file.type;
      fd.set("photo", blob, type === "image/png" ? "piece.png" : "piece.jpg");
      const res = await outlinePiecePhoto(fd);
      if (!res.ok) {
        setUploadError(res.error);
        return;
      }
      if (value.preview) URL.revokeObjectURL(value.preview);
      onChange({
        photoKey: res.photoKey,
        outline: res.outline,
        sides: res.outline ? res.outline.map(() => "") : [],
        preview: URL.createObjectURL(blob),
      });
    } catch {
      setUploadError(m.offline);
    } finally {
      setBusy(false);
    }
  };

  const clear = () => {
    if (value.preview) URL.revokeObjectURL(value.preview);
    setUploadError("");
    onChange(EMPTY_PHOTO);
  };

  const setSide = (i: number, v: string) => {
    const sides = [...value.sides];
    sides[i] = v;
    onChange({ ...value, sides });
  };

  const fileInput = (
    <input
      ref={fileRef}
      type="file"
      accept="image/*"
      capture="environment"
      className="hidden"
      tabIndex={-1}
      aria-hidden="true"
      onChange={pick}
      disabled={busy}
    />
  );
  const message = uploadError || error;

  if (!value.photoKey) {
    return (
      <div className="flex flex-col gap-1.5">
        {fileInput}
        <Button
          variant="secondary"
          disabled={busy}
          onClick={() => fileRef.current?.click()}
          className="min-h-14 w-full text-base md:min-h-11"
        >
          {busy ? <ButtonSpinner /> : <CameraIcon />}
          {busy ? m.outlining : m.takePhoto}
        </Button>
        {message && <p className="text-xs font-medium text-carnelian">{message}</p>}
      </div>
    );
  }

  // Подписи на чертеже — набранные длины; пока пусто — номер стороны.
  const svg = value.outline
    ? renderChertyoj(value.outline, {
        sideLabels: value.sides.map((s, i) => s.trim() || String(i + 1)),
      })
    : "";

  return (
    <div className="flex flex-col gap-3">
      {fileInput}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start">
        {value.outline ? (
          <div
            className="w-full max-w-[320px] shrink-0 [&>svg]:h-auto [&>svg]:w-full"
            // SVG собран renderChertyoj из проверенного контура; подписи
            // экранируются там же (escapeXml).
            dangerouslySetInnerHTML={{ __html: svg }}
          />
        ) : null}
        <div className="flex items-center gap-3">
          {value.preview ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={value.preview}
              alt={m.piecePhotoAlt(index + 1)}
              className="h-[72px] w-[72px] shrink-0 rounded-field object-cover"
            />
          ) : (
            <div className="flex h-[72px] w-[72px] shrink-0 items-center justify-center rounded-field bg-stone-100 text-xs text-ink-2">
              {m.photo}
            </div>
          )}
          <div className="flex flex-col">
            <Button
              variant="ghost"
              size="sm"
              className="justify-start px-0"
              disabled={busy}
              onClick={() => fileRef.current?.click()}
            >
              {busy ? m.outlining : m.retake}
            </Button>
            <Button
              variant="ghost"
              size="sm"
              className="justify-start px-0 text-carnelian"
              disabled={busy}
              onClick={clear}
            >
              {m.removePhoto}
            </Button>
          </div>
        </div>
      </div>

      {!value.outline && (
        <p className="text-sm text-ink-2">{m.noOutline}</p>
      )}
      {message && <p className="text-xs font-medium text-carnelian">{message}</p>}

      {value.outline && (
        <div>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            {value.outline.map((_, i) => (
              <Field
                key={i}
                id={`pSide-${index}-${i + 1}`}
                inputMode="numeric"
                label={<>{m.side(i + 1)} <span className="text-carnelian">*</span></>}
                suffix={common[locale].cm}
                value={value.sides[i] ?? ""}
                onChange={(ev) => setSide(i, ev.target.value)}
                aria-invalid={sidesError && !(value.sides[i] ?? "").trim() ? true : undefined}
              />
            ))}
          </div>
          {sidesError && (
            <p className="mt-1.5 text-xs font-medium text-carnelian">{sidesError}</p>
          )}
        </div>
      )}
    </div>
  );
}
