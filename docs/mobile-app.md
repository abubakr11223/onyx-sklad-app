# Onyx — приложение для Android и iPhone

Onyx ставится на телефон как обычное приложение:

- **Android** — файл APK, который отправляется людям напрямую (Telegram, SMS-ссылка).
- **iPhone** — через **TestFlight** по публичной ссылке, отправленной по SMS.

Приложение — тонкая оболочка [Capacitor](https://capacitorjs.com) 8, которая
открывает развёрнутый сайт (Vercel). Весь код — на сервере: правки сайта
приходят в приложение сразу, пересобирать его нужно только при изменении
самой оболочки (значок, id, адрес сайта, версия) или раз в ~80 дней для
TestFlight (см. ниже).

## Что где лежит

| Что | Где |
| --- | --- |
| id приложения, название, адрес сайта по умолчанию, цвета | `capacitor.config.ts` (`APP_ID`, `APP_NAME`, `DEFAULT_SERVER_URL`) |
| Подготовка и синхронизация нативных проектов | `scripts/cap-sync.ts` (`npm run cap:sync`) |
| Android-проект | `android/` |
| iOS-проект (Xcode, Swift Package Manager) | `ios/` |
| Сборка в облаке (iOS → TestFlight, Android → APK) | `codemagic.yaml` |
| Офлайн-просмотр (service worker) | `public/sw.js`, `src/components/ServiceWorkerRegister.tsx` |
| Страница «Нет интернета» | `public/offline.html` (её же копия — страница ошибки в приложении) |
| Полоса «Нет интернета — показаны сохранённые данные» | `src/components/OfflineBanner.tsx` |
| Отказ отправки формы без сети | `src/components/OfflineSubmitGuard.tsx` |
| Кнопка «Назад» Android, заставка | `src/components/NativeAppBridge.tsx` |
| Тексты (RU + UZ) | `src/i18n/offline.ts`, `src/i18n/offline-queue.ts` |
| Запись без интернета (очередь) | `src/lib/offline/*`, `src/components/OutboxIndicator.tsx`, `src/app/api/offline/replay/route.ts` |
| Защита от двойной записи (продажа, отгрузка) | `src/lib/mutation-claim.ts` (бой и разрез — `src/app/razbit/break-receipt.ts`) |

Папки `mobile/www/`, `android/app/build/`, `android/app/src/main/assets/public/`,
`ios/App/App/public/` создаются при сборке и в git не попадают.

## Адрес сайта (`CAP_SERVER_URL`)

Приложение открывает сайт по адресу из переменной `CAP_SERVER_URL`. Без неё —
`https://onyxstone.uz` (то же, что печатается в QR-этикетках).
Адрес должен быть `https://`. Приложение ходит только на этот сайт; остальные
ссылки открываются в браузере телефона.

Пересобрать APK с другим адресом — **одна команда**:

```bash
CAP_SERVER_URL=https://НОВЫЙ-АДРЕС npm run android:apk
```

Для iPhone — поменять `CAP_SERVER_URL` в `codemagic.yaml` (оба workflow) и
запустить сборку в Codemagic. `npm run cap:sync` сам впишет новый адрес в
`ios/App/App/Info.plist` (`WKAppBoundDomains`), иначе на iPhone не будет
работать офлайн-просмотр.

> Важно: адрес сайта «зашит» в приложение. Если домен сменится, людям нужно
> поставить новую сборку. Поэтому лучше один раз выбрать постоянный адрес
> (свой домен) до раздачи приложения.

## Офлайн: что работает и что нет

- Страницы, которые человек **уже открывал**, без интернета показываются из
  сохранённых, сверху полоса «Нет интернета — показаны сохранённые данные».
- Страница, которую не открывали, — экран «Нет интернета» с кнопкой «Повторить»
  (связь вернулась — открывается сама).
- Без интернета **записываются**: продажа, отгрузка (целиком и по строке),
  бой, разрез. Форма сохраняется на телефоне (IndexedDB) — «Сохранено на
  телефоне», — и уходит сама, когда связь вернулась (при появлении сети, при
  возврате в приложение, раз в 30 секунд). Внизу плашка «Не отправлено: N»,
  по тапу — список: что ждёт, что сервер не принял и почему, «Отправить ещё
  раз», «Удалить».
- Каждая запись несёт `mutationId` (UUID). Сервер держит квитанцию
  `MutationReceipt`: повтор той же записи (двойное касание, обрыв связи после
  записи, повтор из очереди) не продаёт и не отгружает второй раз, а
  показывает тот же итог. Все проверки (остаток, бронь, права) делает сервер в
  момент отправки — если камень за это время продали, запись придёт в список
  «Сервер не принял» с причиной.
- Повтор идёт через `POST /api/offline/replay`: тот же server action, что у
  формы; проверка своего домена, сессии и того, что запись сделана этим же
  пользователем (на общем телефоне чужие записи не уходят под другим входом).
- Чтобы выбрать камень и клиента без сети, на телефоне держится копия того,
  что уже открывали: ответы выбора камня (и всё, что он находил), карточки
  плит/партий для боя, цели продажи вида, объекты клиента, справочник
  клиентов продавца (обновляется раз в 30 минут при сети). Копия — личная,
  при входе другого пользователя удаляется.
- Остальные формы без интернета не отправляются: «Нет интернета — не
  отправлено…», кнопка не зависает. Приёмка, как и раньше, держит черновик.
- Не работает без сети: новый клиент / новый объект в форме продажи, ИИ-обвод
  по фото при бое, выдача образца, вид камня, который на этом телефоне ни разу
  не открывали.
- Сохранённые страницы — личные. При выходе или входе другого пользователя они
  удаляются целиком: на общем телефоне чужие данные не видны.
- Никогда не сохраняются: вход/выход, Telegram-вход, ссылки с токеном,
  `/api/*` (кроме картинок), отправка форм.

Service worker включается только в production-сборке (`next build`), в
`next dev` и в тестах его нет. Сделан рукописным файлом `public/sw.js`, без
`@serwist/next`: Next 16 собирает Turbopack'ом, а `@serwist/next` — плагин
webpack; рукописный файл не меняет сборку Vercel (`vercel-build` остаётся
`prisma generate && next build`).

## Android

### Сборка APK на своём компьютере

Нужны: Node 22, JDK 21 (или 17), Android SDK (Android Studio или
command-line tools, `ANDROID_HOME`).

```bash
npm ci
# ключ подписи — из переменных окружения (имена как в Codemagic):
export CM_KEYSTORE_PATH=/надёжное/место/onyx-release.jks
export CM_KEYSTORE_PASSWORD=...  CM_KEY_ALIAS=onyx  CM_KEY_PASSWORD=...
export ANDROID_VERSION_CODE=2     # каждая новая APK — номер больше прежнего
CAP_SERVER_URL=https://onyxstone.uz npm run android:apk
# готово: android/app/build/outputs/apk/release/app-release.apk
```

- `npm run android:apk:debug` — отладочная APK (без ключа, для проверки).
- `ANDROID_VERSION_CODE` — номер сборки. Android обновляет приложение поверх
  старого, только если номер больше. В Codemagic номер ставится сам
  (номер сборки Codemagic). Версия для людей — `ANDROID_VERSION_NAME`
  (по умолчанию `1.0.<номер>`).

### Раздача

APK отправляется людям файлом. При первой установке телефон попросит
разрешить «установку из этого источника» (Telegram / браузер) — это нормально.
Новая версия ставится поверх старой тем же способом; вход и данные сохраняются.

### Ключ подписи — хранить как деньги

Каждая APK подписана ключом (`onyx-release.jks` + пароль). Android ставит
обновление **только** если оно подписано тем же ключом.

- **Потерян ключ или пароль** — новые версии не встанут поверх старой: всем
  людям придётся удалить приложение и поставить заново.
- **Ключ утёк** — кто угодно сможет выпустить «обновление» Onyx.

Что делать:

1. Хранить файл `.jks` и пароль в двух местах: менеджер паролей (1Password,
   Bitwarden) + зашифрованная флешка/диск у владельца.
2. Загрузить ключ в Codemagic (ниже) — там он хранится зашифрованным.
3. Никогда не класть `.jks`, пароли, `signing.env` в git и в чаты
   (`.gitignore` уже запрещает `*.jks`, `*.keystore`).

Ключ, которым подписана первая APK, создан при разработке и передаётся
владельцу отдельно (файл + пароль) — дальше использовать только его. Новый ключ
(если нужен) создаётся так:

```bash
keytool -genkeypair -v -keystore onyx-release.jks -alias onyx \
  -keyalg RSA -keysize 4096 -validity 10000
```

### Android в Codemagic

1. Codemagic → **Team settings → Code signing identities → Android keystores**
   → загрузить `onyx-release.jks`, ввести пароль, alias `onyx`, пароль ключа.
   **Reference name: `onyx_release_keystore`** (это имя стоит в `codemagic.yaml`).
2. Приложение в Codemagic → **Start new build** → workflow **Android →
   подписанный APK**. APK — в артефактах сборки.

### Что проверено / настроено

- Разрешения: `INTERNET` и `CAMERA`. Камера нужна сканеру QR внутри
  приложения (живая камера в странице) — без объявления WebView отказывает
  молча, и остаётся только ввод кода вручную. Спрашивается один раз. Галерея
  для `<input type="file">` — системный выбор файла, без разрешений.
- Скачивание файлов (Excel-отчёты, архив текстур для 3D, документы поставки):
  `MainActivity` отдаёт ссылку системному загрузчику вместе с cookie сессии;
  файл попадает в «Загрузки», готовность — в уведомлении. На iPhone файл
  уходит в системное «Поделиться» (`src/lib/native-download.ts`,
  `NativeAppBridge`) — пересборка для этого не нужна.
- Строка состояния и панель навигации — `#16130F`, светлые значки; на
  Android 15+ (edge-to-edge) цвет даёт страница, отступы — `env(safe-area-inset-*)`.
- Аппаратная «Назад»: назад по истории; на главной и на входе — выход из приложения.
- Масштабирование страницы жестами выключено.

## iPhone (TestFlight)

> App Store (Unlisted) — отдельная инструкция: [app-store.md](app-store.md).

На этом компьютере iOS-сборки нет (нужен macOS) — iPhone-версия собирается
в Codemagic на Mac в облаке и сама загружается в TestFlight.

### Шаги владельца (один раз)

У владельца **уже есть** платный Apple Developer Program (в нём раньше
публиковалось приложение в App Store). Новый аккаунт не нужен.

1. **Проверить, что членство активно.** [developer.apple.com/account](https://developer.apple.com/account)
   → Membership details: дата окончания в будущем. Если истекло — продлить
   (без этого TestFlight не работает).
2. **Создать запись приложения.** [App Store Connect](https://appstoreconnect.apple.com)
   → Apps → «+» → New App, в том же аккаунте:
   - Platform: iOS; Name: `Onyx` (если имя занято в App Store — например
     `Onyx Sklad`; на телефоне всё равно будет «Onyx»);
   - Primary language: Russian;
   - Bundle ID: **`uz.onyx.sklad`** (если его нет в списке — сначала
     developer.apple.com → Certificates, IDs & Profiles → Identifiers → «+»
     → App IDs → Explicit, `uz.onyx.sklad`);
   - SKU: любое, например `onyx-sklad`.
   - После создания: App Information → **Apple ID** (число) — вписать в
     `codemagic.yaml` вместо `APP_STORE_APPLE_ID: "0000000000"`.
3. **Создать API-ключ App Store Connect.** App Store Connect → Users and
   Access → **Integrations → App Store Connect API** → Team Keys → «+»:
   имя `Codemagic`, доступ **App Manager**. Скачать файл `.p8` (скачивается
   только один раз!), записать **Issuer ID** и **Key ID**.
4. **Добавить ключ в Codemagic.** Codemagic → Team settings → Integrations →
   **Developer Portal → Manage keys → Add key**: имя ключа
   **`Onyx App Store Connect`** (ровно это имя стоит в `codemagic.yaml`),
   Issuer ID, Key ID, файл `.p8`. Сертификат подписи и профиль Codemagic
   создаст сам.
5. **Группа тестировщиков.** App Store Connect → приложение → TestFlight →
   **External Testing → «+»** → группа **`Onyx`** (это имя стоит в
   `codemagic.yaml`, `beta_groups`).
6. **Первая сборка.** Codemagic → Start new build → workflow **iOS →
   TestFlight**. Сборка загрузится в TestFlight и уйдёт в группу `Onyx`.
   Для внешних тестировщиков первая сборка проходит **Beta App Review** у
   Apple — обычно около суток. Следующие сборки проверяются обычно быстро.
   Если Apple спросит «что тестировать» / контакты — заполнить в TestFlight →
   Test Information (можно указать тестовый логин).
7. **Публичная ссылка.** TestFlight → группа `Onyx` → **Public Link →
   Enable**. Эту ссылку отправлять людям по SMS. Человек ставит приложение
   **TestFlight** из App Store, открывает ссылку → «Установить».

### Каждые ~80 дней

Сборка в TestFlight **истекает через 90 дней** — после этого приложение на
телефонах перестаёт открываться. Поэтому новую сборку нужно выпускать **не
реже чем раз в ~80 дней**:

- Codemagic → приложение → **Scheduled builds → Add new schedule**,
  workflow **iOS → TestFlight**; если подходящего интервала нет — поставить
  напоминание в календарь на каждые 80 дней и нажать Start new build;
- люди получат обновление через TestFlight (можно включить автообновление
  в TestFlight на телефоне).

### Что настроено в iOS-проекте

- Bundle ID `uz.onyx.sklad`, название «Onyx», iOS 15+.
- Строка состояния: светлые значки, страница под ней; отступы —
  `env(safe-area-inset-*)` (верх — `globals.css`, низ — нижняя панель и
  липкие кнопки).
- **App-Bound Domains** (`WKAppBoundDomains` в `Info.plist` + 
  `limitsNavigationsToAppBoundDomains` в `capacitor.config.ts`): без этого
  в WKWebView не работает service worker, то есть офлайн-просмотр.
  Хост берётся из `CAP_SERVER_URL` при `npm run cap:sync` (в git лежит
  `onyxstone.uz`).
- Тексты разрешений камеры и фото (`NSCameraUsageDescription`,
  `NSPhotoLibraryUsageDescription`), `ITSAppUsesNonExemptEncryption = false`
  (Apple не спрашивает про шифрование при каждой загрузке).
- Номер сборки — последний в TestFlight + 1 (ставит Codemagic).

## Push-уведомления (FCM)

Всё, что попадает в колокольчик приложения (`/uvedomleniya`), приходит и push'ем
на телефон — Android и iPhone, через Firebase Cloud Messaging (HTTP v1).
Нажатие открывает тот же раздел. Без ключей и файлов Firebase всё работает
как раньше, только без push.

Один раз (владелец):

1. Firebase Console → создать проект → добавить приложения Android и iOS с id `uz.onyx.sklad`.
2. Скачать `google-services.json` (Android) и `GoogleService-Info.plist` (iOS).
3. Apple Developer → Keys → создать ключ APNs (.p8) → загрузить его в Firebase → Project settings → Cloud Messaging → Apple app.
4. Apple Developer → Identifiers → `uz.onyx.sklad` → включить Push Notifications (без этого iOS-сборка не подпишется).
5. Codemagic → группа переменных `firebase`: `GOOGLE_SERVICES_JSON_BASE64` = `base64 -i google-services.json`, `GOOGLE_SERVICE_INFO_PLIST_BASE64` = `base64 -i GoogleService-Info.plist`.
6. Firebase → Project settings → Service accounts → Generate new private key → JSON целиком в переменную Vercel `FCM_SERVICE_ACCOUNT_JSON` (или `FIREBASE_PROJECT_ID` / `FIREBASE_CLIENT_EMAIL` / `FIREBASE_PRIVATE_KEY`).
7. Собрать новые APK и TestFlight в Codemagic, установить, войти, разрешить уведомления.

Что в коде: `src/lib/fcm.ts` (отправка), `src/lib/push.ts` (кому и какой текст),
`src/app/api/push/token/route.ts` (токен телефона; выход из аккаунта его
удаляет), `src/components/PushRegistrar.tsx` (разрешение и нажатие),
`android/app/src/main/java/uz/onyx/sklad/OnyxPushPlugin.java`,
`ios/App/App/AppDelegate.swift`, `ios/App/App/App.entitlements`.

## Значок

Значки Android (обычный + adaptive) и iOS, заставка — нарисованы из
векторного знака `public/icon.svg` в 1024×1024 (заставка 2732×2732, фон
`#16130F`), поэтому чёткие. Если нужен другой значок — прислать
**1024×1024 PNG** без прозрачности и пересобрать
(`npx @capacitor/assets generate`).

## Команды

| Команда | Что делает |
| --- | --- |
| `npm run cap:sync` | готовит `mobile/www`, App-Bound Domains, `npx cap sync` (обе платформы) |
| `npm run cap:sync -- ios --release` | то же для iOS; `--release` требует `CAP_SERVER_URL` |
| `npm run android:apk` | подписанная релизная APK (нужны `CAP_SERVER_URL` и `CM_KEY*`) |
| `npm run android:apk:debug` | отладочная APK |
