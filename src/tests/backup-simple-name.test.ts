import { describe, expect, it } from "vitest";
import { friendlyBackupFilename, detectFormat, packBackup } from "@/lib/backup-file";
import { snapshotDayLabel } from "@/lib/db-snapshot";
import telegram from "@/i18n/telegram";

// Telegram'ga keladigan kunlik fayl oddiy ishchilar uchun tushunarli bo'lsin:
// «Onyx ma’lumotlari 13.12.2026» — texnik so'zlarsiz.
describe("kunlik zaxira: oddiy nom va matn", () => {
  it("sana DD.MM.YYYY ko'rinishida (cron 21:00 UTC → tugagan ish kuni)", () => {
    expect(snapshotDayLabel("2026-12-13T21:00:00.000Z")).toBe("13.12.2026");
  });

  it("fayl nomi o'z tilida, texnik so'zlarsiz", () => {
    const uz = friendlyBackupFilename(telegram.uz.backup.fileName("13.12.2026"));
    const ru = friendlyBackupFilename(telegram.ru.backup.fileName("13.12.2026"));
    expect(uz).toBe("Onyx ma’lumotlari 13.12.2026.onyx");
    expect(ru).toBe("Данные Onyx за 13.12.2026.onyx");
    for (const name of [uz, ru]) {
      expect(name).not.toMatch(/backup|json|\.gz|\.enc/i);
    }
  });

  it("sarlavhada texnik so'z yo'q", () => {
    for (const l of ["uz", "ru"] as const) {
      const title = telegram[l].backup.captionTitle("13.12.2026");
      expect(title).not.toMatch(/backup|json|gz|шифр|shifr|hash|хеш|xesh|резервн|zaxira/i);
    }
  });

  it("nom o'zgargani bilan fayl ichi o'sha — tiklash baytlardan taniydi", () => {
    const snapshot = { takenAt: "2026-12-13T21:00:00.000Z", counts: {}, rows: {} } as never;
    const packed = packBackup(snapshot, (s) => JSON.stringify(s), null);
    expect(detectFormat(packed.bytes)).toBe("gzip");
  });

  it("fayl nomida taqiqlangan belgi bo'lmaydi", () => {
    expect(friendlyBackupFilename("a/b:c")).toBe("a b c.onyx");
  });
});
