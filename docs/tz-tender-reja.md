# Tender ТЗ (onix-tz-sklad.pdf) — yetishmayotganlarni qilish rejasi

**Sana:** 2026-12-05 · **Manba:** «Техническое задание на разработку ИС управления
складом и продажами — Onix» (19 bet, tender varianti) · **Muallif:** P (reja, kod emas)

> Bu hujjat — reja. Har bir task kodga tushishdan oldin `active_tasks.md`ga
> yoziladi, approval gate odatdagidek ishlaydi. Baholar — bitta dasturchi uchun
> taxminiy ish kunlari (test + review bilan), shartnoma emas.

---

## 0. Avval ega hal qilishi kerak (kod boshlanmasdan)

| # | Savol | Nega muhim |
|---|---|---|
| Q1 | **Har bir plita alohida birlikmi (PDF §4.2) yoki partiya hisobi qoladimi (ADR-004)?** | PDF buni «ключевое требование» deydi, bizning asl TZ esa aksini talab qilgan: «priyomkada faqat partiya». Bu arxitektura qarori — Bosqich 5 butunlay shunga bog'liq. Tavsiya: **gibrid** (pastda T-17). |
| Q2 | Voronka bosqichlari qaysilar? PDF misoli: новый лид → в работе → презентация → согласование → оплата → отгрузка. | T-07 sxemasi. |
| Q3 | Рассрочка qanday: teng bo'laklarmi, qo'lda grafikmi? Foiz/penya bormi? | T-04. |
| Q4 | Счёт kimning rekvizitlari bilan chiqadi (bitta yuridik shaxsmi, bir nechtami)? | T-05. |
| Q5 | Бухгалтер nimani ko'radi/o'zgartiradi? (PDF: moliya + hisobotlar, ombor o'zgartirmaydi.) Администратор egadan nimasi bilan farq qiladi? | T-06. |
| Q6 | Excel fayllarining hozirgi namunalari (tosh turlari, qoldiqlar, mijozlar). | T-13 — namunasiz import yozib bo'lmaydi. |
| Q7 | 1C integratsiyasi hozir kerakmi yoki faqat «arxitektura tayyor» yetadimi? | T-15 hajmi. |

## 0.1 Ega qarorlari (2026-12-05)

| # | Qaror | Natija |
|---|---|---|
| Q1 | **Gibrid**: odatda partiya, qimmat yoki nostandart plitani alohida kiritish mumkin. | T-17 tasdiqlandi (Bosqich 5). |
| Q2 | Voronka hozircha kerak emas — ishni murakkablashtirmaslik. | T-07, T-12 — kechiktirildi. |
| Q3 | Alohida «рассрочка» kerak emas: «Должники» bor (qarzga sotish, muddat, qisman to‘lov, bir to‘lovni bir necha qarzga taqsimlash, botda eslatma). Foiz/penya — yo‘q. | T-04 — bekor. |
| Q4 | Счёт va buxgalteriya hozircha tegilmaydi. Mijoz kartasida yuridik / jismoniy shaxs — hozirgidek. | T-05 — bekor. T-06 (Бухгалтер roli) — kechiktirildi. |
| Q5 | Buxgalteriya hozircha tegilmaydi (Q4 bilan birga). | T-06 — kechiktirildi. |
| Q6 | Excel namunalari bo‘ladi — ega fayllarni yuboradi. | T-13 fayllarni kutadi. |
| Q7 | 1C hozircha kerak emas. | T-15 — kechiktirildi. |

---

## 1. Umumiy ko'rinish

| Bosqich | Mavzu | Tasklar | Taxminiy hajm |
|---|---|---|---|
| 1 | Tez yutuqlar | T-01 … T-06 | ~12–15 kun |
| 2 | Hisobotlar va eksport | T-08 … T-10 | ~12–14 kun |
| 3 | CRM | T-07, T-11, T-12 | ~14–17 kun |
| 4 | Migratsiya, integratsiya, xavfsizlik | T-13 … T-16 | ~15–18 kun |
| 5 | Plita geometriyasi | T-17 … T-20 | ~25–35 kun (Q1 ga bog'liq) |

Jami: taxminan **80–100 ish kuni** bitta dasturchiga; T1 + T2 parallel ishlasa —
taxminan 9–11 hafta. Ikki trek fayllar bo'yicha kesishmasligi uchun:

- **T1 — savdo/CRM treki:** bron, рассрочка, счёт, voronka, vazifalar, mijoz kartasi.
- **T2 — ombor/hisobot treki:** tosh xossalari, rollar, hisobotlar, eksport, import, geometriya.

---

## Bosqich 1 — tez yutuqlar

### T-01 · Bronni uzaytirish va tugash oldidan ogohlantirish (PDF §4.6.1) · T1 · S (2 kun)
- `Reservation`ga `extendedCount`/`extendedAt` (ixtiyoriy) — yoki faqat `expiresAt` yangilash + AuditLog `RESERVE_EXTEND`.
- `/bron`da «Продлить» tugmasi (namunalardagi `obraztsy` «Продлить срок» UX'ini qayta ishlatish). Cap — hozirgi 60 kunlik chegara.
- Cron `expire-reservations` yoniga: muddati **ertaga** tugaydigan bronlar bo'yicha menejerga Telegram xabar (`debt-reminders` naqshi, kuniga bir marta, takrorlanmaslik uchun `remindedAt`).
- **Qabul:** menejer o'z bronini uzaytiradi, egasi hammasini; tugashdan 1 kun oldin bitta xabar keladi; testlar: uzaytirish huquqi, expired bronni uzaytirib bo'lmaydi, xabar takrorlanmaydi.

### T-02 · Mijoz kartasini kengaytirish (PDF §4.7.1) · T1 · S (2–3 kun)
- `ClientType` enum: `INDIVIDUAL`, `COMPANY`, `DESIGN_STUDIO`, `CONTRACTOR`, `DEVELOPER` (migratsiya: B2C→INDIVIDUAL, B2B→COMPANY; B2C/B2B mantiqi ishlatilgan joylar mapping orqali saqlanadi).
- Yangi maydonlar: `email`, `messengers` (Json: telegram/whatsapp), `source` (enum yoki ma'lumotnoma), `requisites` (Json: ИНН, МФО, р/с, юр. адрес, директор) — faqat yuridik turlar uchun ko'rinadi.
- **Qabul:** forma `onyx-ui` kontraktiga mos; eski mijozlar to'g'ri ko'chadi; qidiruv e-mail bo'yicha ham ishlaydi.

### T-03 · Tosh xossalari strukturali + teglar (PDF §4.1) · T2 · S/M (3 kun)
- `StoneType`ga: `originCountry`, `densityGcm3`, `waterAbsorptionPct`, `frostResistanceCycles` (hammasi ixtiyoriy), `applications` (enum[]: пол, стена, фасад, влажные зоны, столешница, лестница…).
- `Tag` + `StoneTypeTag` — egasi UI'dan yangi teg yaratadi (PDF: «без участия разработчика»).
- Eski `properties` Json'dan avtomatik ko'chirish yo'q — faqat ko'rsatib qo'yiladi, qo'lda to'ldiriladi.
- **Qabul:** katalog/poisk teg va qo'llash sohasi bo'yicha filtrlaydi.

### T-04 · Рассрочка (PDF §4.6.3) · T1 · M (3–4 kun) · Q3 ga bog'liq
- `DebtInstallment` (debtId, seq, dueDate, amount, paidAmount, status). Qarz yaratishda «В рассрочку» — N oy / qo'lda grafik.
- To'lov kelganda eng eski ochiq bo'lakni yopadi (mavjud `Payment` → `Debt` oqimi ustiga).
- `debt-reminders` cron bo'lak muddatiga qarab ishlaydi.
- **Qabul:** grafik yig'indisi = qarz summasi (DB CHECK yoki tranzaksiya ichida tekshiruv); qisman to'lov bo'lakni qisman yopadi; muddati o'tgan bo'lak «Должники»da qizil.

### T-05 · Счёт va hujjat shablonlari (PDF §4.6.2) · T1 · M (3–4 kun) · Q4 ga bog'liq
- `CompanyProfile` (AppConfig ichida): rekvizitlar, logotip, imzo/muhr rasmi.
- Счёт на оплату — sotuv/отгрузка sahifasidan; mavjud накладная bilan bitta shablon tizimi (header/footer/izoh matnlari egasi tomonidan tahrirlanadi).
- Chop etish — print CSS (накладная kabi); PDF fayl — T-09 tayyor bo'lgach.
- **Qabul:** счёт raqami ketma-ket va unikal; summa sotuv bilan aynan mos; shablon matnini egasi o'zgartiradi, kod tegmasdan.

### T-06 · Бухгалтер va Администратор rollari (PDF §4.10.1) · T2 · M (3 kun) · Q5 ga bog'liq
- `Role` enum'ga `ACCOUNTANT`, `ADMIN`. `permissions.ts` matritsasiga qatorlar; deny-by-default.
- Бухгалтер: sotuvlar, to'lovlar, qarzlar, hisobotlar — faqat o'qish (+ to'lov qabul qilish, agar Q5 shuni desa). Ombor amallari — yo'q.
- Администратор: akkauntlar + sozlamalar; moliyaviy ma'lumot — Q5 bo'yicha.
- `nav-access.ts`, `role-labels.ts`, «Сотрудники» rol tanlovi, testlar (`permissions` matritsasi to'liq qamrab olinadi).
- **Qabul:** har yangi rol uchun sahifa/action gate testlari; bugungi 5 rolning xulqi o'zgarmaydi.

---

## Bosqich 2 — hisobotlar va eksport

### T-08 · Ombor hisobotlari (PDF §4.8.1) · T2 · M (4 kun)
- Ombor qiymati bugungi kunga (zakup narxi bo'yicha va sotuv narxi bo'yicha — ikkalasi; zakup faqat `canSeePurchasePrice`).
- Tuzilma: tosh turi / блок / status kesimida.
- Aylanish tezligi: tur bo'yicha o'rtacha «qabul → sotuv» kunlari va davr bo'yicha sotilgan/o'rtacha qoldiq.
- Неликвид: N kundan ortiq yotgan partiya/plitalar (N — sozlamada, default 180).
- Boy va qoldiqlar hajmi davr bo'yicha (`Piece` BROKEN/OFFCUT).
- **Qabul:** raqamlar `inventory.ts` formulalari bilan mos (bitta manba); 20 000 yozuvli `seed-perf` bazasida < 2 s.

### T-09 · Excel/PDF eksport (PDF §4.8.4) · T2 · M (4–5 kun)
- Umumiy qatlam: `src/lib/report-export/` — hisobot = {columns, rows, filters} → xlsx (`exceljs`) yoki PDF (`pdfkit` + kirill shrifti ichiga joylanadi).
- Har hisobot sahifasida «Excel» / «PDF» tugmasi, joriy filtr va sana diapazoni bilan; route `api/report/[name]` rol gate bilan.
- **Qabul:** kirill to'g'ri chiqadi; summalar UI bilan aynan bir xil; zakup ustunlari ruxsatsiz rolga eksportda ham chiqmaydi (test).

### T-10 · Sotuv hisobotlari va dashboard (PDF §4.8.2, §4.9) · T2 · M (4–5 kun) · T-08 dan keyin
- Yalpi foyda = sotuv − zakup (partiya `purchasePrice` asosida), davr: kun/hafta/oy/chorak/yil, oldingi davr bilan solishtirish.
- Top turlar, mijoz turi bo'yicha tuzilma (T-02 dan keyin), o'rtacha chek segment bo'yicha.
- Сводка'ga: foyda dinamikasi grafigi, ombor qiymati, voronka prognozi (T-07 dan keyin qo'shiladi), kritik hodisalar bloki (muddati o'tgan to'lovlar, tugayotgan bronlar).
- Grafiklar `dataviz` qoidalari bo'yicha; telefonda ham o'qiladi (PDF §4.9 «с любого устройства»).

---

## Bosqich 3 — CRM

### T-07 · Savdo voronkasi va bitimlar (PDF §4.7.2) · T1 · L (7–8 kun) · Q2 ga bog'liq
- Modellar: `DealStage` (name, order, kind: OPEN/WON/LOST, isActive — egasi UI'dan tahrirlaydi), `Deal` (clientId, managerId, stageId, title, expectedAmount, currency, expectedCloseAt, leadId?, saleRecordId?), `DealStageChange` (tarix).
- `Lead` → «Создать сделку»; sotuv bitimga bog'lanadi va bitim WON bosqichiga o'tadi.
- `/sdelki` — kanban (desktop) + ro'yxat (telefon); bosqich almashtirish tarixga yoziladi.
- Menejer faqat o'zinikini ko'radi (`canSeeAllClients` naqshi).
- Konversiya: bosqichdan bosqichga o'tish ulushi va o'rtacha vaqt — T-10 hisobotiga.
- **Qabul:** bosqichlarni o'chirib bo'lmaydi, faqat arxivlash (tarix buzilmasin); WON bitim sotuvsiz yopilmaydi (yoki ega ruxsati bilan).

### T-11 · Vazifalar va kalendar (PDF §4.7.3) · T1 · M (4–5 kun)
- `Task` (title, assigneeId, createdById, clientId?, dealId?, dueAt, doneAt, comment).
- `/zadachi`: «Сегодня / Просрочено / Неделя» + oylik kalendar ko'rinishi; mijoz va bitim kartasida vazifalar bloki.
- Eslatma: cron har 15 daqiqada muddati kelgan vazifa bo'yicha Telegram xabar (bir marta).
- **Qabul:** menejer o'ziniki, egasi hammasini; muddati o'tgan vazifa сводка'da sanaladi.

### T-12 · Menejer faolligi hisoboti (PDF §4.8.3 to'ldiruvchi) · T1 · S (2 kun) · T-07, T-11 dan keyin
- `svodka-ratings` ga: ishdagi mijozlar soni, bajarilgan vazifalar, voronka konversiyasi.

---

## Bosqich 4 — migratsiya, integratsiya, xavfsizlik

### T-13 · Excel'dan import (PDF §8) · T2 · L (5–6 kun) · Q6 ga bog'liq
- Uch import: tosh turlari, ombor qoldiqlari (partiya + joy), mijozlar.
- Oqim: fayl yuklash → ustunlarni moslash → **sinov rejimi** (xatolar ro'yxati, hech narsa yozilmaydi) → tasdiqlash → bitta tranzaksiyada yozish → hisobot.
- Takroriy import dublikat yaratmaydi (kalit: tosh kodi / telefon).
- Faqat OWNER/ADMIN. Har importdan oldin avtomatik zaxira (`backup` cron route'i).
- **Qabul:** 10 000 qatorli fayl < 1 daqiqa; noto'g'ri qator butun importni to'xtatmaydi, lekin sinov rejimida ko'rinadi.

### T-14 · Moslashuvchan rollar (PDF §4.10.2) · T2 · L (6–8 kun) · T-06 dan keyin
- Bugun rollar `enum` + `permissions.ts` matritsasi (≈38 fayl rol nomiga bevosita tayanadi). Reja:
  1. `RoleDefinition` jadvali: name, baseRole (mavjud enum), capability overrides (Json).
  2. `getCapabilities()` = baseRole matritsasi + overrides. Qolgan kod o'zgarmaydi — hammasi capability orqali.
  3. «Сотрудники»da «Роли» tab: rol yaratish, capability checkbox'lari (guruhlangan).
  4. Rol nomiga to'g'ridan-to'g'ri `role === "OWNER"` tekshiruvlari capability'ga ko'chiriladi (≈17 fayl).
- Xavfsizlik: OWNER capability'larini (akkaunt boshqaruvi) hech bir custom rolga berib bo'lmaydi.
- **Qabul:** mavjud 5 rol uchun barcha permission testlari o'zgarmasdan o'tadi.

### T-15 · REST API (PDF §5.4.2) · T2 · M (3–5 kun) · Q7 ga bog'liq
- `ApiToken` (hash, name, scopes, lastUsedAt, revokedAt) — egasi «Сотрудники»da yaratadi.
- `/api/v1/` read-only: sales, payments, clients, stock; sahifalash, `updatedSince` filtri.
- OpenAPI hujjati `docs/api.md`. Rate limit.
- **Qabul:** token'siz 401, scope'siz 403; zakup narxi faqat alohida scope bilan.

### T-16 · Ikki faktorli kirish (PDF §5.2, ixtiyoriy) · T2 · S (2 kun)
- Parol bilan kirishda ikkinchi qadam — Telegram'ga 6 xonali kod (bot va `telegramId` bor). TOTP — keyinga.
- Foydalanuvchi bo'yicha yoqiladi; egasi uchun majburiy qilish sozlamasi.

---

## Bosqich 5 — plita geometriyasi (Q1 ga bog'liq)

### T-17 · Plitalarni alohida hisoblash — gibrid rejim (PDF §4.2) · T2 · XL (8–12 kun)
**Tavsiya:** ADR-004'ni bekor qilmaslik, ustiga ixtiyoriy rejim qo'shish.
- Partiyaga `trackSlabs: Boolean`. Yoqilganda priyomkada N ta `Slab` darhol yaratiladi (partiya o'lchami default, keyin har birini tahrirlash mumkin) — **4.2.2 «массовое добавление»**.
- Yoqilmagan partiyalar bugungidek ishlaydi. Eski partiyani istalgan vaqtda «поштучно» ga o'tkazish — qolgan erkin qoldiqdan plitalar ajratiladi.
- Har plitada: unikal kod (mavjud `code`), shakl (T-18), nuqsonlar ro'yxati (`SlabDefect`: tur, izoh, foto), joy, status, tarix.
- Statuslar: PDF «разделена» va «списана» → `UnitStatus`ga `SPLIT`, `WRITTEN_OFF`.
- **Majburiyat:** ADR-006 — har plita yaratish/o'chirish `lockBatchForUpdate` ostida; §3 invariant (partiya = erkin + ajratilgan + sotilgan) testlar bilan.
- **Qabul:** aralash ombor (bir qismi поштучно, bir qismi partiya) qoldiqlari sxoditsya; 10 000 plitali partiyalar bilan poisk < 5 s (PDF §5.1).

### T-18 · Ixtiyoriy shakl chizish asbobi (PDF §4.2.1) · T2 · L (5–7 kun)
- `chertyoj.ts` (bugun faqat AI-siluet) ustiga: foydalanuvchi tomonlar uzunligi (mm) va burchaklarni (°) ketma-ket kiritadi → polygon quriladi, jonli SVG ko'rinadi; yopilmagan shakl — xato ko'rsatiladi.
- Saqlash: `Slab.shape` / `Piece.shape` (mm koordinatali polygon). To'rtburchak — 3 parametr bilan (bugungidek).
- Keyingi amallarda shaklni tahrirlash.

### T-19 · Чертёж bo'yicha kesish (PDF §4.4.1) · T2 · L (5–6 kun) · T-17, T-18 dan keyin
- Plita чертёжида kesish chizig'i (ikki nuqta yoki tomon + masofa) → polygon ikkiga bo'linadi.
- Bitta tranzaksiyada: sotilgan qism (SaleRecord), qoldiq (`Piece` OFFCUT, yangi shakl va gabarit bilan, joyi — asl plitaniki), asl plita → `SPLIT`.
- Sinish (§4.4.2) ham shu asbob bilan 2+ bo'lakka; «обрезок поломки» tegi = `PieceKind.BROKEN` (bor).

### T-20 · Geometrik qidiruv va chiqindi bo'yicha saralash (PDF §4.5) · T2 · L (5–7 kun) · T-18 dan keyin
- Kirish: buyurtma shakli (to'rtburchak yoki polygon). Har plita/qoldiq uchun: shakl ichiga sig'adimi (polygon-in-polygon, 0/90/180/270° burish; keyin — erkin burchak).
- Saralash: chiqindi = (plita yuzasi − buyurtma yuzasi), eng kami birinchi; qoldiqlar va boy bo'laklari birinchi blokda (bugungidek).
- Natijada: gabarit, shakl miniatyurasi, nuqsonlar, joy → «Забронировать».
- **Qabul:** 20 000 birlikda < 5 s (PDF §5.1) — avval SQL'da gabarit bo'yicha oldindan filtr, keyin JS'da aniq geometriya.

### T-21 · Yetkazib beruvchi, hujjatlar, joy taklifi (PDF §4.3.1) · T2 · M (3–4 kun)
- `Supplier` ma'lumotnomasi (`supplierNote` o'rniga, eski matn saqlanadi).
- Partiyaga hujjat biriktirish (PDF/rasm, Blob'da).
- Joy taklifi: shu tur/o'lchamdagi plitalar turgan блок → bo'sh joyi bor блок (karta-sklada ma'lumotidan).

---

## 2. Xavflar

1. **Q1 hal qilinmasdan Bosqich 5 boshlanmaydi.** Poshtuchno hisob — asl TZ'ga zid; ega «ha» desa ham gibrid rejim bugungi ishlaydigan oqimni buzmaydi.
2. **T-14 (custom rollar)** — butun ruxsat tizimiga tegadi. Faqat T-06 dan keyin va to'liq permission test qamrovi bilan.
3. **PDF eksport kirill shrifti** — shriftni repoga joylash kerak (litsenziyasi ochiq shrift: masalan Inter / PT Sans).
4. **Hisobot tezligi** — 100 000 plita / 200 000 bitim (PDF §5.1) uchun indekslar va `seed-perf` bilan o'lchash har hisobot task'ining qabul shartiga kiradi.
5. Har task: `npm run build` + `npm test` + lint, migratsiya orqaga qaytariladigan bo'lsin, `onyx-ui` qoidalari.

## 3. Tartib (qisqa)

```
Q1–Q7 javoblari
  ├─ Bosqich 1: T-01 T-02 T-04 T-05 (T1)  ║  T-03 T-06 (T2)
  ├─ Bosqich 2: T-07 voronka (T1)          ║  T-08 → T-09 → T-10 (T2)
  ├─ Bosqich 3: T-11 → T-12 (T1)           ║  T-13 (T2)
  ├─ Bosqich 4: T-16 (T1)                  ║  T-14 → T-15 (T2)
  └─ Bosqich 5: T-21 (T1)                  ║  T-17 → T-18 → T-19, T-20 (T2)
```
