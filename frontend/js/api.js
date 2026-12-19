(function () {
    const config = window.NEXUS_CONFIG || {};
    const baseUrl = String(config.API_BASE_URL || "http://127.0.0.1:8787/api").replace(/\/$/, "");

    const ACCESS_KEY = "nexus_access_token";
    const REFRESH_KEY = "nexus_refresh_token";
    const EXPIRY_KEY = "nexus_token_expires_at";
    let refreshPromise = null;

    function getAccessToken() {
        return localStorage.getItem(ACCESS_KEY) || "";
    }

    function getRefreshToken() {
        return localStorage.getItem(REFRESH_KEY) || "";
    }

    function hasSession() {
        return Boolean(getAccessToken() && getRefreshToken());
    }

    function saveSession(session) {
        if (!session?.access_token || !session?.refresh_token) {
            throw new Error("Supabase не вернул полную сессию. Войди через Steam ещё раз.");
        }

        localStorage.setItem(ACCESS_KEY, session.access_token);
        localStorage.setItem(REFRESH_KEY, session.refresh_token);

        const expiresAt = session.expires_at
            ? Number(session.expires_at) * 1000
            : Date.now() + Number(session.expires_in || 3600) * 1000;

        localStorage.setItem(EXPIRY_KEY, String(expiresAt));
    }

    function clearSession() {
        localStorage.removeItem(ACCESS_KEY);
        localStorage.removeItem(REFRESH_KEY);
        localStorage.removeItem(EXPIRY_KEY);
    }

    async function readResponse(response) {
        const text = await response.text();
        let data = {};

        try {
            data = text ? JSON.parse(text) : {};
        } catch {
            data = { error: text || "Некорректный ответ сервера" };
        }

        if (!response.ok || data.success === false) {
            throw new Error(data.error || data.message || `Ошибка запроса: ${response.status}`);
        }

        return data;
    }

    async function refreshSession() {
        if (refreshPromise) return refreshPromise;

        const refreshToken = getRefreshToken();
        if (!refreshToken) {
            clearSession();
            return false;
        }

        refreshPromise = (async () => {
            try {
                const response = await fetch(`${baseUrl}/auth/refresh`, {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ refresh_token: refreshToken })
                });

                const result = await readResponse(response);
                saveSession(result.session);
                return true;
            } catch (error) {
                if (error.message.includes("Failed to fetch") || error.message.includes("NetworkError")) {
                    throw error;
                }

                clearSession();
                return false;
            } finally {
                refreshPromise = null;
            }
        })();

        return refreshPromise;
    }

    async function request(path, options = {}) {
        const auth = Boolean(options.auth);
        const retry = options.retry !== false;
        const method = options.method || "GET";
        const headers = { ...(options.headers || {}) };

        if (options.body !== undefined && !headers["Content-Type"]) {
            headers["Content-Type"] = "application/json";
        }

        if (auth) {
            const expiresAt = Number(localStorage.getItem(EXPIRY_KEY) || 0);
            if (getRefreshToken() && expiresAt && expiresAt <= Date.now() + 60000) {
                await refreshSession();
            }

            const token = getAccessToken();
            if (token) headers.Authorization = `Bearer ${token}`;
        }

        const response = await fetch(`${baseUrl}/${String(path).replace(/^\//, "")}`, {
            method,
            headers,
            body: options.body === undefined
                ? undefined
                : typeof options.body === "string"
                    ? options.body
                    : JSON.stringify(options.body)
        });

        if (auth && response.status === 401 && retry && getRefreshToken()) {
            const refreshed = await refreshSession();
            if (refreshed) return request(path, { ...options, retry: false });
        }

        return readResponse(response);
    }

    const NexusAPI = {
        baseUrl,
        hasSession,
        saveSession,
        clearSession,
        refreshSession,

        health() {
            return request("health");
        },

        verifySteamLogin(tokenHash) {
            return request("auth/verify", {
                method: "POST",
                body: { token_hash: tokenHash }
            });
        },

        getMe() {
            return request("me", { auth: true });
        },

        getGames(query = "", genre = "") {
            const params = new URLSearchParams();
            if (query) params.set("q", query);
            if (genre) params.set("genre", genre);
            return request(`games${params.size ? `?${params}` : ""}`);
        },

        getGameDetails(appId) {
            return request(`games/${encodeURIComponent(appId)}`);
        },

        getPopularGames() {
            return request("games/popular");
        },

        getWishlist() {
            return request("wishlist", { auth: true });
        },

        addWishlist(game) {
            return request("wishlist", {
                method: "POST",
                auth: true,
                body: game
            });
        },

        removeWishlist(appId) {
            return request(`wishlist/${encodeURIComponent(appId)}`, {
                method: "DELETE",
                auth: true
            });
        },

        getSteamLibrary() {
            return request("steam/library", { auth: true });
        },

        getSteamRecent() {
            return request("steam/recent", { auth: true });
        },

        getVideos() {
            return request("videos");
        },

        createVideo(video) {
            return request("videos", {
                method: "POST",
                auth: true,
                body: video
            });
        },

        getProducts() {
            return request("products");
        }
    };

    window.NexusAPI = NexusAPI;
})();
