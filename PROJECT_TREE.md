# Дерево проекта Koda

- `koda/`
  - `.env.example`
  - `.gitignore`
  - `.npmrc`
  - `docker-compose.yml`
  - `package.json`
  - `pnpm-workspace.yaml`
  - `PROJECT_TREE.md`
  - `tsconfig.base.json`
  - `seaweedfs/`
    - `s3.json`
  - `scripts/`
    - `generate-vapid-keys.mjs`
  - `packages/shared/`
    - `package.json`
    - `tsconfig.json`
    - `src/`
      - `auth.ts`
      - `chats.ts`
      - `constants.ts`
      - `errors.ts`
      - `friends.ts`
      - `privacy.ts`
      - `profile.ts`
      - `sessions.ts`
      - `push.ts`
      - `ws.ts`
  - `apps/server/`
    - `package.json`
    - `tsconfig.json`
    - `tsconfig.build.json`
    - `vitest.config.ts`
    - `drizzle.config.ts`
    - `drizzle/`
      - `0000_initial.sql`
      - `0001_productive_madelyne_pryor.sql`
      - `meta/_journal.json`
      - `meta/0000_snapshot.json`
    - `test/`
      - `helpers/app.ts`
      - `helpers/db.ts`
      - `helpers/redis.ts`
      - `registration.test.ts`
      - `registration-codes.test.ts`
      - `registration-token.test.ts`
      - `login.test.ts`
      - `sessions.test.ts`
      - `csrf.test.ts`
      - `privacy-last-seen.test.ts`
      - `friends.test.ts`
      - `blocks.test.ts`
      - `webpush.test.ts`
      - `push-service.test.ts`
      - `shield.test.ts`
    - `src/`
      - `index.ts`
      - `app.ts`
      - `env.ts`
      - `db/client.ts`
      - `db/schema.ts`
      - `redis/client.ts`
      - `lib/errors.ts`
      - `lib/hash.ts`
      - `lib/ids.ts`
      - `lib/password.ts`
      - `lib/tokens.ts`
      - `lib/cookies.ts`
      - `lib/guards.ts`
      - `lib/rateLimit.ts`
      - `lib/shield.ts`
      - `lib/turnstile.ts`
      - `lib/time.ts`
      - `mail/mailer.ts`
      - `mail/templates.ts`
      - `media/storage.ts`
      - `media/images.ts`
      - `media/routes.ts`
      - `auth/routes.ts`
      - `auth/register.ts`
      - `auth/codes.ts`
      - `auth/login.ts`
      - `auth/session.ts`
      - `auth/reset.ts`
      - `profile/routes.ts`
      - `profile/service.ts`
      - `friends/routes.ts`
      - `friends/service.ts`
      - `chats/routes.ts`
      - `chats/service.ts`
      - `blocks/routes.ts`
      - `blocks/service.ts`
      - `privacy/routes.ts`
      - `privacy/service.ts`
      - `sessions/routes.ts`
      - `sessions/service.ts`
      - `account/routes.ts`
      - `account/service.ts`
      - `ws/routes.ts`
      - `ws/connection.ts`
      - `ws/auth.ts`
      - `ws/hub.ts`
      - `ws/presence.ts`
      - `ws/friends.ts`
      - `jobs/cleanup.ts`
  - `apps/client/`
    - `index.html`
    - `package.json`
    - `tsconfig.json`
    - `vite.config.ts`
    - `vitest.config.ts`
    - `src/`
      - `main.tsx`
      - `App.tsx`
      - `router.tsx`
      - `routes.ts`
      - `strings.ts`
      - `vite-env.d.ts`
      - `styles/tokens.css`
      - `styles/base.css`
      - `styles/glass.css`
      - `styles/screens.css`
      - `styles/app.css`
      - `styles/chat.css`
      - `styles/animations.css`
      - `api/http.ts`
      - `api/auth.ts`
      - `api/profile.ts`
      - `api/media.ts`
      - `api/friends.ts`
      - `api/chats.ts`
      - `api/push.ts`
      - `api/blocks.ts`
      - `api/privacy.ts`
      - `api/sessions.ts`
      - `api/account.ts`
      - `ws/connection.ts`
      - `ws/handlers.ts`
      - `ws/store.ts`
      - `store/session.ts`
      - `store/profile.ts`
      - `store/friends.ts`
      - `store/chat.ts`
      - `store/presence.ts`
      - `store/toasts.ts`
      - `store/appearance.ts`
      - `lib/queryClient.ts`
      - `lib/timezone.ts`
      - `lib/files.ts`
      - `components/AppShell.tsx`
      - `components/Avatar.tsx`
      - `components/BackgroundGlow.tsx`
      - `components/Banner.tsx`
      - `components/BottomNav.tsx`
      - `components/CodeInput.tsx`
      - `components/EmojiButton.tsx`
      - `components/EmojiPicker.tsx`
      - `components/Field.tsx`
      - `components/GlassButton.tsx`
      - `components/GlassDefs.tsx`
      - `components/GlassInput.tsx`
      - `components/GlassPanel.tsx`
      - `components/GlassTextarea.tsx`
      - `components/GlassToggle.tsx`
      - `components/ImageCropper.tsx`
      - `components/KodaLogo.tsx`
      - `components/KodaMark3D.tsx`
      - `components/ShaderBackdrop.tsx`
      - `components/Modal.tsx`
      - `components/PasswordField.tsx`
      - `components/PasswordStrength.tsx`
      - `components/Sidebar.tsx`
      - `components/Spinner.tsx`
      - `components/Steps.tsx`
      - `components/Toasts.tsx`
      - `components/Turnstile.tsx`
      - `screens/Chats.tsx`
      - `screens/Login.tsx`
      - `screens/ResetPassword.tsx`
      - `screens/Profile.tsx`
      - `screens/UserProfile.tsx`
      - `screens/Friends.tsx`
      - `screens/register/RegisterLayout.tsx`
      - `screens/register/EmailStep.tsx`
      - `screens/register/CodeStep.tsx`
      - `screens/register/PasswordStep.tsx`
      - `screens/register/PhotoStep.tsx`
      - `screens/register/NameStep.tsx`
      - `screens/settings/SettingsLayout.tsx`
      - `screens/settings/ProfileSection.tsx`
      - `screens/settings/PrivacySection.tsx`
      - `screens/settings/SecuritySection.tsx`
      - `screens/settings/SessionsSection.tsx`
      - `screens/settings/AppearanceSection.tsx`
      - `screens/settings/AboutSection.tsx`
      - `test/setup.ts`
      - `test/strings.test.ts`
      - `test/api.http.test.ts`
      - `test/ws.connection.test.ts`
      - `test/passwordStrength.test.ts`
      - `test/friends.store.test.ts`
      - `test/presence.store.test.ts`
      - `test/privacy.form.test.ts`
      - `test/register.code.test.tsx`

