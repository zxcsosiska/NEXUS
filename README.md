# 🎮 NEXUS
### One Platform. Every Game.

**NEXUS** — игровая веб-платформа, объединяющая игры, игроков, цифровой контент и игровые сервисы в единой экосистеме.

Наша цель — создать пространство, в котором всё, что связано с игровым миром, находится в одном месте.

---

## ✨ Возможности

### 🎯 Игровой каталог
- Поиск игр через Steam Store API.
- Популярные игры Steam на главной странице.
- Подробные страницы игр.
- Описание, жанры, разработчики и издатели.
- Дата выхода и актуальная цена, если доступны.
- Трейлеры и скриншоты из Steam.
- Фильтрация по жанрам и сортировка результатов.

### 👤 Пользовательская система
- Вход через Steam OpenID 2.0.
- Привязка Steam ID к профилю NEXUS.
- Сохранение избранных игр.
- Интеграция с Supabase.
- Получение информации о Steam-профиле.

### 📊 Steam-статистика
- Просмотр игровой библиотеки.
- Список недавно запущенных игр.
- Количество игр в библиотеке.
- Суммарное время, проведённое в играх.

### 🌐 Единая игровая экосистема
NEXUS развивается как единая платформа, объединяющая несколько направлений:

- **Games** — каталог и информация об играх.
- **Community** — пользовательские профили и взаимодействие игроков.
- **Videos** — игровой видеоконтент.
- **Marketplace** — магазин цифровых товаров и аксессуаров.
- **API** — серверная инфраструктура для работы платформы.

Некоторые направления находятся в разработке или пока представлены демонстрационными функциями.

---

## 🛠 Технологии

| Направление | Технологии |
|---|---|
| Frontend | HTML5, CSS3, JavaScript |
| Backend | Cloudflare Workers |
| Database | Supabase, PostgreSQL |
| Game Data | Steam Store API |
| Authentication | Steam OpenID 2.0 |
| Game Statistics | Steam Web API |
| Deployment | Cloudflare Workers |

---

## 📁 Структура проекта

```text
NEXUS/
├── backend/
│   ├── src/
│   │   └── index.js
│   ├── wrangler.toml
│   ├── package.json
│   └── package-lock.json
│
├── database/
│   ├── schema.sql
│   └── migrations/
│       └── 002_game_platform.sql
│
├── docs/
│   └── architecture.md
│
├── frontend/
│   ├── index.html
│   ├── css/
│   │   └── style.css
│   └── js/
│       ├── config.js
│       ├── api.js
│       └── app.js
│
├── .gitignore
└── README.md
```

---

## ⚙️ Установка и настройка

### 1. Требования

Перед началом убедитесь, что установлены:

