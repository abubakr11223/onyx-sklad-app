# Onyx'ni serverga ko'chirish — bitta buyruq

Vercel + Neon'dan o'z serveringizga. Ma'lumot yo'qolmaydi: import oldidan
zaxira olinadi, keyin har jadvaldagi qatorlar soni Neon bilan solishtiriladi.
Farq bo'lsa, o'rnatish to'xtaydi.

## Kerak bo'ladi

1. **Server (VPS):** Ubuntu 22/24, kamida 2 GB RAM, 20 GB disk. Kirish `root`.
2. **Domen:** masalan `onyx.uz`. DNS'da `A` yozuvi server IP manziliga qaratiladi.
   HTTPS'siz telefondagi kamera (QR) va iOS/Android ilovasi ishlamaydi.
3. **Neon ulanish satri:** Neon Console → Connect → **Direct connection**
   (`-pooler` yo'q), `postgresql://…` bilan boshlanadi.

## Bitta buyruq

Serverda (`ssh root@SERVER_IP`):

```bash
curl -fsSL https://raw.githubusercontent.com/abubakr11223/onyx-sklad-app/main/scripts/server-install.sh -o onyx-install.sh && sudo bash onyx-install.sh
```

Skript o'zi so'raydi: domen, email (sertifikat uchun), Neon satri. Qolganini
o'zi qiladi:

- Docker o'rnatadi; RAM kam bo'lsa swap qo'shadi.
- Kodni `/opt/onyx` ga yuklaydi.
- Maxfiy kalitlarni yaratadi (`/opt/onyx/.env.production`).
- Neon'dan ma'lumotni import qiladi va tekshiradi.
- Rasmlarni serverga ko'chiradi.
- Saytni HTTPS bilan ishga tushiradi.
- Har kuni avtomatik zaxira oladi.

Savolsiz o'rnatish uchun hammasini oldindan berish mumkin:

```bash
DOMAIN=onyx.uz ACME_EMAIL=siz@mail.uz IMPORT_DATABASE_URL='postgresql://…' ONYX_YES=1 sudo -E bash onyx-install.sh
```

## Keyin — `onyx` buyrug'i

| Buyruq | Nima qiladi |
|---|---|
| `onyx status` | Holat, manzil, oxirgi zaxira |
| `onyx logs` | Ilova jurnali |
| `onyx update` | Zaxira oladi, so'ng yangi versiyani o'rnatadi |
| `onyx backup` | Hozir zaxira (`/opt/onyx/backups`, 14 kun saqlanadi) |
| `onyx restore <fayl>` | Zaxiradan tiklash (avval joriy holat zaxiralanadi) |
| `onyx domain onyx.uz` | Domenni keyinroq ulash yoki almashtirish |
| `onyx owner` | Egasi parolini tiklash |
| `onyx telegram` | Telegram bot webhook'ini yangi domenga ulash |

## Ko'chirishdan keyin

1. Saytni yangi domenda ochib tekshiring: kirish, toshlar, sotuvlar, rasmlar.
2. **Telefon ilovalari** (iOS TestFlight, Android) hozir `onyx-sklad-app.vercel.app`
   ni ochadi. Yangi domen bilan qayta yig'ish kerak (`CAP_SERVER_URL`).
3. Bir necha kun hammasi joyida bo'lsa, Vercel va Neon'ni o'chiring.
   Shungacha ular zaxira bo'lib turadi.
