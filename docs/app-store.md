# Onyx — App Store (Unlisted) ga chiqarish

TestFlight sborkasi 90 kunda eskiradi. Shuning uchun ilova App Store'ga
**Unlisted** qilib chiqariladi: qidiruvda, kategoriyalarda, reytinglarda
ko'rinmaydi, faqat to'g'ridan-to'g'ri havola orqali o'rnatiladi. Yangilanish
App Store orqali o'zi keladi, muddati yo'q.

Apple tartibi ([Unlisted app distribution](https://developer.apple.com/support/unlisted-app-distribution)):
ilova avval App Review'ga yuboriladi (Review Notes'da "unlisted" deb
yoziladi), keyin Unlisted so'rov formasi yuboriladi. Ikkalasi tasdiqlangach
Pricing and Availability'da usul **Unlisted App** bo'ladi va havola chiqadi.
Ilova tasodifan ochiq chiqib ketmasligi uchun versiya **qo'lda chiqariladi**
(Manually release).

## Repo tomonida nima o'zgardi

| Narsa | Holat |
| --- | --- |
| Bundle ID | `uz.onyx.sklad` |
| Versiya | `MARKETING_VERSION = 1.0`, sborka raqamini Codemagic qo'yadi (TestFlight'dagi oxirgi + 1) |
| Qurilmalar | faqat iPhone (`TARGETED_DEVICE_FAMILY = 1`) — iPad skrinshotlari kerak emas; iPad'ga ham o'rnatsa bo'ladi (iPhone rejimida) |
| Ikonka | `AppIcon-512@2x.png` 1024×1024 |
| Eksport (shifrlash) | `ITSAppUsesNonExemptEncryption = false` — Apple savol bermaydi |
| Kamera/galereya ruxsati matni | bor (`NSCameraUsageDescription`, `NSPhotoLibraryUsageDescription`) |
| Privacy manifest | Capacitor 8 o'z manifesti bilan keladi; ilovaning o'z kodida "required reason" API yo'q |
| Maxfiylik siyosati + yordam | `https://onyxstone.uz/maxfiylik` (kirishsiz ochiladi; kontaktlar: Telegram-bot `TELEGRAM_BOT_USERNAME`, ixtiyoriy `ONYX_SUPPORT_EMAIL`, `ONYX_SUPPORT_PHONE`) |
| Ro'yxatdan o'tish | yo'q (hisobni admin ochadi) → hisobni ilova ichida o'chirish tugmasi talab qilinmaydi |
| Reklama/kuzatuv | yo'q |

## Do'kon sahifasi matnlari (Russian — asosiy til)

- **Name:** App Store Connect'dagi mavjud nom qoladi (telefonda baribir «Onyx»).
- **Subtitle (30 belgigacha):** `Склад натурального камня`
- **Promotional Text:** `Учёт камня, продажи и отгрузки — в одном приложении для сотрудников склада.`
- **Description:**

```
Onyx — рабочее приложение склада натурального камня для сотрудников и партнёров компании.

• Каталог камня: партии, плиты, остатки, места на складе, фото.
• Приёмка: новая партия и плиты с фото прямо с камеры телефона.
• Продажа, бронь и отгрузка с учётом остатков.
• Распил и бой: учёт обрезков и списаний.
• QR-коды на плитах: карточка открывается одним касанием.
• Клиенты, заявки, подборки для дизайнеров.
• Работа без интернета: действия сохраняются и отправляются, когда связь вернётся.
• Русский и узбекский языки.

Вход только по учётной записи, которую выдаёт администратор компании.
```

- **Keywords (100 belgigacha):** `склад,камень,мрамор,гранит,оникс,плиты,учёт,отгрузка,продажа,приёмка`
- **Support URL:** `https://onyxstone.uz/maxfiylik`
- **Marketing URL:** bo'sh qoladi
- **Privacy Policy URL:** `https://onyxstone.uz/maxfiylik`
- **Copyright:** `2026 Onyx`
- **Category:** Primary — **Business**, Secondary — **Productivity**
- **Price:** Free
- **Availability:** barcha mamlakatlar (xodimlarning Apple ID'si turli davlatda bo'lishi mumkin; Unlisted baribir qidiruvda chiqmaydi)
- **Age Rating:** hamma savolga "None/No" → 4+
- **Content Rights:** "Does your app contain, show, or access third-party content?" → **No**

### App Privacy (Конфиденциальность приложения)

"Do you or your third-party partners collect data from this app?" → **Yes**.
Har bir tur uchun: **Linked to the user — Yes**, **Used for tracking — No**,
maqsad — **App Functionality**.

- Contact Info → **Name**, **Phone Number**, **Email Address**
- User Content → **Photos or Videos**, **Other User Content** (mijozlar, zayavkalar)
- Identifiers → **User ID**

Boshqa hech narsa (Location, Health, Financial, Usage Data, Diagnostics, Purchases) belgilanmaydi.

## App Review Information

