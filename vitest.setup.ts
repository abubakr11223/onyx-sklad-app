import { vi } from "vitest";

// next/font/google loaders (Inter — ilova; Lora/Montserrat — login sahifasi) — bular Next SWC kompilyatsiya-vaqti
// stublari. Vitest ostida (environment "node", Next transform yo'q) ularni chaqirish
// "X is not a function" beradi. layout.tsx ularni modul-darajasida chaqiradi va
// smoke.test.ts layout'ni import qiladi — shuning uchun global mock: next/font
// qaytaradigan { variable, className } shaklini qaytaramiz. UI/dizaynга ta'sir yo'q
// (test faqat metadata/tuzilishni tekshiradi).
vi.mock("next/font/google", () => ({
  Inter: () => ({ variable: "--font-inter", className: "" }),
  IBM_Plex_Sans: () => ({ variable: "--font-plex-sans", className: "" }),
  IBM_Plex_Mono: () => ({ variable: "--font-plex-mono", className: "" }),
  Montserrat: () => ({ variable: "--font-montserrat", className: "" }),
  Lora: () => ({ variable: "--font-lora", className: "" }),
  Cormorant_Garamond: () => ({ variable: "--font-cormorant", className: "" }),
}));

// revalidatePath/revalidateTag faqat Next so'rovi ichida ishlaydi; testlar server
// action'larni to'g'ridan-to'g'ri chaqiradi ("static generation store missing").
// Global no-op; o'z vi.mock("next/cache")iga ega test fayllari buni almashtiradi.
vi.mock("next/cache", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/cache")>()),
  revalidatePath: vi.fn(),
  revalidateTag: vi.fn(),
}));
