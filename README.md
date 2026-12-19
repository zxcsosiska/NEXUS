# NEXUS

**One Platform. Every Game.**

Игровая веб-платформа: каталог Steam, страницы игр, избранное, Steam-библиотека и статистика, видео, магазин и REST API.

## Что реализовано в этой версии

- Поиск игр через Steam Store API.
- Популярные игры Steam на главной странице.
- Страница игры: описание, жанры, разработчик, издатель, дата выхода, цена, трейлер и скриншоты (если доступны в Steam).
- Фильтр по жанру и сортировка результатов.
- Избранное пользователя с сохранением в Supabase.
- Вход через Steam OpenID 2.0.
- Подключение Steam ID к профилю NEXUS.
- Получение библиотеки и недавних игр через Steam Web API.
- Статистика: количество игр и суммарное время игры.
- Сохранённая тёмная визуальная система и адаптивная верстка.

Часть данных зависит от доступности Steam API и публичности Steam-профиля. Не у каждой игры есть трейлер или скриншоты.

## Структура

```text
NEXUS/
├── backend/
│   ├── src/index.js
│   ├── wrangler.toml
│   ├── package.json
│   └── .dev.vars.example
├── database/
│   ├── schema.sql
│   └── migrations/002_game_platform.sql
├── docs/architecture.md
└── frontend/
    ├── index.html
    ├── css/style.css
    └── js/
        ├── config.js
        ├── api.js
        └── app.js
```

## 1. Supabase

В Supabase откройте SQL Editor и выполните:

`database/migrations/002_game_platform.sql`

Миграция создаёт `user_game_favorites`, индексы и RLS-политики. Она не удаляет существующие данные.

В проекте должны быть настроены таблицы из `database/schema.sql`, включая `profiles`. В `profiles` должны существовать поля `steam_id`, `steam_persona_name`, `steam_avatar_url`.

## 2. Локальные секреты Worker

Скопируйте `backend/.dev.vars.example` в `backend/.dev.vars` и укажите настоящие значения:

- `SUPABASE_URL` — Project URL из Supabase.
- `SUPABASE_ANON_KEY` — Publishable key.
- `SUPABASE_SERVICE_ROLE_KEY` — Secret key Supabase. Только сервер.
- `STEAM_API_KEY` — Steam Web API key.

Не отправляйте эти значения в чат и не добавляйте `.dev.vars` в Git.

Steam Web API key можно получить на странице:
https://steamcommunity.com/dev/apikey

Для получения списка игр Steam-профиль и список игр должны быть публичными.

## 3. Адрес frontend

В `backend/wrangler.toml` переменная `FRONTEND_URL` сейчас настроена на:

`http://127.0.0.1:5500`

Это адрес Live Server по умолчанию. Если frontend запускается на другом порту, измените значение. Для опубликованного сайта укажите его HTTPS-адрес.

## 4. Запуск

В терминале:

```bash
cd backend
npm install
npm run dev
```

Worker обычно будет доступен по адресу `http://127.0.0.1:8787`.

Откройте `frontend/index.html` через VS Code Live Server.

В `frontend/js/config.js` должен быть адрес локального API:

```js
window.NEXUS_CONFIG = {
    API_BASE_URL: "http://127.0.0.1:8787/api"
};
```

## 5. Steam OpenID

Кнопка «Войти через Steam» перенаправляет пользователя на Steam. Steam возвращает подтверждённый Steam ID в Worker. Worker проверяет OpenID-ответ и создаёт/находит соответствующего пользователя Supabase Auth.

Для завершения входа Worker использует Supabase Admin API. Поэтому `SUPABASE_SERVICE_ROLE_KEY` должен быть задан только в серверных secrets.

## 6. Публикация Worker

Перед публикацией настройте секреты:

```bash
npx wrangler secret put SUPABASE_URL
npx wrangler secret put SUPABASE_ANON_KEY
npx wrangler secret put SUPABASE_SERVICE_ROLE_KEY
npx wrangler secret put STEAM_API_KEY
```

Для опубликованного frontend задайте `FRONTEND_URL` в настройках Worker как HTTPS URL сайта. Обновите `frontend/js/config.js`, чтобы он указывал на опубликованный Worker.

## Важные ограничения

- Steam-библиотека и статистика требуют `STEAM_API_KEY` и публичного доступа к данным игр пользователя.
- Время игры берётся из Steam и может быть неполным для некоторых игр.
- Steam Store API не гарантирует наличие трейлера и скриншотов у каждой игры.
- Вход через Steam подтверждает Steam-аккаунт, но не предоставляет пароль Steam приложению.
- Заказы магазина остаются демонстрационными; платёжная система не подключена.
- Загрузка видеофайлов в R2 не входит в эту игровую версию.
- Перед публичным релизом нужно ограничить CORS конкретным доменом frontend и добавить rate limiting для Steam/OpenID маршрутов.

## Проверка API

- `GET /api/health`
- `GET /api/games?q=terraria`
- `GET /api/games/popular`
- `GET /api/games/105600`
- `GET /api/me` — авторизация обязательна
- `GET /api/wishlist` — авторизация обязательна
- `GET /api/steam/library` — авторизация и Steam API key обязательны
- `GET /api/steam/recent` — авторизация и Steam API key обязательны