## Инфраструктура

- PostgreSQL 17 (`postgres:17-alpine`) — основная база данных.
- Redis 8 (`redis:8-alpine`) — сессии, лимиты, присутствие, Pub/Sub WebSocket.
- SeaweedFS 4.48 (`chrislusf/seaweedfs:4.48`) — S3-совместимое хранилище медиа; конфигурация ключей в `seaweedfs/s3.json`, S3 API на порту 8333, веб-интерфейс на порту 8888.
- `seaweedfs-init` (`amazon/aws-cli:2.37.11`) — однократно создаёт бакет `koda` командой `aws --endpoint-url http://seaweedfs:8333 s3 mb s3://koda` с теми же ключами, что и SeaweedFS.
- Mailpit v1.31.4 — локальный SMTP и веб-почта для писем регистрации и сброса пароля.
- MinIO заменён на SeaweedFS: сервис, порты, переменные окружения и ключи доступа перенесены на SeaweedFS; клиентский код и API медиа не менялись.

## Маршруты клиента

- `/login` — вход
- `/register`, `/register/code`, `/register/password`, `/register/photo`, `/register/name` — регистрация по шагам
- `/chats` — мессенджер: пространства, каналы, личные чаты, поиск; открытый чат задаётся `?c=<conversationId>`
- `/reset` — сброс пароля
- `/profile` — свой профиль
- `/users/:publicId` — профиль пользователя
- `/friends` — друзья, входящие и исходящие заявки
- `/settings` — настройки с разделами профиля, приватности, безопасности, сеансов, оформления и сведений о приложении

Пути описаны в `apps/client/src/routes.ts`; `router.tsx` и экраны регистрации импортируют их оттуда.

## Подготовка

- `cp -n .env.example .env`
- `pnpm install`
- `pnpm run infra:up`
- `pnpm run db:migrate`
- `pnpm run db:generate`

## Окружение

- `COOKIE_SECURE=false` допустим только для локальной разработки; в production должно быть `COOKIE_SECURE=true`, иначе сервер не стартует.
- `TRUST_PROXY=false` по умолчанию; включать только за доверенным обратным прокси.
- `PORT=4000` — единственный порт сервера.
- `ALLOWED_ORIGINS` принимает адреса клиента через запятую; по умолчанию `http://localhost:5173`. При работе через туннель его внешний адрес добавляется в список, например `http://localhost:5173,https://<tunnel-host>`.
- `S3_ENDPOINT` — адрес SeaweedFS S3 для запросов сервера (`http://localhost:8333`).
- `S3_PUBLIC_ENDPOINT` — адрес, попадающий в presigned-ссылки и доступный из браузера; пустое значение означает `S3_ENDPOINT`. Для туннеля задаётся отдельно от `S3_ENDPOINT`.
- Presigned GET подписывается публичным адресом; запросы put и delete сервер выполняет через внутренний `S3_ENDPOINT`.

