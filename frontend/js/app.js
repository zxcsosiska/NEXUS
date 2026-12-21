(function () {
    const $ = selector => document.querySelector(selector);
    const $$ = selector => [...document.querySelectorAll(selector)];

    let currentGames = [];
    let favorites = [];
    let videos = [];
    let products = [];
    let cart = readStorage("nexus_cart", []);
    let searchTimer = null;
    let requestId = 0;
    let activeCatalogTab = "search";
    let currentProfile = null;
    const knownGames = new Map();
    const imageFallbacks = new Map();
    const coverQueue = [];
    let activeCoverRequests = 0;
    let freshCoverObserver = null;

    function readStorage(key, fallback) {
        try {
            return JSON.parse(localStorage.getItem(key)) ?? fallback;
        } catch {
            return fallback;
        }
    }

    function escapeHTML(value) {
        return String(value ?? "").replace(/[&<>"']/g, char => ({
            "&": "&amp;",
            "<": "&lt;",
            ">": "&gt;",
            '"': "&quot;",
            "'": "&#039;"
        })[char]);
    }

    function formatPrice(price, currency = "EUR") {
        if (price === null || price === undefined || price === "") return "Цена не указана";
        if (typeof price === "string" && /[€$₽]/.test(price)) return price;
        try {
            return new Intl.NumberFormat("ru-RU", {
                style: "currency",
                currency: currency || "EUR"
            }).format(Number(price) / (Number(price) > 10000 ? 100 : 1));
        } catch {
            return String(price);
        }
    }

    function formatPlaytime(minutes) {
        const hours = Math.floor((Number(minutes) || 0) / 60);
        return `${hours.toLocaleString("ru-RU")} ч`;
    }

    function toast(message) {
        const element = $("#toast");
        if (!element) return;
        element.textContent = message;
        element.classList.add("visible");
        clearTimeout(toast.timer);
        toast.timer = setTimeout(() => element.classList.remove("visible"), 3200);
    }

    function navigate(page) {
        const target = $(`#page-${page}`);
        if (!target) return;

        $$(".page").forEach(element => element.classList.toggle("active", element === target));
        $$(".nav-link").forEach(link => {
            const active = link.dataset.page === page || link.getAttribute("href") === `#${page}`;
            link.classList.toggle("active", active);
        });

        $(".main-nav")?.classList.remove("open");
        $(".menu-toggle")?.setAttribute("aria-expanded", "false");
        window.scrollTo({ top: 0, behavior: "smooth" });
    }

    function setupNavigation() {
        $$("[data-go]").forEach(element => {
            element.addEventListener("click", event => {
                event.preventDefault();
                navigate(element.dataset.go);
            });
        });

        $$(".nav-link").forEach(link => {
            link.addEventListener("click", event => {
                const page = link.dataset.page || link.getAttribute("href")?.slice(1);
                if (!page) return;
                event.preventDefault();
                navigate(page);
                if (page === "library") loadLibrary();
            });
        });

        $(".menu-toggle")?.addEventListener("click", () => {
            const nav = $(".main-nav");
            const open = nav?.classList.toggle("open");
            $(".menu-toggle")?.setAttribute("aria-expanded", String(Boolean(open)));
        });

        navigate("home");
    }

    function gameCard(game, compact = false) {
        const appId = Number(game.app_id);
        knownGames.set(appId, game);
        const saved = favorites.some(item => Number(item.steam_app_id) === appId);
        return `
            <article class="media-card game-card" data-open-game="${appId}">
                <button class="game-art game-open" type="button" data-open-game="${appId}" aria-label="Подробнее об игре ${escapeHTML(game.title)}">
                    <img src="${escapeHTML(game.cover_url || "")}" alt="${escapeHTML(game.title)}" loading="lazy" data-fresh-cover="${game.refresh_cover ? "true" : "false"}">
                </button>
                <div class="media-card-info">
                    <div class="game-card-copy">
                        <h3>${escapeHTML(game.title)}</h3>
                        <p>Steam · App ID: ${appId}</p>
                    </div>
                    <div class="game-card-actions">
                        <button class="round-arrow favorite-button ${saved ? "is-favorite" : ""}" type="button" data-favorite="${appId}" aria-label="${saved ? "Убрать из избранного" : "В избранное"}">${saved ? "♥" : "♡"}</button>
                        <button class="round-arrow detail-button" type="button" data-open-game="${appId}" aria-label="Открыть страницу игры">↗</button>
                    </div>
                </div>
            </article>
        `;
    }

    function renderGames(list, container, compact = false) {
        if (!container) return;
        if (!list.length) {
            container.innerHTML = `<p class="empty-state">${activeCatalogTab === "favorites" ? "В избранном пока нет игр." : "Ничего не найдено. Попробуй изменить запрос или жанр."}</p>`;
            return;
        }
        container.innerHTML = list.map(game => gameCard(game, compact)).join("");
        observeFreshCovers(container);
    }

    function observeFreshCovers(container) {
        const images = container.querySelectorAll('img[data-fresh-cover="true"]');
        if (!images.length) return;

        if (!freshCoverObserver) {
            if ("IntersectionObserver" in window) {
                freshCoverObserver = new IntersectionObserver(entries => {
                    entries.forEach(entry => {
                        if (!entry.isIntersecting) return;
                        freshCoverObserver.unobserve(entry.target);
                        refreshGameCover(entry.target);
                    });
                }, { rootMargin: "500px 0px" });
            }
        }

        images.forEach(image => {
            if (image.dataset.coverObserved === "true") return;
            image.dataset.coverObserved = "true";
            if (freshCoverObserver) freshCoverObserver.observe(image);
            else refreshGameCover(image);
        });
    }

    function refreshGameCover(image) {
        const card = image.closest(".game-card[data-open-game]");
        const appId = Number(card?.dataset.openGame);
        if (!Number.isSafeInteger(appId) || appId <= 0) return;

        let request = imageFallbacks.get(appId);
        if (!request) {
            request = new Promise((resolve, reject) => {
                coverQueue.push({ appId, resolve, reject });
                processCoverQueue();
            });
            imageFallbacks.set(appId, request);
        }

        request.then(coverUrl => {
            if (!coverUrl) return;
            const knownGame = knownGames.get(appId);
            if (knownGame) knownGame.cover_url = coverUrl;

            $$(`.game-card[data-open-game="${appId}"] img`).forEach(cardImage => {
                cardImage.src = coverUrl;
                cardImage.dataset.freshCover = "false";
            });
        }).catch(() => {
            image.dataset.freshCover = "false";
        });
    }

    async function processCoverQueue() {
        while (activeCoverRequests < 4 && coverQueue.length) {
            const task = coverQueue.shift();
            activeCoverRequests += 1;

            NexusAPI.getGameDetails(task.appId)
                .then(result => task.resolve(result.game?.cover_url || ""))
                .catch(task.reject)
                .finally(() => {
                    activeCoverRequests -= 1;
                    processCoverQueue();
                });
        }
    }

    function sortGames(list) {
        const sort = $("#gameSort")?.value || "relevance";
        const copy = [...list];
        if (sort === "title") copy.sort((a, b) => a.title.localeCompare(b.title, "ru"));
        if (sort === "price-low") copy.sort((a, b) => (a.price ?? Infinity) - (b.price ?? Infinity));
        if (sort === "price-high") copy.sort((a, b) => (b.price ?? -Infinity) - (a.price ?? -Infinity));
        return copy;
    }

    async function searchGames() {
        const query = $("#gameSearch")?.value.trim() || "";
        const genre = $("#genreFilter")?.value || "";
        const id = ++requestId;
        if (!query && !genre) {
            currentGames = [];
            renderGames([], $("#gamesGrid"));
            $("#gameCount").textContent = "0";
            return;
        }

        $("#gamesGrid").innerHTML = `<p class="empty-state">Ищем игры в Steam...</p>`;
        try {
            const result = await NexusAPI.getGames(query, genre);
            if (id !== requestId) return;
            currentGames = Array.isArray(result.games) ? result.games : [];
            const sorted = sortGames(currentGames);
            renderGames(sorted, $("#gamesGrid"));
            $("#gameCount").textContent = String(sorted.length);
            renderGames(currentGames.slice(0, 3), $("#homeGames"), true);
        } catch (error) {
            if (id !== requestId) return;
            $("#gamesGrid").innerHTML = `<p class="empty-state">${escapeHTML(error.message)}</p>`;
            $("#gameCount").textContent = "0";
        }
    }

    function setupGameSearch() {
        const search = $("#gameSearch");
        const genre = $("#genreFilter");
        const sort = $("#gameSort");

        const run = () => {
            clearTimeout(searchTimer);
            searchTimer = setTimeout(searchGames, 350);
        };

        search?.addEventListener("input", run);
        genre?.addEventListener("change", run);
        sort?.addEventListener("change", () => {
            renderGames(sortGames(currentGames), $("#gamesGrid"));
        });

        $("#gamesGrid")?.addEventListener("click", handleGameAction);
        $("#homeGames")?.addEventListener("click", handleGameAction);
        $("#favoritesGrid")?.addEventListener("click", handleGameAction);
        $("#libraryGamesGrid")?.addEventListener("click", handleGameAction);
        $("#recentGamesGrid")?.addEventListener("click", handleGameAction);

        $("#backToGames")?.addEventListener("click", () => navigate("games"));

        $$("[data-catalog-tab]").forEach(button => {
            button.addEventListener("click", () => {
                activeCatalogTab = button.dataset.catalogTab;
                $$("[data-catalog-tab]").forEach(tab => tab.classList.toggle("active", tab === button));
                $("#gamesGrid").hidden = activeCatalogTab !== "search";
                $("#favoritesGrid").hidden = activeCatalogTab !== "favorites";
                if (activeCatalogTab === "favorites") loadFavorites();
            });
        });
    }

    async function handleGameAction(event) {
        const favoriteButton = event.target.closest("[data-favorite]");
        if (favoriteButton) {
            event.stopPropagation();
            await toggleFavorite(Number(favoriteButton.dataset.favorite));
            return;
        }

        const openButton = event.target.closest("[data-open-game]");
        if (openButton) {
            event.preventDefault();
            openGame(Number(openButton.dataset.openGame));
        }
    }

    async function openGame(appId) {
        if (!Number.isSafeInteger(appId) || appId <= 0) return;
        navigate("game-detail");
        const content = $("#gameDetailContent");
        content.innerHTML = `<p class="empty-state">Загружаем страницу игры из Steam...</p>`;

        try {
            const result = await NexusAPI.getGameDetails(appId);
            const game = result.game;
            if (!game) throw new Error("Игра не найдена");
            const saved = favorites.some(item => Number(item.steam_app_id) === appId);
            const screenshots = (game.screenshots || []).slice(0, 8);
            const trailer = game.trailer
                ? `<video class="game-trailer" controls preload="metadata" src="${escapeHTML(game.trailer)}"></video>`
                : "";

            content.innerHTML = `
                <div class="game-detail-hero">
                    <img class="game-detail-cover" src="${escapeHTML(game.cover_url)}" alt="${escapeHTML(game.title)}">
                    <div class="game-detail-info">
                        <div class="eyebrow">STEAM / APP ID ${appId}</div>
                        <h1>${escapeHTML(game.title)}</h1>
                        <p class="game-detail-description">${escapeHTML(game.description)}</p>
                        <div class="genre-tags">${(game.genres || []).map(genre => `<span>${escapeHTML(genre)}</span>`).join("")}</div>
                        <div class="game-detail-meta">
                            <div><small>Разработчик</small><strong>${escapeHTML((game.developers || []).join(", ") || "Не указано")}</strong></div>
                            <div><small>Издатель</small><strong>${escapeHTML((game.publishers || []).join(", ") || "Не указано")}</strong></div>
                            <div><small>Дата выхода</small><strong>${escapeHTML(game.release_date || "Не указана")}</strong></div>
                        </div>
                        <div class="game-detail-actions">
                            <a class="button button-primary" href="${escapeHTML(game.steam_url)}" target="_blank" rel="noopener noreferrer">Открыть в Steam ↗</a>
                            <button class="button button-outline" type="button" data-favorite="${appId}">${saved ? "♥ В избранном" : "♡ В избранное"}</button>
                        </div>
                        <div class="game-detail-price">${escapeHTML(game.price || "Цена не указана")}</div>
                    </div>
                </div>
                ${trailer}
                <section class="detail-section">
                    <div class="section-heading"><div><div class="eyebrow">SCREENSHOTS</div><h2>Скриншоты <span>игры</span></h2></div></div>
                    <div class="screenshots-grid">${screenshots.map((src, index) => `<a href="${escapeHTML(src)}" target="_blank" rel="noopener noreferrer"><img src="${escapeHTML(src)}" alt="Скриншот ${index + 1}" loading="lazy"></a>`).join("") || `<p class="empty-state">Скриншоты не предоставлены Steam.</p>`}</div>
                </section>
            `;

            content.querySelector("[data-favorite]")?.addEventListener("click", async buttonEvent => {
                await toggleFavorite(appId);
                const button = buttonEvent.currentTarget;
                const isSaved = favorites.some(item => Number(item.steam_app_id) === appId);
                button.textContent = isSaved ? "♥ В избранном" : "♡ В избранное";
            });
        } catch (error) {
            content.innerHTML = `<p class="empty-state">${escapeHTML(error.message || "Не удалось загрузить игру")}</p>`;
        }
    }

    async function loadFavorites() {
        if (!localStorage.getItem("nexus_access_token")) {
            $("#favoritesGrid").innerHTML = `<div class="empty-state">Чтобы сохранять игры между устройствами, <button class="inline-link" id="favoritesLogin">войдите через Steam</button>.</div>`;
            $("#favoritesLogin")?.addEventListener("click", startSteamLogin);
            $("#favoriteCount").textContent = "0";
            return;
        }

        try {
            const result = await NexusAPI.getWishlist();
            favorites = result.favorites || [];
            $("#favoriteCount").textContent = String(favorites.length);
            renderGames(favorites.map(item => ({
                app_id: item.steam_app_id,
                title: item.title,
                cover_url: item.cover_url
            })), $("#favoritesGrid"));
            updateProfileCounts();
        } catch (error) {
            $("#favoritesGrid").innerHTML = `<p class="empty-state">${escapeHTML(error.message)}</p>`;
        }
    }

    async function toggleFavorite(appId) {
        const game = knownGames.get(appId)
            || currentGames.find(item => Number(item.app_id) === appId)
            || favorites.find(item => Number(item.steam_app_id) === appId)
            || { app_id: appId, title: `Игра ${appId}`, cover_url: `https://cdn.akamai.steamstatic.com/steam/apps/${appId}/header.jpg` };

        if (!localStorage.getItem("nexus_access_token")) {
            toast("Сначала войди через Steam");
            $("#profileDialog")?.showModal();
            return;
        }

        const exists = favorites.some(item => Number(item.steam_app_id) === appId);
        try {
            if (exists) {
                await NexusAPI.removeWishlist(appId);
                favorites = favorites.filter(item => Number(item.steam_app_id) !== appId);
                toast("Игра удалена из избранного");
            } else {
                const result = await NexusAPI.addWishlist({
                    app_id: game.app_id,
                    title: game.title,
                    cover_url: game.cover_url
                });
                if (result.favorite) favorites.unshift(result.favorite);
                else favorites.unshift({ steam_app_id: appId, title: game.title, cover_url: game.cover_url });
                toast("Игра добавлена в избранное");
            }
            $("#favoriteCount").textContent = String(favorites.length);
            renderGames(favorites.map(item => ({
                app_id: item.steam_app_id,
                title: item.title,
                cover_url: item.cover_url
            })), $("#favoritesGrid"));
            renderGames(sortGames(currentGames), $("#gamesGrid"));
            updateProfileCounts();
        } catch (error) {
            toast(error.message || "Не удалось обновить избранное");
        }
    }

    function startSteamLogin(event) {
        event?.preventDefault();
        window.location.href = `${NexusAPI.baseUrl}/auth/steam`;
    }

    async function processSteamCallback() {
        const params = new URLSearchParams(location.hash.slice(1));
        const tokenHash = params.get("steam_token_hash");
        const error = params.get("steam_error");

        if (error) {
            history.replaceState(null, "", location.pathname + location.search);
            toast("Не удалось войти через Steam. Попробуй ещё раз.");
            return;
        }

        if (!tokenHash) return;

        try {
            const result = await NexusAPI.verifySteamLogin(tokenHash);
            NexusAPI.saveSession(result.session);
            history.replaceState(null, "", location.pathname + location.search);
            toast("Вход через Steam выполнен");
            await loadAccount();
        } catch (loginError) {
            toast(loginError.message || "Не удалось завершить вход");
        }
    }

    async function loadAccount() {
        if (!localStorage.getItem("nexus_access_token")) {
            currentProfile = null;
            $("#accountPanel").hidden = false;
            $("#signedInPanel").hidden = true;
            return;
        }

        try {
            const result = await NexusAPI.getMe();
            currentProfile = result.profile || {};
            $("#accountPanel").hidden = true;
            $("#signedInPanel").hidden = false;
            $("#profileName").textContent = currentProfile.display_name || currentProfile.username || "Игрок NEXUS";
            $("#profileSteamId").textContent = currentProfile.steam_id ? `Steam ID: ${currentProfile.steam_id}` : "Аккаунт NEXUS";
            $("#profileAvatar").textContent = (currentProfile.display_name || "N").slice(0, 1).toUpperCase();
            await loadFavorites();
        } catch (error) {
            if (NexusAPI.hasSession()) {
                currentProfile = null;
                $("#accountPanel").hidden = true;
                $("#signedInPanel").hidden = false;
                $("#profileName").textContent = "Аккаунт NEXUS";
                $("#profileSteamId").textContent = "Не удалось обновить данные профиля";
                $("#profileAvatar").textContent = "N";
                toast(error.message || "Не удалось проверить сессию. Попробуй обновить страницу.");
                return;
            }

            currentProfile = null;
            $("#accountPanel").hidden = false;
            $("#signedInPanel").hidden = true;
        }
    }

    function updateProfileCounts() {
        $("#profileFavoriteCount").textContent = String(favorites.length);
    }

    async function loadLibrary() {
        if (!localStorage.getItem("nexus_access_token")) {
            toast("Сначала войди через Steam");
            $("#profileDialog")?.showModal();
            return;
        }

        $("#libraryConnect").hidden = true;
        $("#libraryContent").hidden = false;
        $("#librarySummary").innerHTML = `<p class="empty-state">Загружаем библиотеку Steam...</p>`;

        try {
            const [library, recent] = await Promise.all([
                NexusAPI.getSteamLibrary(),
                NexusAPI.getSteamRecent()
            ]);

            const games = library.games || [];
            const totalMinutes = games.reduce((sum, game) => sum + Number(game.playtime_minutes || 0), 0);
            $("#librarySummary").innerHTML = `
                <div class="library-stat"><strong>${Number(library.total_count || games.length).toLocaleString("ru-RU")}</strong><span>Игр в библиотеке</span></div>
                <div class="library-stat"><strong>${formatPlaytime(totalMinutes)}</strong><span>Всего наиграно</span></div>
                <div class="library-stat"><strong>${games.filter(game => game.playtime_minutes > 0).length}</strong><span>Запущено игр</span></div>
            `;
            $("#libraryGameCount").textContent = `${games.length} игр`;
            renderGames(games.map(game => ({ ...game, refresh_cover: true })), $("#libraryGamesGrid"));
            renderGames((recent.games || []).map(game => ({ ...game, refresh_cover: true })), $("#recentGamesGrid"), true);
            $("#profileLibraryCount").textContent = String(library.total_count || games.length);
        } catch (error) {
            $("#librarySummary").innerHTML = `<p class="empty-state">${escapeHTML(error.message || "Не удалось загрузить библиотеку")}</p>`;
        }
    }

    function setupProfile() {
        $("#profileButton")?.addEventListener("click", () => $("#profileDialog")?.showModal());
        $("#closeProfileDialog")?.addEventListener("click", () => $("#profileDialog")?.close());
        $("#profileSteamButton")?.addEventListener("click", startSteamLogin);
        $("#steamConnectButton")?.addEventListener("click", startSteamLogin);
        $("#openLibraryButton")?.addEventListener("click", () => {
            $("#profileDialog")?.close();
            navigate("library");
            loadLibrary();
        });
        $("#logoutButton")?.addEventListener("click", () => {
            NexusAPI.clearSession();
            favorites = [];
            currentProfile = null;
            $("#profileDialog")?.close();
            loadAccount();
            toast("Ты вышел из аккаунта");
        });
        $("#libraryConnect")?.querySelector("a")?.addEventListener("click", startSteamLogin);
    }




function renderVideos() {
    const container = $("#videosGrid");
    if (!container) return;

    if (!videos.length) {
        container.innerHTML = `<p class="empty-state">Пока нет опубликованных видео.</p>`;
        return;
    }

    container.innerHTML = videos.map(video => {
        const youtubeId = String(video.youtube_url || "").match(
            /(?:youtu\.be\/|youtube\.com\/(?:watch\?v=|embed\/|shorts\/))([\w-]{11})/
        )?.[1];

        const isFile = video.source_type === "file";

        const thumbnail = video.thumbnail_url ||
            (youtubeId
                ? `https://img.youtube.com/vi/${youtubeId}/hqdefault.jpg`
                : "");

        const media = thumbnail
            ? `<img class="video-thumbnail" src="${escapeHTML(thumbnail)}" alt="${escapeHTML(video.title)}" loading="lazy">`
            : `<div class="video-thumbnail video-thumbnail-placeholder"><span>▶</span></div>`;

        return `
            <article class="media-card video-card">
                <a class="video-card-link" href="video.html?id=${encodeURIComponent(video.id)}">
                    <div class="video-thumbnail-wrapper">
                        ${media}
                        <span class="video-play-icon">▶</span>
                    </div>
                    <div class="media-card-info">
                        <div>
                            <h3>${escapeHTML(video.title)}</h3>
                            <p>${isFile ? "Загруженное видео" : "YouTube"} · NEXUS VIDEO</p>
                        </div>
                    </div>
                </a>
                ${video.description
                    ? `<p class="video-description">${escapeHTML(video.description)}</p>`
                    : ""}
            </article>
        `;
    }).join("");
}




    function renderProducts() {
        const container = $("#productsGrid");
        if (!container) return;
        if (!products.length) {
            container.innerHTML = `<p class="empty-state">В магазине пока нет товаров.</p>`;
            return;
        }
        container.innerHTML = products.map(product => `
            <article class="media-card product-card">
                <div class="game-art game-three"><span class="art-symbol">◇</span><span class="art-label">${escapeHTML(product.category || "PRODUCT")}</span></div>
                <div class="media-card-info">
                    <div><h3>${escapeHTML(product.name)}</h3><p>${formatPrice(product.price, product.currency || "EUR")}</p></div>
                    <button class="round-arrow add-to-cart" type="button" data-product-id="${escapeHTML(product.id)}">+</button>
                </div>
            </article>
        `).join("");
    }

    function renderCart() {
        const count = cart.reduce((sum, item) => sum + item.quantity, 0);
        const total = cart.reduce((sum, item) => {
            const product = products.find(entry => String(entry.id) === String(item.id));
            return sum + (product ? Number(product.price) * item.quantity : 0);
        }, 0);

        $("#cartCount").textContent = String(count);
        $("#cartTotal").textContent = formatPrice(total);
        const container = $("#cartItems");
        if (!container) return;

        const available = cart.filter(item => products.some(product => String(product.id) === String(item.id)));
        if (!available.length) {
            container.innerHTML = `<p class="empty-state">Корзина пока пуста.</p>`;
            return;
        }

        container.innerHTML = available.map(item => {
            const product = products.find(entry => String(entry.id) === String(item.id));
            return `
                <div class="cart-item">
                    <div><strong>${escapeHTML(product.name)}</strong><p>${formatPrice(product.price)} × ${item.quantity}</p></div>
                    <div class="cart-controls">
                        <button type="button" data-cart-action="decrease" data-product-id="${escapeHTML(item.id)}">−</button>
                        <span>${item.quantity}</span>
                        <button type="button" data-cart-action="increase" data-product-id="${escapeHTML(item.id)}">+</button>
                        <button type="button" data-cart-action="remove" data-product-id="${escapeHTML(item.id)}">×</button>
                    </div>
                </div>
            `;
        }).join("");
    }

    function setupCart() {
        $("#productsGrid")?.addEventListener("click", event => {
            const button = event.target.closest("[data-product-id]");
            if (!button) return;
            const id = button.dataset.productId;
            const existing = cart.find(item => String(item.id) === String(id));
            if (existing) existing.quantity += 1;
            else cart.push({ id, quantity: 1 });
            localStorage.setItem("nexus_cart", JSON.stringify(cart));
            renderCart();
            toast("Товар добавлен в корзину");
        });

        $("#cartItems")?.addEventListener("click", event => {
            const button = event.target.closest("[data-cart-action]");
            if (!button) return;
            const item = cart.find(entry => String(entry.id) === String(button.dataset.productId));
            if (!item) return;
            if (button.dataset.cartAction === "remove") cart = cart.filter(entry => entry !== item);
            if (button.dataset.cartAction === "increase") item.quantity += 1;
            if (button.dataset.cartAction === "decrease") {
                item.quantity -= 1;
                if (item.quantity <= 0) cart = cart.filter(entry => entry !== item);
            }
            localStorage.setItem("nexus_cart", JSON.stringify(cart));
            renderCart();
        });

        $("#checkoutButton")?.addEventListener("click", async () => {
    if (!cart.length) {
        toast("Корзина пуста");
        return;
    }

    if (!NexusAPI.hasSession()) {
        toast("Войдите в аккаунт, чтобы оформить заказ");
        return;
    }

    const button = $("#checkoutButton");
    button.disabled = true;

    try {
        const result = await NexusAPI.createOrder(
            cart.map(item => ({
                product_id: item.id,
                quantity: item.quantity
            }))
        );

        const orderId = result.order.id.slice(0, 8);
const orderTotal = formatPrice(result.order.total_amount);

cart = [];
localStorage.setItem("nexus_cart", JSON.stringify(cart));

renderCart();

toast(`Заказ № ${orderId} успешно оформлен на сумму ${orderTotal}`);

await loadApiData();

    } catch (error) {
        console.error("Ошибка оформления заказа:", error);
        toast(error.message || "Не удалось оформить заказ");
    } finally {
        button.disabled = false;
    }
});
    }

async function createVideoThumbnail(file) {
    const video = document.createElement("video");
    const objectUrl = URL.createObjectURL(file);

    video.preload = "auto";
    video.muted = true;
    video.playsInline = true;
    video.src = objectUrl;

    try {
        await new Promise((resolve, reject) => {
            video.addEventListener("loadedmetadata", resolve, { once: true });
            video.addEventListener("error", () => reject(
                new Error("Не удалось прочитать видео для создания обложки")
            ), { once: true });
        });

        if (!video.videoWidth || !video.videoHeight) {
            throw new Error("Не удалось определить размеры видео");
        }

        const seekTime = Math.min(1, video.duration / 2);

        if (Number.isFinite(seekTime) && seekTime > 0) {
            await new Promise((resolve, reject) => {
                video.addEventListener("seeked", resolve, { once: true });
                video.addEventListener("error", () => reject(
                    new Error("Не удалось получить кадр видео")
                ), { once: true });

                video.currentTime = seekTime;
            });
        }

        const canvas = document.createElement("canvas");
        canvas.width = 640;
        canvas.height = 360;

        const context = canvas.getContext("2d");

        const videoRatio = video.videoWidth / video.videoHeight;
        const targetRatio = 16 / 9;

        let sx = 0;
        let sy = 0;
        let sw = video.videoWidth;
        let sh = video.videoHeight;

        if (videoRatio > targetRatio) {
            sw = video.videoHeight * targetRatio;
            sx = (video.videoWidth - sw) / 2;
        } else {
            sh = video.videoWidth / targetRatio;
            sy = (video.videoHeight - sh) / 2;
        }

        context.drawImage(
            video,
            sx, sy, sw, sh,
            0, 0, canvas.width, canvas.height
        );

        const blob = await new Promise(resolve => {
            canvas.toBlob(resolve, "image/jpeg", 0.85);
        });

        if (!blob) {
            throw new Error("Не удалось создать изображение обложки");
        }

        return new File([blob], "thumbnail.jpg", {
            type: "image/jpeg"
        });

    } finally {
        video.pause();
        video.removeAttribute("src");
        video.load();
        URL.revokeObjectURL(objectUrl);
    }
}


        function setupVideoForm() {
        const form = $("#videoForm");
        const dialog = $("#videoDialog");
        const sourceType = $("#videoSourceType");
        const urlField = $("#videoUrlField");
        const fileField = $("#videoFileField");
        const urlInput = $("#videoUrl");
        const fileInput = $("#videoFile");
        const fileWarning = $("#videoFileWarning");
        const publishButton = $("#publishVideoButton");

        $("#addVideoButton")?.addEventListener("click", () => {
            if (!NexusAPI.hasSession()) {
                toast("Сначала войди через Steam");
                $("#profileDialog")?.showModal();
                return;
            }

            dialog?.showModal();
        });

        $("#closeVideoDialog")?.addEventListener("click", () => dialog?.close());

        function validateSelectedFile() {
            const file = fileInput?.files?.[0];

            if (!file) {
                fileWarning.hidden = true;
                return true;
            }

            const sizeMB = file.size / (1024 * 1024);

            if (file.size > 50 * 1024 * 1024) {
                fileWarning.textContent =
                    `Размер видео: ${sizeMB.toFixed(1)} МБ. Максимальный размер — 50 МБ. Выбери файл поменьше.`;

                fileWarning.hidden = false;
                return false;
            }

            if (file.size <= 0) {
                fileWarning.textContent = "Выбранный файл пустой.";
                fileWarning.hidden = false;
                return false;
            }

            fileWarning.hidden = true;
            return true;
        }

        function updateSourceType() {
            const isFile = sourceType?.value === "file";

            if (urlField) urlField.hidden = isFile;
            if (fileField) fileField.hidden = !isFile;

            if (urlInput) urlInput.required = !isFile;
            if (fileInput) fileInput.required = isFile;

            if (!isFile && fileWarning) {
                fileWarning.hidden = true;
            }
        }

        sourceType?.addEventListener("change", updateSourceType);
        fileInput?.addEventListener("change", validateSelectedFile);

        updateSourceType();

        form?.addEventListener("submit", async event => {
            event.preventDefault();

            if (!NexusAPI.hasSession()) {
                toast("Сначала войди через Steam");
                return;
            }

            const data = new FormData(form);
            const title = String(data.get("title") || "").trim();
            const description = String(data.get("description") || "").trim();
            const type = sourceType?.value || "youtube";

            if (!title || title.length > 180) {
                toast("Укажи название длиной до 180 символов");
                return;
            }

            if (description.length > 2000) {
                toast("Описание не должно превышать 2000 символов");
                return;
            }

            if (type === "file") {
                const file = fileInput?.files?.[0];

                if (!file) {
                    toast("Выбери видеофайл");
                    return;
                }

                if (!validateSelectedFile()) {
                    return;
                }

                const allowedTypes = [
                    "video/mp4",
                    "video/webm",
                    "video/quicktime"
                ];

                if (!allowedTypes.includes(file.type)) {
                    toast("Поддерживаются только MP4, WebM и MOV");
                    return;
                }
            }

            if (publishButton) {
                publishButton.disabled = true;
                publishButton.textContent = "Публикуем...";
            }

            try {
                if (type === "file") {
                    const file = fileInput.files[0];

                    const thumbnail = await createVideoThumbnail(file);

await NexusAPI.uploadVideo(
    file,
    title,
    description,
    thumbnail
);
                } else {
                    const youtubeUrl = String(data.get("url") || "").trim();

                    if (!youtubeUrl) {
                        throw new Error("Укажи ссылку на YouTube");
                    }

                    await NexusAPI.createVideo({
                        title,
                        description,
                        youtube_url: youtubeUrl
                    });
                }

                toast("Видео успешно опубликовано");

                form.reset();
                updateSourceType();
                fileWarning.hidden = true;
                dialog?.close();

                const result = await NexusAPI.getVideos();
                videos = result.videos || [];
                renderVideos();

            } catch (error) {
                toast(error.message || "Не удалось опубликовать видео");
            } finally {
                if (publishButton) {
                    publishButton.disabled = false;
                    publishButton.textContent = "Опубликовать видео";
                }
            }
        });
    }



async function loadApiData() {
    try {
        const videoResult = await NexusAPI.getVideos();
        videos = videoResult.videos || [];
    } catch (error) {
        console.error("Ошибка загрузки видео:", error);
        videos = [];
    }

    try {
        const productResult = await NexusAPI.getProducts();

        products = (productResult.products || []).map(product => ({
            ...product,
            price: Number(product.price || 0)
        }));
    } catch (error) {
        console.error("Ошибка загрузки товаров:", error);
        products = [];
    }

    renderVideos();
    renderProducts();
    renderCart();
}


    async function checkApi() {
        try {
            await NexusAPI.health();
            $("#apiStatus").textContent = "API Online";
            $("#apiMessage").textContent = "Соединение с сервером установлено.";
            $("#apiDot")?.classList.add("online");
            $("#apiDot")?.classList.remove("offline");
        } catch {
            $("#apiStatus").textContent = "API Offline";
            $("#apiMessage").textContent = "Не удалось подключиться к серверу.";
            $("#apiDot")?.classList.add("offline");
            $("#apiDot")?.classList.remove("online");
        }
    }

    function setupDialogs() {
        $$("[data-close-dialog]").forEach(button => button.addEventListener("click", () => button.closest("dialog")?.close()));
        $$("dialog").forEach(dialog => dialog.addEventListener("click", event => {
            if (event.target === dialog) dialog.close();
        }));
    }

    async function init() {
        setupNavigation();
        setupGameSearch();
        setupProfile();
        setupCart();
        setupVideoForm();
        setupDialogs();

        renderGames([], $("#gamesGrid"));
        renderGames([], $("#homeGames"), true);
        renderVideos();
        renderProducts();
        renderCart();

        await processSteamCallback();
        await checkApi();
        await loadAccount();
        await loadApiData();

        try {
            const popular = await NexusAPI.getPopularGames();
            const popularGames = popular.games || [];
            renderGames(popularGames, $("#homeGames"), true);
        } catch {
            $("#homeGames").innerHTML = `<p class="empty-state">Популярные игры Steam временно недоступны.</p>`;
        }

        if (localStorage.getItem("nexus_access_token")) {
            $("#libraryConnect").hidden = true;
            $("#libraryContent").hidden = false;
            loadLibrary();
        }
    }

    document.addEventListener("DOMContentLoaded", init);
})();