- **Sign-in required:** ✅
- **User name / Password:** Beta App Review'dan o'tgan mavjud demo akkaunt
  (TestFlight → Test Information → Sign-In Information'da turibdi —
  o'shandan nusxa olinadi). Review tugaguncha paroli o'zgartirilmaydi,
  ikki bosqichli kirish yoqilmaydi.
- **Contact:** ism, telefon, email — egasiniki.
- **Notes** (inglizcha):

```
Onyx is an internal warehouse app for a natural stone company in Uzbekistan
(stone slabs: intake, stock, sales, reservations, shipments). It is used only
by the company's employees and partners. Accounts are created by the company
administrator; there is no public sign-up. We are requesting UNLISTED APP
DISTRIBUTION for this app (request submitted via the unlisted app form).

Demo account: see the sign-in fields above.

What to check:
1. Sign in with the demo account.
2. Catalog: open any stone, see batches, slabs, photos and stock.
3. Camera: on a stone or batch, tap the photo button to take a slab photo
   (camera/photo library are used only when the user taps that button).
4. Offline: turn on Airplane mode, make a sale or shipment — it is queued
   and sent automatically when the connection returns.

The app does not contain ads, tracking or in-app purchases.
Interface languages: Russian and Uzbek.
```

## Unlisted so'rov formasi

Forma: <https://developer.apple.com/contact/request/unlisted-app/>
(Hamid akaning Apple ID'si bilan kiriladi). Formadagi savollarga javoblar:

- **App name:** App Store Connect'dagi nom
- **Apple ID (App ID):** `6844165352`
- **Bundle ID:** `uz.onyx.sklad`
- **Who will use the app / intended audience:**

```
Employees and business partners of a natural stone company in Tashkent,
Uzbekistan (warehouse staff, sales managers, warehouse leads, partner
designers) — about 20–50 people. Every user gets an account from the
company administrator; there is no public sign-up.
```

- **Why should the app be unlisted / how will it be distributed:**

```
The app is a private business tool for one company's stone warehouse
(stock, intake, sales and shipments). It has no value for the general public
and must not appear in App Store search. The company will send the direct
App Store link to its staff via its internal Telegram group. Staff use their
own (unmanaged) iPhones, so Apple Business Manager custom app distribution
is not suitable. Access inside the app is protected by individual accounts.
```

## Egasining qadamlari (Hamid akaning Mac'ida)

1. **Yangi sborka.** Bu PR merge bo'lgach Codemagic → `iOS → TestFlight` →
   Start new build. 10–20 daqiqada App Store Connect → TestFlight'da yangi
   sborka (5 yoki undan katta) "Processing"dan chiqadi.
2. **Skrinshotlar.** iPhone'da ilovadan 3–5 ta skrinshot (katalog, tosh
   kartochkasi, priyomka, sotuv, otgruzka). Faqat test ma'lumot ko'rinsin
   (TEST toshlari), haqiqiy mijoz ismi/telefoni ko'rinmasin. App Store
   6.9" o'lcham (1290×2796 yoki 1320×2868) talab qiladi — boshqa iPhone'da
   olingan bo'lsa, o'lchamga moslab beriladi.
3. **App Store Connect** → Apps → Onyx → **Distribution** → chapda
   **iOS App → 1.0 Prepare for Submission** (agar yo'q bo'lsa "+" →
   Version 1.0).
4. Skrinshotlarni **iPhone 6.9" Display** joyiga tashlash.
5. Promotional Text, Description, Keywords, Support URL — yuqoridagi
   matnlardan nusxa.
6. **Build** → "Add Build" → yangi sborkani tanlash.
   Export compliance so'ralmaydi (plist'da bor).
7. **App Review Information** → Sign-in required ✅, demo login/parol,
   kontakt, Notes — yuqoridagi matn.
8. **Version Release** → **Manually release this version**.
9. Save.
10. Chapda **App Information** → Category (Business / Productivity),
    Content Rights, Age Rating (hammasi None) → Save.
11. **Pricing and Availability** → Price: Free (0), Availability: All
    countries, App Distribution Methods: **Public** (Unlisted'ga Apple o'zi
    o'tkazadi) → Save.
12. **App Privacy** → Privacy Policy URL + yuqoridagi ma'lumot turlari →
    **Publish**.
13. 1.0 sahifasiga qaytib → **Add for Review** → **Submit for Review**.
14. Darhol Unlisted formasini yuborish (yuqoridagi matnlar bilan).
15. Apple javobi Hamid akaning pochtasiga keladi. Tasdiqlangach:
    Pricing and Availability'da **Unlisted App** va havola paydo bo'ladi →
    1.0 sahifasida **Release This Version** → havola xodimlarga.
16. Shundan keyin demo akkaunt parolini almashtirish mumkin.

## Rad etilsa

- **4.2 (Minimum functionality):** veb-sayt o'rami deb hisoblasa — javobda
  kamera, offline navbat, QR, ichki tizim ekanini ko'rsatamiz; kerak bo'lsa
  native qism qo'shiladi.
- **3.2 / Unlisted rad etilsa:** ilova ochiq (Public) bo'lib qoladi —
  shuning uchun Manually release; Release bosilmaydi, sabab o'qiladi.
- **2.1 (demo akkaunt ishlamadi):** login/parolni tekshirib, Reply bilan
  qayta yuboriladi.