## Чаты

- Пространство (`spaces`) содержит участников (`space_members`) и текстовые каналы (`conversations` с `kind=channel`); личный чат — `conversations` с `kind=dm` и уникальным `dm_key` по паре пользователей.
- Доступ к каналу и личному чату проверяется по `conversation_members`: в канал записываются все участники пространства при создании, вступлении и создании канала.
- `messages` хранит сообщения с `author_id`, `created_at` и мягким удалением (`deleted_at`); непрочитанные считаются по `conversation_members.last_read_at`.
- API: `GET /chats`, `POST /chats/spaces`, `POST /chats/spaces/join`, `POST /chats/spaces/:spaceId/channels`, `POST /chats/dms`, `GET|POST /chats/conversations/:conversationId/messages`, `POST /chats/conversations/:conversationId/read`, `GET /chats/search?q=`.
- WebSocket-событие `chat:message` с полем `message` публикуется всем участникам беседы через `ws:user:{user_id}`; клиент добавляет сообщение в кэш и обновляет счётчики непрочитанного.
- Интерфейс: рельса пространств, список каналов и личных чатов, поток сообщений с группировкой, композер, поиск по сообщениям, модальные окна создания пространства/канала, вступления и нового чата. Фон — анимированный шейдер-градиент (`@shadergradient/react`), логотип в пустом чате — 3D (`@react-three/fiber`).

## Схема Redis

- `reg:{token}` — состояние регистрации `{ email, step }`, TTL 1800 с
- `reg-lock:{token}` — блокировка шага пароля на время запроса, SET NX, TTL 30 с
- `code:{email_hash}` — код `{ hash, salt, purpose, attempts }`, TTL 600 с
- `cooldown:code:{email_hash}` — пауза повторной отправки, TTL 60 с
- `rl:code:email:{email_hash}` — лимит кодов на email, окно 1 ч
- `rl:code:ip:{ip}` — лимит кодов на IP, окно 1 ч
- `fail:login:{email_hash}` — неудачные входы по email, после 3 неудач нужна капча, TTL 3600 с
- `fail:login:ip:{ip}` — неудачные входы с IP, после 3 неудач нужна капча, TTL 3600 с
- `rl:login:{ip}` — лимит попыток входа с IP, 30 в час
- `refresh:rotated:{refresh_hash}` — след ротированного refresh-токена `{ familyId, rotatedAt }`, TTL 7 дней или остаток срока сессии, если он меньше; повтор в течение 10 с отклоняется без отзыва и без очистки cookie, позже отзывает всю family_id и очищает cookie
- `rl:user_lookup:{user_id}` — лимит просмотра профилей других пользователей, 60 в минуту
- `rl:friend_req:{user_id}` — лимит заявок в друзья, 50 в сутки
- `email_change:{user_id}` — хеш новой почты, ожидающей подтверждения кодом `change_email`, TTL 600 с
- `rl:account_password:{user_id}` — лимит проверок текущего пароля при смене пароля и удалении аккаунта, 10 в час
- `revoked:sid:{session_id}` — отметка отозванного сеанса, значение `1`, TTL = ACCESS_TOKEN_TTL_SECONDS; authGuard и WebSocket отклоняют access-токены с этим sid
- `presence:{user_id}` — hash `{ connections, lastSeenAt }`, connections через HINCRBY, TTL 90 с, продлевается по pong; online, пока connections > 0
- `presence:pg_write:{user_id}` — ограничение записи last_seen_at в PostgreSQL при авторизации WebSocket, SET NX, TTL 30 с
- `ws:user:{user_id}` — канал Pub/Sub для событий WebSocket конкретного пользователя
- `ws:presence` — канал Pub/Sub смены статуса присутствия `{ userId }`, каждый экземпляр рассылает presence:update своим подписчикам

## Уведомления

- Web Push работает без внешних сервисов: сервер сам подписывает VAPID JWT и шифрует полезную нагрузку (`aes128gcm`).
- Ключи задаются в `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` и `VAPID_SUBJECT`. Без пары ключей уведомления выключены, остальное работает.
- Подписки браузера хранятся в `push_subscriptions`; `POST /api/v1/push/subscribe` сохраняет их, `POST /api/v1/push/unsubscribe` удаляет, `GET /api/v1/push/config` отдаёт публичный ключ.
- После нового сообщения сервер отправляет push только тем участникам, у кого нет активного WebSocket-присутствия. Ответы 404 и 410 удаляют устаревшую подписку.
- Service worker показывает уведомление и открывает `/chats?c=<conversationId>` по клику. Разрешение включается в настройках, раздел «Приложение».

## Запуск

- `pnpm run dev`
- `pnpm run dev:server`
- `pnpm run dev:client`

## Проверка

- `pnpm run typecheck`
- `pnpm run build`
- `pnpm run test`
- `pnpm run infra:down`
