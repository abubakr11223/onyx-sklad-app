// @vitest-environment jsdom
//
// Карточка камня /kamen на узбекском: клиентские части (лайтбокс, загрузка
// текстуры) берут подписи из src/i18n/kamen.ts по языку LocaleProvider, а
// помощники lib (тип по коду, признаки, ошибки текстуры, строки /k) — по
// параметру locale. Без locale — прежний русский.
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock("@vercel/blob/client", () => ({ upload: vi.fn() }));
vi.mock("@/app/kamen/texture-actions", () => ({
  saveUploadedTexture: vi.fn(),
  uploadTextureFile: vi.fn(),
}));

import PhotoLightbox from "@/app/kamen/[id]/PhotoLightbox";
import TextureUploader from "@/app/kamen/[id]/TextureUploader";
import { LocaleProvider } from "@/lib/i18n/client";
import { STONE_CODE_KIND_RU, stoneCodeKindLabel } from "@/lib/stone-code";
import { patternLabel, toneLabel, traitColorLabel } from "@/lib/stone-traits";
import {
  ASPECT_WARNING_RU,
  TEXTURE_ERROR_RU,
  aspectWarningText,
  textureErrorText,
} from "@/lib/textures";
import kamen from "@/i18n/kamen";

afterEach(cleanup);

const CYRILLIC = /[А-Яа-яЁё]/;
const photos = [{ id: "p1", caption: "Snimok", stale: true }];

describe("клиентские части карточки — uz", () => {
  it("лайтбокс: aria-label и пометка «переснять» по-узбекски", () => {
    render(
      <LocaleProvider locale="uz">
        <PhotoLightbox photos={photos} />
      </LocaleProvider>,
    );
    expect(screen.getByLabelText(kamen.uz.lbOpen)).toBeTruthy();
    expect(document.body.textContent ?? "").not.toMatch(CYRILLIC);
  });

  it("лайтбокс без провайдера — русский, как раньше", () => {
    render(<PhotoLightbox photos={photos} />);
    expect(screen.getByLabelText("Открыть фото во весь экран")).toBeTruthy();
  });

  it("кнопка загрузки текстуры — uz", () => {
    render(
      <LocaleProvider locale="uz">
        <TextureUploader code="ONX-TEST1" mode="direct" hasTexture={false} />
      </LocaleProvider>,
    );
    expect(screen.getByText("Tekstura yuklash")).toBeTruthy();
  });
});

describe("помощники lib — uz", () => {
  it("тип находки по коду ONX", () => {
    expect(stoneCodeKindLabel("BATCH", "uz")).toBe("Partiya");
    expect(stoneCodeKindLabel("BATCH")).toBe(STONE_CODE_KIND_RU.BATCH);
    expect(STONE_CODE_KIND_RU.PIECE).toBe("Бой / остаток");
  });

  it("признаки камня: тон, рисунок, цвет", () => {
    expect(traitColorLabel("синий", "uz")).toBe("ko‘k");
    expect(traitColorLabel("синий")).toBe("синий");
    expect(toneLabel("LIGHT", "uz")).not.toMatch(CYRILLIC);
    expect(patternLabel("VEINS", "uz")).not.toMatch(CYRILLIC);
    expect(toneLabel("LIGHT")).toMatch(CYRILLIC);
  });

  it("ошибки текстуры: русский текст прежний, узбекский — без кириллицы", () => {
    expect(textureErrorText("tooSmall")).toBe(TEXTURE_ERROR_RU.tooSmall);
    expect(aspectWarningText()).toBe(ASPECT_WARNING_RU);
    expect(textureErrorText("tooSmall", "uz")).not.toMatch(CYRILLIC);
    expect(textureErrorText("tooSmall", "uz")).toMatch(/\d/);
    expect(aspectWarningText("uz")).not.toMatch(CYRILLIC);
  });

  it("служебные строки /k (public-card)", () => {
    expect(kamen.uz.card.pattern("A")).toBe("naqsh «A»");
    expect(kamen.ru.card.batchFrom("01.02.2026")).toBe("партия от 01.02.2026");
  });
});