- [Node.js](https://nodejs.org/)
- [Git](https://git-scm.com/)
- Аккаунт [Supabase](https://supabase.com/)
- Аккаунт [Cloudflare](https://www.cloudflare.com/)

### 2. Настройка Supabase

1. Создайте проект в Supabase.
2. Откройте **SQL Editor**.
3. Выполните SQL из `database/schema.sql`.
4. Выполните миграцию `database/migrations/002_game_platform.sql`, если она ещё не применена.

В таблице `profiles` должны присутствовать поля:

- `steam_id`
- `steam_persona_name`
- `steam_avatar_url`

Миграция создаёт таблицу избранного `user_game_favorites`, необходимые индексы и RLS-политики. Она не предназначена для удаления существующих данных.

### 3. Настройка секретов

Создайте файл `backend/.dev.vars` на основе `backend/.dev.vars.example`.

Заполните его следующими переменными:

```env
SUPABASE_URL=your_supabase_project_url
SUPABASE_ANON_KEY=your_supabase_anon_key
SUPABASE_SERVICE_ROLE_KEY=your_supabase_service_role_key
STEAM_API_KEY=your_steam_api_key
```

Steam API Key можно получить здесь:

https://steamcommunity.com/dev/apikey

**Важно:** `.dev.vars` содержит секретные данные. Не публикуйте его и никогда не добавляйте в GitHub.

`SUPABASE_SERVICE_ROLE_KEY` должен использоваться исключительно на серверной стороне.

### 4. Настройка Frontend

Откройте:

`frontend/js/config.js`

Убедитесь, что адрес API настроен правильно:

```javascript
window.NEXUS_CONFIG = {
    API_BASE_URL: "http://127.0.0.1:8787/api"
};
```

В `backend/wrangler.toml` проверьте значение `FRONTEND_URL`.

Для локального запуска оно должно соответствовать адресу, по которому открывается frontend. Например:

```text
http://127.0.0.1:5500
```

Если используете другой порт, измените адрес соответственно.

---

## 🚀 Запуск проекта

### Backend

Откройте терминал в папке проекта и выполните:

```bash
cd backend
npm install
npm run dev
```

Локальный API будет доступен по адресу:

```text
http://127.0.0.1:8787
```

### Frontend

Откройте папку `frontend` в Visual Studio Code и запустите `index.html` через расширение **Live Server**.

По умолчанию сайт будет доступен по адресу:

```text
http://127.0.0.1:5500
```

---

## 🔐 Авторизация через Steam

NEXUS использует Steam OpenID 2.0 для подтверждения личности пользователя.

Процесс авторизации:

1. Пользователь нажимает кнопку входа через Steam.
2. Происходит перенаправление на страницу авторизации Steam.
3. Steam возвращает подтверждённые данные пользователя.
4. Backend проверяет OpenID-ответ.
5. NEXUS получает Steam ID и связывает его с профилем пользователя.

Пароль от Steam не передаётся NEXUS.

Для работы авторизации сервер должен иметь доступ к Supabase Admin API через `SUPABASE_SERVICE_ROLE_KEY`.

---

## 🌍 Публикация

Для публикации Backend используется Cloudflare Workers.

Перед развёртыванием настройте серверные секреты:

```bash
npx wrangler secret put SUPABASE_URL
npx wrangler secret put SUPABASE_ANON_KEY
npx wrangler secret put SUPABASE_SERVICE_ROLE_KEY
npx wrangler secret put STEAM_API_KEY
```

После этого:

1. Настройте `FRONTEND_URL` для опубликованного сайта.
2. Обновите `API_BASE_URL` во Frontend.
3. Разместите Frontend на выбранном хостинге.
4. Проверьте работу API и Steam OpenID.

Перед публичным релизом необходимо ограничить CORS доверенным доменом, а также добавить rate limiting для Steam/OpenID-маршрутов.

---

## 🔌 API

Основные доступные маршруты:

| Метод | Endpoint | Описание |
|---|---|---|
| GET | `/api/health` | Проверка состояния API |
| GET | `/api/games?q=terraria` | Поиск игр |
| GET | `/api/games/popular` | Популярные игры |
| GET | `/api/games/105600` | Информация об игре |
| GET | `/api/me` | Данные авторизованного пользователя |
| GET | `/api/wishlist` | Список избранного |
| GET | `/api/steam/library` | Библиотека Steam |
| GET | `/api/steam/recent` | Недавно запущенные игры |

Для маршрутов `/api/me`, `/api/wishlist`, `/api/steam/library` и `/api/steam/recent` требуется авторизация.

---

## ⚠️ Ограничения текущей версии

- Steam-библиотека требует Steam API Key и публичного доступа к игровым данным профиля.
- Статистика зависит от доступности Steam Web API.
- Не все игры имеют трейлеры и скриншоты.
- Время игры может отображаться не полностью.
- Заказы магазина пока демонстрационные — платёжная система не подключена.
- Загрузка видеофайлов в Cloudflare R2 пока не реализована.

---

## 🗺 Roadmap

- [x] Базовая структура проекта.
- [x] Игровой каталог Steam.
- [x] Страницы игр.
- [x] Авторизация через Steam.
- [x] Привязка Steam-профиля.
- [x] Избранное.
- [x] Получение игровой библиотеки.
- [x] Базовая игровая статистика.
- [ ] Расширение пользовательских профилей.
- [ ] Развитие сообщества.
- [ ] Полноценный видеохостинг.
- [ ] Полноценный Marketplace.
- [ ] Платёжная система.
- [ ] Публичный релиз NEXUS.

---

<p align="center">

### NEXUS
**One Platform. Every Game.**

*One ecosystem. Endless possibilities.*

</p>