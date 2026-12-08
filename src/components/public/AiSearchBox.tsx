"use client";

// ТЗ №20 K (§12.2–12.3) — поиск по фразе и «Найти по фото».
// Фото ужимается в браузере до 1600 px JPEG: телефонный снимок 8–12 МБ иначе
// не пролезет в лимит запроса к функции, а модели больше и не нужно.
//
// Куда уходит запрос — решает страница: /katalog (по умолчанию) открывает
// ответ в каталоге, /poisk передаёт свои action и показывает ответ у себя.
// Пока запрос идёт — кнопка со спиннером и заблокирована (двойной тап), а
// поверх страницы — полупрозрачный слой «Ищем…»: тап по чипу/ссылке во время
// поиска увёл бы на другую страницу, и роутер молча отбросил бы ответ action.
import { useEffect, useRef, useState, useTransition } from "react";
import { createPortal, useFormStatus } from "react-dom";
import { aiPhotoSearchAction, aiTextSearchAction } from "@/app/katalog/ai-actions";
import Button from "@/components/ui/Button";
import SubmitButton from "@/components/ui/SubmitButton";
import { inputClass } from "@/components/ui/Field";

export interface AiSearchLabels {
  title: string;
  placeholder: string;
  submit: string;
  thinking: string;
  photo: string;
  photoHint: string;
  photoBad: string;
}

type FormAction = (formData: FormData) => Promise<void>;

const MAX_SIDE = 1600;
const MAX_INPUT_BYTES = 10 * 1024 * 1024;

async function shrink(file: File): Promise<File> {
  const bmp = await createImageBitmap(file, { imageOrientation: "from-image" });
  const scale = Math.min(1, MAX_SIDE / Math.max(bmp.width, bmp.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bmp.width * scale);
  canvas.height = Math.round(bmp.height * scale);
  canvas.getContext("2d")!.drawImage(bmp, 0, 0, canvas.width, canvas.height);
  bmp.close();
  const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, "image/jpeg", 0.85));
  if (!blob) throw new Error("encode");
  return new File([blob], "search.jpg", { type: "image/jpeg" });
}

function isRedirect(e: unknown): boolean {
  return Boolean((e as { digest?: string } | null)?.digest?.startsWith("NEXT_REDIRECT"));
}

/**
 * Слой «идёт поиск» на весь экран: перекрывает чипы, ссылки и таббар, пока
 * ответ не пришёл. Фокус — на слое, Tab заперт (клавиатурой тоже не уйти).
 */
function BusyOverlay({ label }: { label: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    ref.current?.focus();
  }, []);
  if (typeof document === "undefined") return null;
  return createPortal(
    <div
      ref={ref}
      role="status"
      aria-live="polite"
      tabIndex={-1}
      data-ai-search-busy=""
      className="fixed inset-0 z-[80] flex touch-none items-center justify-center bg-black/40 p-6 focus:outline-none"
      onKeyDown={(e) => {
        if (e.key === "Tab") e.preventDefault();
      }}
    >
      <div className="flex items-center gap-3 rounded-card bg-marble px-5 py-4 text-[17px] font-medium text-ink shadow-pop">
        <svg
          viewBox="0 0 24 24"
          width={22}
          height={22}
          fill="none"
          stroke="currentColor"
          strokeWidth={2}
          strokeLinecap="round"
          aria-hidden="true"
          className="shrink-0 animate-spin text-honey-ink"
        >
          <path d="M21 12a9 9 0 1 1-6.2-8.6" />
        </svg>
        {label}
      </div>
    </div>,
    document.body,
  );
}

function Submit({ label, busy }: { label: string; busy: string }) {
  const { pending } = useFormStatus();
  return (
    <>
      <SubmitButton className="shrink-0">
        {pending ? busy : label}
      </SubmitButton>
      {pending && <BusyOverlay label={busy} />}
    </>
  );
}

export default function AiSearchBox({
  labels,
  defaultQuery = "",
  textAction = aiTextSearchAction,
  photoAction = aiPhotoSearchAction,
}: {
  labels: AiSearchLabels;
  defaultQuery?: string;
  /** Server action фразы (поле `ai`). По умолчанию — каталог. */
  textAction?: FormAction;
  /** Server action фото (поле `photo`). По умолчанию — каталог. */
  photoAction?: FormAction;
}) {
  const fileInput = useRef<HTMLInputElement>(null);
  // «Идёт поиск по фото» = transition, а не свой useState: redirect() ведёт на
  // тот же маршрут с новыми параметрами, компонент не перемонтируется, и
  // ручной busy=true оставался навсегда («Ищем…» над готовым результатом).
  const [busy, startBusy] = useTransition();
  const [err, setErr] = useState<string | null>(null);

  function onPhoto(file: File) {
    setErr(null);
    if (!file.type.startsWith("image/") || file.size > MAX_INPUT_BYTES) {
      setErr(labels.photoBad);
      return;
    }
    startBusy(async () => {
      try {
        const small = await shrink(file);
        const fd = new FormData();
        fd.set("photo", small);
        await photoAction(fd); // redirect → страница с результатом
      } catch (e) {
        if (isRedirect(e)) {
          // redirect() из server action — не ошибка: роутер уже сам ведёт на
          // страницу с результатом (повторно бросать не нужно). Ждём один
          // такт, чтобы его переход сплёлся с нашим: busy снимется вместе с
          // показом результата, а не раньше.
          await new Promise((r) => setTimeout(r, 0));
          return;
        }
        setErr(labels.photoBad);
      }
    });
  }

  // ТЗ №21 А12 — обычная карточка marble, акцент не заливкой.
  return (
    <section className="mb-4 rounded-card bg-marble p-4" aria-label={labels.title}>
      <form action={textAction} className="flex flex-col gap-2 sm:flex-row sm:items-end">
        <label className="flex min-w-0 flex-1 flex-col gap-1 text-[13px] font-medium text-ink-2">
          {labels.title}
          <input
            name="ai"
            defaultValue={defaultQuery}
            maxLength={300}
            placeholder={labels.placeholder}
            className={inputClass}
          />
        </label>
        <Submit label={labels.submit} busy={labels.thinking} />
      </form>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <input
          ref={fileInput}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) onPhoto(f);
            e.target.value = "";
          }}
        />
        <Button
          type="button"
          variant="secondary"
          size="md"
          pending={busy}
          onClick={() => fileInput.current?.click()}
        >
          {busy ? labels.thinking : labels.photo}
        </Button>
        <span className="text-[13px] text-ink-2">{labels.photoHint}</span>
      </div>
      {busy && <BusyOverlay label={labels.thinking} />}
      {err && (
        <p role="alert" className="mt-2 text-[13px] text-danger">
          {err}
        </p>
      )}
    </section>
  );
}
