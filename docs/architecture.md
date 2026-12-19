# Архитектура NEXUS

## Компоненты

1. Frontend — HTML, CSS и JavaScript, размещение через Cloudflare Pages или локальный Live Server.
2. Backend — Cloudflare Worker с REST API.
3. Supabase PostgreSQL — профили, избранное, видео, товары и заказы.
4. Supabase Auth — учётные записи и access tokens.
5. Steam Store API — каталог, карточки игр, жанры, цены и скриншоты.
6. Steam OpenID 2.0 — подтверждение Steam-аккаунта.
7. Steam Web API — библиотека и недавние игры.
8. Cloudflare R2 — планируемое хранилище видео и медиафайлов.

## Игровой поток

Поиск отправляется в Worker, который обращается к Steam Store API. Подробная страница получает appdetails по Steam App ID. Frontend отображает только экранированные текстовые поля; HTML-описание Steam не вставляется в DOM.

Фильтр жанра получает кандидатов Steam и проверяет жанры по appdetails. Поэтому фильтрация по жанру может выполняться медленнее обычного поиска.

## Авторизация

Пользователь начинает вход через `/api/auth/steam`. Worker создаёт Steam OpenID запрос, проверяет ответ Steam на callback и извлекает Steam ID. Для пользователя создаётся/находится Supabase Auth учётная запись с техническим email. Supabase выдаёт одноразовый token hash, который frontend обменивает через Worker на сессию.

Access token хранится в localStorage браузера. Worker проверяет его через Supabase Auth перед доступом к приватным маршрутам.

## Избранное

`user_game_favorites` связывает `auth.users` через `profiles` с Steam App ID. Уникальный индекс не позволяет сохранить одну игру дважды. Worker использует service role после проверки access token; RLS дополнительно ограничивает прямой доступ пользователя собственными строками.

## Steam-библиотека

Worker получает Steam ID из профиля NEXUS и вызывает `IPlayerService/GetOwnedGames` и `GetRecentlyPlayedGames`. Steam API key хранится в серверном secret `STEAM_API_KEY`. Ключ не передаётся frontend.

Steam может не вернуть библиотеку, если список игр пользователя закрыт настройками приватности.

## Переменные окружения

Локально — `backend/.dev.vars`:
- `SUPABASE_URL`
- `SUPABASE_ANON_KEY`
- `SUPABASE_SERVICE_ROLE_KEY`
- `STEAM_API_KEY`

Worker variable:
- `FRONTEND_URL`

Ни один секрет не должен находиться в `frontend/`, Git или публичном архиве.
