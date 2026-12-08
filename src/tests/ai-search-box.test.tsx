// @vitest-environment jsdom
//
// AiSearchBox (/katalog, /poisk) — поиск по фото и по описанию:
// 1) после redirect() на тот же маршрут (компонент НЕ перемонтируется) кнопка
//    фото больше не висит в «Ищем…»;
// 2) пока поиск идёт — слой на весь экран (role=status) перекрывает чипы и
//    ссылки, чтобы поиск нельзя было случайно потерять; после ответа его нет.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";

vi.mock("@/app/katalog/ai-actions", () => ({
  aiTextSearchAction: vi.fn(),
  aiPhotoSearchAction: vi.fn(),
}));

import AiSearchBox, { type AiSearchLabels } from "@/components/public/AiSearchBox";

const LABELS: AiSearchLabels = {
  title: "Поиск по описанию",
  placeholder: "светлый оникс",
  submit: "Найти",
  thinking: "Ищем…",
  photo: "Найти по фото",
  photoHint: "Сфотографируйте камень",
  photoBad: "Не удалось прочитать фото",
};

function deferred() {
  let resolve!: () => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<void>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function redirectError(url: string) {
  return Object.assign(new Error("NEXT_REDIRECT"), {
    digest: `NEXT_REDIRECT;push;${url};307;`,
  });
}

// jsdom не умеет createImageBitmap/canvas — ужатие фото подменяем.
beforeEach(() => {
  vi.stubGlobal(
    "createImageBitmap",
    vi.fn(async () => ({ width: 3000, height: 2000, close: () => {} })),
  );
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(
    () => ({ drawImage: () => {} }) as unknown as CanvasRenderingContext2D,
  );
  vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation(function (cb) {
    cb(new Blob(["jpeg"], { type: "image/jpeg" }));
  });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function pickPhoto() {
  const input = document.querySelector('input[type="file"]') as HTMLInputElement;
  const file = new File(["x"], "stone.jpg", { type: "image/jpeg" });
  fireEvent.change(input, { target: { files: [file] } });
}

const photoButton = () =>
  screen.getByRole("button", { name: /Найти по фото|Ищем…/ }) as HTMLButtonElement;

describe("AiSearchBox — поиск по фото", () => {
  it("пока идёт поиск — слой «Ищем…» на весь экран, кнопка заблокирована", async () => {
    const action = deferred();
    const photoAction = vi.fn(() => action.promise);
    render(<AiSearchBox labels={LABELS} photoAction={photoAction} />);
    expect(screen.queryByRole("status")).toBeNull();

    pickPhoto();
    const overlay = await screen.findByRole("status");
    expect(overlay.textContent).toBe("Ищем…");
    expect(overlay.getAttribute("aria-live")).toBe("polite");
    // Слой — в body (портал), фиксированный поверх всего, с фокусом на себе.
    expect(overlay.parentElement).toBe(document.body);
    expect(overlay.className).toMatch(/\bfixed\b/);
    expect(overlay.className).toMatch(/\binset-0\b/);
    expect(document.activeElement).toBe(overlay);
    expect(photoButton().textContent).toBe("Ищем…");
    expect(photoButton().disabled).toBe(true);
    await waitFor(() => expect(photoAction).toHaveBeenCalledTimes(1));
    const sent = (photoAction.mock.calls[0] as unknown as [FormData])[0];
    expect((sent.get("photo") as File).type).toBe("image/jpeg");

    await act(async () => action.resolve());
  });

  it("redirect на тот же маршрут (без перемонтирования) — busy и слой снимаются", async () => {
    const action = deferred();
    const photoAction = vi.fn(() => action.promise);
    const { rerender } = render(<AiSearchBox labels={LABELS} photoAction={photoAction} />);

    pickPhoto();
    await waitFor(() => expect(photoAction).toHaveBeenCalled());
    const button = photoButton();
    expect(button.textContent).toBe("Ищем…");

    // Server action ответил redirect() → роутер показывает /katalog?…&aiPhoto=1:
    // та же страница, тот же экземпляр компонента, только новые props.
    await act(async () => action.reject(redirectError("/katalog?rock=оникс&aiPhoto=1#results")));
    rerender(<AiSearchBox labels={LABELS} photoAction={photoAction} defaultQuery="" />);

    await waitFor(() => expect(screen.queryByRole("status")).toBeNull());
    expect(photoButton()).toBe(button); // не перемонтирован
    expect(button.textContent).toBe("Найти по фото");
    expect(button.disabled).toBe(false);
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("ошибка поиска — сообщение, busy и слой снимаются", async () => {
    const photoAction = vi.fn(async () => {
      throw new Error("rate limit");
    });
    render(<AiSearchBox labels={LABELS} photoAction={photoAction} />);

    pickPhoto();
    expect((await screen.findByRole("alert")).textContent).toBe("Не удалось прочитать фото");
    expect(screen.queryByRole("status")).toBeNull();
    expect(photoButton().textContent).toBe("Найти по фото");
    expect(photoButton().disabled).toBe(false);
  });

  it("не картинка — сообщение сразу, без слоя и без запроса", () => {
    const photoAction = vi.fn();
    render(<AiSearchBox labels={LABELS} photoAction={photoAction} />);
    const input = document.querySelector('input[type="file"]') as HTMLInputElement;
    fireEvent.change(input, {
      target: { files: [new File(["x"], "a.pdf", { type: "application/pdf" })] },
    });
    expect(screen.getByRole("alert").textContent).toBe("Не удалось прочитать фото");
    expect(screen.queryByRole("status")).toBeNull();
    expect(photoAction).not.toHaveBeenCalled();
  });
});

describe("AiSearchBox — поиск по описанию", () => {
  it("пока форма отправляется — тот же слой «Ищем…», после ответа его нет", async () => {
    const action = deferred();
    const textAction = vi.fn(() => action.promise);
    render(<AiSearchBox labels={LABELS} textAction={textAction} />);

    fireEvent.change(screen.getByRole("textbox", { name: "Поиск по описанию" }), {
      target: { value: "светлый оникс" },
    });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Найти" }));
    });

    const overlay = await screen.findByRole("status");
    expect(overlay.textContent).toBe("Ищем…");
    expect(overlay.parentElement).toBe(document.body);
    expect(textAction).toHaveBeenCalledTimes(1);
    expect((textAction.mock.calls[0] as unknown as [FormData])[0].get("ai")).toBe("светлый оникс");

    await act(async () => action.resolve());
    await waitFor(() => expect(screen.queryByRole("status")).toBeNull());
    expect(screen.getByRole("button", { name: "Найти" })).toBeTruthy();
  });
});
