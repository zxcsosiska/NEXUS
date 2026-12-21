const corsHeaders = {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET, POST, PATCH, DELETE, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization"
};

const SUPABASE_TIMEOUT = 12000;

function json(data, status = 200, extraHeaders = {}) {
    return new Response(JSON.stringify(data), {
        status,
        headers: {
            "Content-Type": "application/json; charset=utf-8",
            ...corsHeaders,
            ...extraHeaders
        }
    });
}

function redirect(url) {
    return Response.redirect(url, 302);
}

async function supabaseRequest(env, table, options = {}) {
    if (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY) {
        throw new Error("Supabase не настроен на сервере");
    }

    const url = new URL(`${env.SUPABASE_URL}/rest/v1/${table}`);

    for (const [key, value] of Object.entries(options.query || {})) {
        url.searchParams.set(key, String(value));
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), SUPABASE_TIMEOUT);

    try {
        const response = await fetch(url, {
            method: options.method || "GET",
            headers: {
                "apikey": env.SUPABASE_SERVICE_ROLE_KEY,
                "Authorization": `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
                "Content-Type": "application/json",
                ...(options.body !== undefined ? { "Prefer": "return=representation" } : {}),
                ...(options.headers || {})
            },
            body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
            signal: controller.signal
        });

        const text = await response.text();
        let data = null;

        try {
            data = text ? JSON.parse(text) : null;
        } catch {
            data = text;
        }

        if (!response.ok) {
            throw new Error(data?.message || data?.error_description || data?.error || `Supabase error: ${response.status}`);
        }

        return data;
    } finally {
        clearTimeout(timeout);
    }
}

async function authenticate(request, env) {
    const authorization = request.headers.get("Authorization");

    if (!authorization?.startsWith("Bearer ")) {
        return null;
    }

    const response = await fetch(`${env.SUPABASE_URL}/auth/v1/user`, {
        headers: {
            "apikey": env.SUPABASE_ANON_KEY,
            "Authorization": authorization
        }
    });

    if (!response.ok) {
        return null;
    }

    return response.json();
}

async function requireUser(request, env) {
    const user = await authenticate(request, env);
    return user || null;
}

function isYoutubeUrl(value) {
    try {
        const url = new URL(value);
        return ["youtube.com", "www.youtube.com", "youtu.be", "m.youtube.com"].includes(url.hostname);
    } catch {
        return false;
    }
}

const VIDEO_BUCKET = "nexus-videos";
const MAX_VIDEO_SIZE = 50 * 1024 * 1024;

const ALLOWED_VIDEO_TYPES = {
    "video/mp4": "mp4",
    "video/webm": "webm",
    "video/quicktime": "mov"
};

function getPublicVideoUrl(env, storageKey) {
    return `${env.SUPABASE_URL}/storage/v1/object/public/${VIDEO_BUCKET}/${storageKey
        .split("/")
        .map(encodeURIComponent)
        .join("/")}`;
}

async function uploadVideoFile(request, env, user) {
    const form = await request.formData();

    const file = form.get("file");
    const thumbnail = form.get("thumbnail");
    const title = String(form.get("title") || "").trim();
    const description = String(form.get("description") || "").trim();

    if (!file || typeof file.arrayBuffer !== "function") {
        return json({ success: false, error: "Выбери видеофайл" }, 400);
    }

    if (!title || title.length > 180) {
        return json({ success: false, error: "Название должно содержать от 1 до 180 символов" }, 400);
    }

    if (description.length > 2000) {
        return json({ success: false, error: "Описание слишком длинное" }, 400);
    }

    if (file.size <= 0 || file.size > MAX_VIDEO_SIZE) {
        return json({ success: false, error: "Размер видео должен быть не больше 50 МБ" }, 400);
    }

    const extension = ALLOWED_VIDEO_TYPES[file.type];

    if (!extension) {
        return json({
            success: false,
            error: "Поддерживаются только MP4, WebM и MOV"
        }, 400);
    }

    if (!thumbnail || typeof thumbnail.arrayBuffer !== "function") {
        return json({
            success: false,
            error: "Не удалось создать обложку видео"
        }, 400);
    }

    if (thumbnail.type !== "image/jpeg" || thumbnail.size <= 0 || thumbnail.size > 2 * 1024 * 1024) {
        return json({
            success: false,
            error: "Некорректная обложка видео"
        }, 400);
    }

    const videoKey = `${user.id}/${crypto.randomUUID()}.${extension}`;
    const thumbnailKey = `${user.id}/${crypto.randomUUID()}-thumbnail.jpg`;

    const getStorageUrl = key =>
        `${env.SUPABASE_URL}/storage/v1/object/${VIDEO_BUCKET}/${key
            .split("/")
            .map(encodeURIComponent)
            .join("/")}`;

    const uploadObject = async (key, object, contentType) => {
        const response = await fetch(getStorageUrl(key), {
            method: "POST",
            headers: {
                "apikey": env.SUPABASE_SERVICE_ROLE_KEY,
                "Authorization": `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
                "Content-Type": contentType,
                "Cache-Control": "3600",
                "x-upsert": "false"
            },
            body: object
        });

        if (!response.ok) {
            const text = await response.text();
            throw new Error(text || "Не удалось загрузить файл в хранилище");
        }
    };

    const deleteObject = async key => {
        await fetch(getStorageUrl(key), {
            method: "DELETE",
            headers: {
                "apikey": env.SUPABASE_SERVICE_ROLE_KEY,
                "Authorization": `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`
            }
        });
    };

    let videoUploaded = false;
    let thumbnailUploaded = false;

    try {
        await uploadObject(videoKey, file, file.type);
        videoUploaded = true;

        await uploadObject(thumbnailKey, thumbnail, "image/jpeg");
        thumbnailUploaded = true;

        const rows = await supabaseRequest(env, "videos", {
            method: "POST",
            body: {
                author_id: user.id,
                title,
                description,
                source_type: "file",
                storage_key: videoKey,
                thumbnail_key: thumbnailKey,
                youtube_url: null,
                visibility: "public"
            }
        });

        const video = rows?.[0];

        if (!video) {
            throw new Error("Видео загружено, но запись не создана");
        }

        return json({
            success: true,
            video: {
                ...video,
                is_owner: user?.id === video.author_id,
                video_url: getPublicVideoUrl(env, videoKey),
                thumbnail_url: getPublicVideoUrl(env, thumbnailKey)
            }
        }, 201);

    } catch (error) {
        if (thumbnailUploaded) await deleteObject(thumbnailKey);
        if (videoUploaded) await deleteObject(videoKey);

        throw error;
    }
}

function getFrontendUrl(env, request) {
    return (env.FRONTEND_URL || request.headers.get("Origin") || "http://127.0.0.1:5500").replace(/\/$/, "");
}

async function getSteamGames(query, genre = "") {
    if (!query && !genre) return [];

    const url = new URL("https://store.steampowered.com/api/storesearch/");
    url.searchParams.set("term", query || genre);
    url.searchParams.set("l", "russian");
    url.searchParams.set("cc", "nl");

    const response = await fetch(url);
    if (!response.ok) throw new Error("Steam временно недоступен");

    const data = await response.json();
    let games = (data.items || []).map(game => ({
        app_id: game.id,
        title: game.name,
        cover_url: game.tiny_image || `https://cdn.akamai.steamstatic.com/steam/apps/${game.id}/header.jpg`,
        price: game.price?.final ?? null,
        currency: game.price?.currency ?? null,
        source: "steam"
    }));

    if (genre) {
        const details = await Promise.all(games.slice(0, 12).map(async game => {
            try {
                const detail = await getSteamGameDetails(game.app_id);
                return { ...game, genres: detail?.genres || [] };
            } catch {
                return { ...game, genres: [] };
            }
        }));

        games = details.filter(game =>
            game.genres.some(item => item.toLowerCase().includes(genre.toLowerCase()))
        );
    }

    return games;
}

async function getSteamGameDetails(appId) {
    const url = new URL("https://store.steampowered.com/api/appdetails");
    url.searchParams.set("appids", appId);
    url.searchParams.set("l", "russian");
    url.searchParams.set("cc", "nl");

    const response = await fetch(url);
    if (!response.ok) throw new Error("Steam временно недоступен");

    const result = await response.json();
    const game = result[appId];

    if (!game?.success || !game.data) return null;

    const data = game.data;

    return {
        app_id: Number(appId),
        title: data.name,
        description: data.short_description || "",
        about: data.about_the_game || "",
        cover_url: data.header_image || "",
        developers: data.developers || [],
        publishers: data.publishers || [],
        genres: (data.genres || []).map(genre => genre.description),
        release_date: data.release_date?.date || null,
        price: data.price_overview?.final_formatted || "Цена не указана",
        price_amount: data.price_overview?.final ?? null,
        currency: data.price_overview?.currency || null,
        screenshots: (data.screenshots || []).map(image => image.path_full),
        trailer: data.movies?.[0]?.mp4?.max || null,
        steam_url: `https://store.steampowered.com/app/${appId}/`
    };
}

async function steamOpenIdStart(request, env) {
    const url = new URL(request.url);
    const callback = `${url.origin}/api/auth/steam/callback`;

    const params = new URLSearchParams({
        "openid.ns": "http://specs.openid.net/auth/2.0",
        "openid.mode": "checkid_setup",
        "openid.return_to": callback,
        "openid.realm": `${url.origin}/`,
        "openid.identity": "http://specs.openid.net/auth/2.0/identifier_select",
        "openid.claimed_id": "http://specs.openid.net/auth/2.0/identifier_select"
    });

    return redirect(`https://steamcommunity.com/openid/login?${params.toString()}`);
}

async function steamOpenIdCallback(request, env) {
    const requestUrl = new URL(request.url);
    const form = requestUrl.searchParams;
    const expectedReturnTo = `${requestUrl.origin}/api/auth/steam/callback`;
    const returnTo = form.get("openid.return_to") || "";
    const responseNonce = form.get("openid.response_nonce") || "";
    const nonceDate = Date.parse(responseNonce.slice(0, 20));

    if (returnTo !== expectedReturnTo || !Number.isFinite(nonceDate) || Math.abs(Date.now() - nonceDate) > 5 * 60 * 1000) {
        return redirect(`${getFrontendUrl(env, request)}/#steam_error=invalid_assertion`);
    }

    const params = new URLSearchParams(form);
    params.set("openid.mode", "check_authentication");

    const verify = await fetch("https://steamcommunity.com/openid/login", {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: params.toString()
    });

    const verificationText = await verify.text();

    if (!verify.ok || !verificationText.includes("is_valid:true")) {
        return redirect(`${getFrontendUrl(env, request)}/#steam_error=verification_failed`);
    }

    const claimedId = form.get("openid.claimed_id") || "";
    const match = String(claimedId).match(/\/id\/(\d+)$/);

    if (!match) {
        return redirect(`${getFrontendUrl(env, request)}/#steam_error=invalid_steam_id`);
    }

    const steamId = match[1];
    const email = `steam_${steamId}@users.nexus.invalid`;

    const linkResponse = await fetch(`${env.SUPABASE_URL}/auth/v1/admin/generate_link`, {
        method: "POST",
        headers: {
            "apikey": env.SUPABASE_SERVICE_ROLE_KEY,
            "Authorization": `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
            "Content-Type": "application/json"
        },
        body: JSON.stringify({
            type: "magiclink",
            email,
            data: {
                username: `steam_${steamId}`,
                display_name: `Игрок Steam ${steamId}`,
                steam_id: steamId
            }
        })
    });

    const linkData = await linkResponse.json();

    const tokenHash = linkData?.properties?.hashed_token || linkData?.hashed_token;
    const linkedUser = linkData?.user || linkData?.data?.user;

    if (!linkResponse.ok || !tokenHash) {
        return redirect(`${getFrontendUrl(env, request)}/#steam_error=account_link_failed`);
    }

    if (linkedUser?.id) {
        await supabaseRequest(env, "profiles", {
            method: "PATCH",
            query: { id: `eq.${linkedUser.id}` },
            body: { steam_id: steamId }
        });
    }

    const frontend = getFrontendUrl(env, request);
    const redirectUrl = new URL(frontend);

    redirectUrl.hash = new URLSearchParams({
        steam_token_hash: tokenHash,
        steam_type: "magiclink",
        steam_id: steamId
    }).toString();

    return redirect(redirectUrl.toString());
}

async function getSteamProfile(steamId) {
    const url = new URL("https://steamcommunity.com/profiles/" + steamId + "/?xml=1");
    const response = await fetch(url);
    if (!response.ok) return null;

    const xml = await response.text();

    const extract = tag => {
        const match = xml.match(new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`));
        if (!match) return "";

        return match[1]
            .replace(/^<!\[CDATA\[(.*)\]\]>$/s, "$1")
            .replace(/&amp;/g, "&")
            .replace(/&lt;/g, "<")
            .replace(/&gt;/g, ">");
    };

    return {
        steam_id: steamId,
        persona_name: extract("steamID"),
        avatar_url: extract("avatarFull")
    };
}

async function getSteamLibrary(steamId, env) {
    if (!env.STEAM_API_KEY) {
        throw new Error("Для загрузки библиотеки добавь STEAM_API_KEY в Cloudflare Secrets");
    }

    const url = new URL("https://api.steampowered.com/IPlayerService/GetOwnedGames/v1/");
    url.searchParams.set("key", env.STEAM_API_KEY);
    url.searchParams.set("steamid", steamId);
    url.searchParams.set("include_appinfo", "1");
    url.searchParams.set("include_played_free_games", "1");
    url.searchParams.set("format", "json");

    const response = await fetch(url);
    if (!response.ok) throw new Error("Не удалось получить библиотеку Steam");

    const data = await response.json();
    const games = data.response?.games || [];

    return {
        total_count: data.response?.game_count || games.length,
        games: games.map(game => ({
            app_id: game.appid,
            title: game.name || `App ${game.appid}`,
            playtime_minutes: game.playtime_forever || 0,
            playtime_2weeks_minutes: game.playtime_2weeks || 0,
            cover_url: `https://cdn.akamai.steamstatic.com/steam/apps/${game.appid}/header.jpg`
        })).sort((a, b) => b.playtime_minutes - a.playtime_minutes)
    };
}

async function getSteamRecent(steamId, env) {
    if (!env.STEAM_API_KEY) {
        throw new Error("Для статистики добавь STEAM_API_KEY в Cloudflare Secrets");
    }

    const url = new URL("https://api.steampowered.com/IPlayerService/GetRecentlyPlayedGames/v1/");
    url.searchParams.set("key", env.STEAM_API_KEY);
    url.searchParams.set("steamid", steamId);
    url.searchParams.set("count", "10");

    const response = await fetch(url);
    if (!response.ok) throw new Error("Не удалось получить недавние игры");

    const data = await response.json();

    return (data.response?.games || []).map(game => ({
        app_id: game.appid,
        title: game.name,
        playtime_2weeks_minutes: game.playtime_2weeks || 0,
        cover_url: `https://cdn.akamai.steamstatic.com/steam/apps/${game.appid}/header.jpg`
    }));
}

export default {
    async fetch(request, env) {
        const url = new URL(request.url);
        const path = url.pathname.replace(/\/$/, "");

        if (request.method === "OPTIONS") {
            return new Response(null, { status: 204, headers: corsHeaders });
        }

        try {
            if (path === "/api/auth/steam" && request.method === "GET") {
                return steamOpenIdStart(request, env);
            }

            if (path === "/api/auth/verify" && request.method === "POST") {
                const body = await request.json();
                const tokenHash = String(body.token_hash || "");

                if (!tokenHash) {
                    return json({ success: false, error: "Не передан токен входа" }, 400);
                }

                const response = await fetch(`${env.SUPABASE_URL}/auth/v1/verify`, {
                    method: "POST",
                    headers: {
                        "apikey": env.SUPABASE_ANON_KEY,
                        "Content-Type": "application/json"
                    },
                    body: JSON.stringify({ token_hash: tokenHash, type: "magiclink" })
                });

                const data = await response.json();

                if (!response.ok) {
                    return json({ success: false, error: data?.msg || data?.message || "Не удалось завершить вход" }, 401);
                }

                return json({ success: true, session: data });
            }

            if (path === "/api/auth/refresh" && request.method === "POST") {
                const body = await request.json();
                const refreshToken = String(body.refresh_token || "");

                if (!refreshToken) {
                    return json({ success: false, error: "Не передан refresh token" }, 400);
                }

                const response = await fetch(`${env.SUPABASE_URL}/auth/v1/token?grant_type=refresh_token`, {
                    method: "POST",
                    headers: {
                        "apikey": env.SUPABASE_ANON_KEY,
                        "Content-Type": "application/json"
                    },
                    body: JSON.stringify({ refresh_token: refreshToken })
                });

                const data = await response.json();

                if (!response.ok) {
                    return json({ success: false, error: data?.msg || data?.message || data?.error_description || "Сессия истекла. Войдите снова." }, 401);
                }

                return json({ success: true, session: data });
            }

            if (path === "/api/auth/steam/callback" && request.method === "GET") {
                return steamOpenIdCallback(request, env);
            }

            if (path === "/api/health" && request.method === "GET") {
                return json({
                    success: true,
                    service: "NEXUS API",
                    status: "online",
                    database: Boolean(env.SUPABASE_URL && env.SUPABASE_SERVICE_ROLE_KEY),
                    steam_api: Boolean(env.STEAM_API_KEY),
                    timestamp: new Date().toISOString()
                });
            }

            if (path === "/api/games/popular" && request.method === "GET") {
                const response = await fetch("https://store.steampowered.com/api/featuredcategories/?cc=nl&l=russian");

                if (!response.ok) {
                    throw new Error("Не удалось загрузить популярные игры Steam");
                }

                const data = await response.json();
                const excludedHardware = /steam deck|steam machine|steam controller|steam link|valve index|hardware|controller|headset|gamepad|charging dock|dock station|base station|accessor/i;

                const items = [
                    ...(data.top_sellers?.items || []),
                    ...(data.specials?.items || [])
                ];

                const uniqueGames = new Map();

                for (const game of items) {
                    const appId = Number(game.id);
                    const title = String(game.name || "").trim();
                    const type = String(game.type || "").toLowerCase();

                    if (!Number.isSafeInteger(appId) || appId <= 0 || !title || excludedHardware.test(title)) continue;
                    if (type && type !== "game") continue;

                    if (!uniqueGames.has(appId)) {
                        uniqueGames.set(appId, game);
                    }
                }

                const games = [...uniqueGames.values()].slice(0, 8).map(game => ({
                    app_id: game.id,
                    title: game.name,
                    cover_url: game.header_image || game.large_capsule || game.small_capsule || "",
                    price: game.final_price ?? null,
                    currency: "EUR",
                    source: "steam"
                }));

                return json({ success: true, games });
            }

            if (path === "/api/games" && request.method === "GET") {
                const query = url.searchParams.get("q") || "";
                const genre = url.searchParams.get("genre") || "";
                const games = await getSteamGames(query, genre);

                return json({ success: true, games });
            }

            if (path.startsWith("/api/games/") && request.method === "GET") {
                const appId = path.split("/").pop();

                if (!/^\d+$/.test(appId)) {
                    return json({ success: false, error: "Некорректный ID игры" }, 400);
                }

                const game = await getSteamGameDetails(appId);

                if (!game) {
                    return json({ success: false, error: "Игра не найдена в Steam" }, 404);
                }

                return json({ success: true, game });
            }

            if (path === "/api/me" && request.method === "GET") {
                const user = await requireUser(request, env);

                if (!user) {
                    return json({ success: false, error: "Необходимо войти в аккаунт" }, 401);
                }

                const rows = await supabaseRequest(env, "profiles", {
                    query: {
                        select: "id,username,display_name,avatar_url,steam_id,steam_persona_name,steam_avatar_url,created_at",
                        id: `eq.${user.id}`,
                        limit: "1"
                    }
                });

                return json({ success: true, user, profile: rows?.[0] || null });
            }

            if (path === "/api/wishlist" && request.method === "GET") {
                const user = await requireUser(request, env);

                if (!user) {
                    return json({ success: false, error: "Войдите, чтобы открыть избранное" }, 401);
                }

                const favorites = await supabaseRequest(env, "user_game_favorites", {
                    query: {
                        select: "id,steam_app_id,title,cover_url,created_at",
                        user_id: `eq.${user.id}`,
                        order: "created_at.desc"
                    }
                });

                return json({ success: true, favorites });
            }

            if (path === "/api/wishlist" && request.method === "POST") {
                const user = await requireUser(request, env);

                if (!user) {
                    return json({ success: false, error: "Войдите, чтобы сохранять игры" }, 401);
                }

                const body = await request.json();
                const appId = Number(body.app_id);
                const title = String(body.title || "").trim();
                const coverUrl = String(body.cover_url || "").trim();

                if (!Number.isSafeInteger(appId) || appId <= 0 || !title || title.length > 180) {
                    return json({ success: false, error: "Некорректные данные игры" }, 400);
                }

                const saved = await supabaseRequest(env, "user_game_favorites", {
                    method: "POST",
                    query: { on_conflict: "user_id,steam_app_id" },
                    headers: { "Prefer": "resolution=merge-duplicates,return=representation" },
                    body: {
                        user_id: user.id,
                        steam_app_id: appId,
                        title,
                        cover_url: coverUrl || null
                    }
                });

                return json({ success: true, favorite: saved?.[0] || null }, 201);
            }

            if (path.startsWith("/api/wishlist/") && request.method === "DELETE") {
                const user = await requireUser(request, env);

                if (!user) {
                    return json({ success: false, error: "Войдите, чтобы изменять избранное" }, 401);
                }

                const appId = Number(path.split("/").pop());

                if (!Number.isSafeInteger(appId) || appId <= 0) {
                    return json({ success: false, error: "Некорректный ID игры" }, 400);
                }

                await supabaseRequest(env, "user_game_favorites", {
                    method: "DELETE",
                    query: {
                        user_id: `eq.${user.id}`,
                        steam_app_id: `eq.${appId}`
                    }
                });

                return json({ success: true });
            }

            if (path === "/api/steam/profile" && request.method === "GET") {
                const user = await requireUser(request, env);

                if (!user) {
                    return json({ success: false, error: "Войдите в аккаунт" }, 401);
                }

                const profiles = await supabaseRequest(env, "profiles", {
                    query: {
                        select: "steam_id",
                        id: `eq.${user.id}`,
                        limit: "1"
                    }
                });

                const steamId = profiles?.[0]?.steam_id || user.user_metadata?.steam_id;

                if (!steamId) {
                    return json({ success: false, error: "Steam ещё не подключён" }, 404);
                }

                const steamProfile = await getSteamProfile(steamId);

                if (steamProfile) {
                    await supabaseRequest(env, "profiles", {
                        method: "PATCH",
                        query: { id: `eq.${user.id}` },
                        body: {
                            steam_id: steamId,
                            steam_persona_name: steamProfile.persona_name || null,
                            steam_avatar_url: steamProfile.avatar_url || null
                        }
                    });
                }

                return json({ success: true, steam: steamProfile || { steam_id: steamId } });
            }

            if (path === "/api/steam/library" && request.method === "GET") {
                const user = await requireUser(request, env);

                if (!user) {
                    return json({ success: false, error: "Войдите в аккаунт" }, 401);
                }

                const profiles = await supabaseRequest(env, "profiles", {
                    query: {
                        select: "steam_id",
                        id: `eq.${user.id}`,
                        limit: "1"
                    }
                });

                const steamId = profiles?.[0]?.steam_id || user.user_metadata?.steam_id;

                if (!steamId) {
                    return json({ success: false, error: "Сначала подключите Steam" }, 404);
                }

                return json({ success: true, ...(await getSteamLibrary(steamId, env)) });
            }

            if (path === "/api/steam/recent" && request.method === "GET") {
                const user = await requireUser(request, env);

                if (!user) {
                    return json({ success: false, error: "Войдите в аккаунт" }, 401);
                }

                const profiles = await supabaseRequest(env, "profiles", {
                    query: {
                        select: "steam_id",
                        id: `eq.${user.id}`,
                        limit: "1"
                    }
                });

                const steamId = profiles?.[0]?.steam_id || user.user_metadata?.steam_id;

                if (!steamId) {
                    return json({ success: false, error: "Сначала подключите Steam" }, 404);
                }

                return json({ success: true, games: await getSteamRecent(steamId, env) });
            }

            if (path === "/api/videos" && request.method === "GET") {
                const videos = await supabaseRequest(env, "videos", {
                    query: {
                        select: "id,author_id,title,description,source_type,youtube_url,storage_key,thumbnail_key,duration_seconds,visibility,views_count,created_at",
                        visibility: "eq.public",
                        order: "created_at.desc"
                    }
                });

                const result = (videos || []).map(video => ({
                    ...video,
                    video_url: video.storage_key
                        ? getPublicVideoUrl(env, video.storage_key)
                        : null,
                    thumbnail_url: video.thumbnail_key
                        ? getPublicVideoUrl(env, video.thumbnail_key)
                        : null
                }));

                return json({
                    success: true,
                    videos: result
                });
            }

            if (path === "/api/videos/upload" && request.method === "POST") {
                const user = await requireUser(request, env);

                if (!user) {
                    return json({
                        success: false,
                        error: "Необходимо войти через Steam"
                    }, 401);
                }

                return uploadVideoFile(request, env, user);
            }


// Добавление, изменение и удаление реакции на видео
const reactionMatch = path.match(/^\/api\/videos\/([0-9a-f-]{36})\/reaction$/i);

if (reactionMatch && request.method === "POST") {
    const user = await requireUser(request, env);

    if (!user) {
        return json({
            success: false,
            error: "Войдите, чтобы оценивать видео"
        }, 401);
    }

    const videoId = reactionMatch[1];

    let body;

    try {
        body = await request.json();
    } catch {
        return json({
            success: false,
            error: "Некорректные данные запроса"
        }, 400);
    }

    const reaction = Number(body.reaction);

    if (![1, -1, 0].includes(reaction)) {
        return json({
            success: false,
            error: "Реакция должна быть 1, -1 или 0"
        }, 400);
    }

    const videos = await supabaseRequest(env, "videos", {
        query: {
            select: "id",
            id: `eq.${videoId}`,
            visibility: "eq.public",
            limit: "1"
        }
    });

    if (!videos?.length) {
        return json({
            success: false,
            error: "Видео не найдено"
        }, 404);
    }

    if (reaction === 0) {
        // Снимаем реакцию
        await supabaseRequest(env, "video_reactions", {
            method: "DELETE",
            query: {
                video_id: `eq.${videoId}`,
                user_id: `eq.${user.id}`
            }
        });
    } else {
        // Добавляем реакцию или заменяем существующую
        await supabaseRequest(env, "video_reactions", {
            method: "POST",
            query: {
                on_conflict: "video_id,user_id"
            },
            headers: {
                "Prefer": "resolution=merge-duplicates,return=representation"
            },
            body: {
                video_id: videoId,
                user_id: user.id,
                reaction
            }
        });
    }

    const reactions = await supabaseRequest(env, "video_reactions", {
        query: {
            select: "reaction",
            video_id: `eq.${videoId}`
        }
    });

    const rows = reactions || [];

    return json({
        success: true,
        user_reaction: reaction,
        likes_count: rows.filter(item => item.reaction === 1).length,
        dislikes_count: rows.filter(item => item.reaction === -1).length
    });
}

// Получение комментариев к видео
const commentsMatch = path.match(/^\/api\/videos\/([0-9a-f-]{36})\/comments$/i);

if (commentsMatch && request.method === "GET") {
    const videoId = commentsMatch[1];

    const videos = await supabaseRequest(env, "videos", {
        query: {
            select: "id",
            id: `eq.${videoId}`,
            visibility: "eq.public",
            limit: "1"
        }
    });

    if (!videos?.length) {
        return json({ success: false, error: "Видео не найдено" }, 404);
    }

    const comments = await supabaseRequest(env, "comments", {
        query: {
            select: "id,video_id,author_id,parent_id,content,created_at",
            video_id: `eq.${videoId}`,
            order: "created_at.asc"
        }
    });

    const authorIds = [...new Set((comments || []).map(item => item.author_id))];

    let profiles = [];

    if (authorIds.length) {
        profiles = await supabaseRequest(env, "profiles", {
            query: {
                select: "id,username,display_name,avatar_url",
                id: `in.(${authorIds.join(",")})`
            }
        });
    }

    const profileMap = new Map((profiles || []).map(profile => [profile.id, profile]));

    return json({
        success: true,
        comments: (comments || []).map(comment => ({
            ...comment,
            author: profileMap.get(comment.author_id) || null
        }))
    });
}

// Добавление комментария
if (commentsMatch && request.method === "POST") {
    const user = await requireUser(request, env);

    if (!user) {
        return json({ success: false, error: "Войдите, чтобы комментировать" }, 401);
    }

    const body = await request.json();
    const content = String(body.content || "").trim();

    if (!content || content.length > 2000) {
        return json({ success: false, error: "Комментарий должен содержать от 1 до 2000 символов" }, 400);
    }

    const videos = await supabaseRequest(env, "videos", {
        query: {
            select: "id",
            id: `eq.${commentsMatch[1]}`,
            visibility: "eq.public",
            limit: "1"
        }
    });

    if (!videos?.length) {
        return json({ success: false, error: "Видео не найдено" }, 404);
    }

    const rows = await supabaseRequest(env, "comments", {
        method: "POST",
        body: {
            video_id: commentsMatch[1],
            author_id: user.id,
            content
        }
    });

    return json({ success: true, comment: rows?.[0] || null }, 201);
}

// Удаление собственного комментария
const commentMatch = path.match(/^\/api\/comments\/([0-9a-f-]{36})$/i);

if (commentMatch && request.method === "DELETE") {
    const user = await requireUser(request, env);

    if (!user) {
        return json({ success: false, error: "Войдите в аккаунт" }, 401);
    }

    const existing = await supabaseRequest(env, "comments", {
        query: {
            select: "id,author_id",
            id: `eq.${commentMatch[1]}`,
            limit: "1"
        }
    });

    if (!existing?.length || existing[0].author_id !== user.id) {
        return json({ success: false, error: "Комментарий не найден или принадлежит другому пользователю" }, 403);
    }

    await supabaseRequest(env, "comments", {
        method: "DELETE",
        query: {
            id: `eq.${commentMatch[1]}`
        }
    });

    return json({ success: true });
}
            // Получение отдельного видео
            const videoMatch = path.match(/^\/api\/videos\/([0-9a-f-]{36})$/i);



            // Удаление собственного видео
            if (videoMatch && request.method === "DELETE") {
                const user = await requireUser(request, env);

                if (!user) {
                    return json({
                        success: false,
                        error: "Войдите в аккаунт, чтобы удалить видео"
                    }, 401);
                }

                const videoId = videoMatch[1];

                const videos = await supabaseRequest(env, "videos", {
                    query: {
                        select: "id,author_id,storage_key,thumbnail_key",
                        id: `eq.${videoId}`,
                        limit: "1"
                    }
                });

                const video = videos?.[0];

                if (!video) {
                    return json({
                        success: false,
                        error: "Видео не найдено"
                    }, 404);
                }

                if (video.author_id !== user.id) {
                    return json({
                        success: false,
                        error: "Вы можете удалять только собственные видео"
                    }, 403);
                }

                // Удаление файлов из Supabase Storage
                const storageKeys = [
                    video.storage_key,
                    video.thumbnail_key
                ].filter(Boolean);

                for (const key of storageKeys) {
                    const encodedKey = key
                        .split("/")
                        .map(encodeURIComponent)
                        .join("/");

                    const response = await fetch(
                        `${env.SUPABASE_URL}/storage/v1/object/nexus-videos/${encodedKey}`,
                        {
                            method: "DELETE",
                            headers: {
                                "apikey": env.SUPABASE_SERVICE_ROLE_KEY,
                                "Authorization": `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`
                            }
                        }
                    );

                    if (!response.ok) {
                        throw new Error("Не удалось удалить файл видео из хранилища");
                    }
                }

                // Удаляем реакции
                await supabaseRequest(env, "video_reactions", {
                    method: "DELETE",
                    query: {
                        video_id: `eq.${videoId}`
                    }
                });

                // Удаляем комментарии
                await supabaseRequest(env, "comments", {
                    method: "DELETE",
                    query: {
                        video_id: `eq.${videoId}`
                    }
                });

                // Удаляем запись видео
                await supabaseRequest(env, "videos", {
                    method: "DELETE",
                    query: {
                        id: `eq.${videoId}`
                    }
                });

                return json({
                    success: true,
                    message: "Видео успешно удалено"
                });
            }



            if (videoMatch && request.method === "GET") {
                const videoId = videoMatch[1];

                const videos = await supabaseRequest(env, "videos", {
                    query: {
                        select: "id,author_id,title,description,source_type,youtube_url,storage_key,thumbnail_key,duration_seconds,visibility,views_count,created_at",
                        id: `eq.${videoId}`,
                        visibility: "eq.public",
                        limit: "1"
                    }
                });

                const video = videos?.[0];

                if (!video) {
                    return json({
                        success: false,
                        error: "Видео не найдено"
                    }, 404);
                }

                const [profiles, reactions] = await Promise.all([
                    supabaseRequest(env, "profiles", {
                        query: {
                            select: "id,username,display_name,avatar_url",
                            id: `eq.${video.author_id}`,
                            limit: "1"
                        }
                    }),
                    supabaseRequest(env, "video_reactions", {
                        query: {
                            select: "user_id,reaction",
                            video_id: `eq.${videoId}`
                        }
                    })
                ]);

                // Получаем авторизованного пользователя
                const user = await requireUser(request, env);

                const reactionRows = reactions || [];

                const likes = reactionRows.filter(
                    item => item.reaction === 1
                ).length;

                const dislikes = reactionRows.filter(
                    item => item.reaction === -1
                ).length;

                const currentReaction = user
                    ? reactionRows.find(
                        item => item.user_id === user.id
                    )?.reaction || 0
                    : 0;

                return json({
                    success: true,
                    video: {
                        ...video,

                        // Проверяем, является ли пользователь автором
                        is_owner: user?.id === video.author_id,

                        video_url: video.storage_key
                            ? getPublicVideoUrl(env, video.storage_key)
                            : null,

                        thumbnail_url: video.thumbnail_key
                            ? getPublicVideoUrl(env, video.thumbnail_key)
                            : null,

                        author: profiles?.[0] || null,

                        likes_count: likes,
                        dislikes_count: dislikes,
                        user_reaction: currentReaction
                    }
                });
            }


            if (path === "/api/products" && request.method === "GET") {
                const products = await supabaseRequest(env, "products", {
                    query: {
                        select: "id,name,slug,description,price,stock_quantity,image_key,category_id",
                        is_active: "eq.true",
                        order: "created_at.desc"
                    }
                });

                return json({ success: true, products });
            }

            if (path === "/api/orders" && request.method === "POST") {
    const user = await requireUser(request, env);

    if (!user) {
        return json({
            success: false,
            error: "Войдите в аккаунт, чтобы оформить заказ"
        }, 401);
    }

    let body;

    try {
        body = await request.json();
    } catch {
        return json({
            success: false,
            error: "Некорректные данные заказа"
        }, 400);
    }

    if (!Array.isArray(body.items) || body.items.length === 0 || body.items.length > 50) {
        return json({
            success: false,
            error: "Корзина пуста или содержит слишком много товаров"
        }, 400);
    }

    // Проверяем товары и объединяем повторяющиеся позиции
    const quantities = new Map();

    for (const item of body.items) {
        const productId = String(item.product_id || "");
        const quantity = Number(item.quantity);

        if (
            !/^[0-9a-f-]{36}$/i.test(productId) ||
            !Number.isSafeInteger(quantity) ||
            quantity < 1 ||
            quantity > 99
        ) {
            return json({
                success: false,
                error: "Некорректный товар или количество"
            }, 400);
        }

        quantities.set(
            productId,
            (quantities.get(productId) || 0) + quantity
        );
    }

    const productIds = [...quantities.keys()];

    // Получаем актуальные цены и остатки из базы
    const products = await supabaseRequest(env, "products", {
        query: {
            select: "id,name,price,stock_quantity",
            id: `in.(${productIds.join(",")})`,
            is_active: "eq.true"
        }
    });

    if (!products || products.length !== productIds.length) {
        return json({
            success: false,
            error: "Некоторые товары больше недоступны"
        }, 400);
    }

    let total = 0;
    const orderItems = [];

    for (const product of products) {
        const quantity = quantities.get(product.id);
        const price = Number(product.price);
        const stock = Number(product.stock_quantity);

        if (!Number.isFinite(price) || price < 0) {
            return json({
                success: false,
                error: `Некорректная цена товара: ${product.name}`
            }, 400);
        }

        if (!Number.isInteger(stock) || stock < quantity) {
            return json({
                success: false,
                error: `Недостаточно товара на складе: ${product.name}`
            }, 400);
        }

        const lineTotal = Math.round(price * quantity * 100) / 100;

        total += lineTotal;

        orderItems.push({
            product_id: product.id,
            product_name: product.name,
            unit_price: price,
            quantity,
            line_total: lineTotal
        });
    }

    total = Math.round(total * 100) / 100;

    // Создаём заказ
    const orders = await supabaseRequest(env, "orders", {
        method: "POST",
        body: {
            user_id: user.id,
            status: "created",
            total_amount: total
        }
    });

    const order = orders?.[0];

    if (!order) {
        throw new Error("Не удалось создать заказ");
    }

    try {
        // Добавляем позиции заказа
        const savedItems = await supabaseRequest(env, "order_items", {
            method: "POST",
            body: orderItems.map(item => ({
                ...item,
                order_id: order.id
            }))
        });

        if (!savedItems || savedItems.length !== orderItems.length) {
            throw new Error("Не удалось сохранить товары заказа");
        }

        // Уменьшаем остатки товаров
        for (const product of products) {
            const quantity = quantities.get(product.id);

            const updated = await supabaseRequest(env, "products", {
                method: "PATCH",
                query: {
                    id: `eq.${product.id}`,
                    stock_quantity: `gte.${quantity}`
                },
                body: {
                    stock_quantity: Number(product.stock_quantity) - quantity
                }
            });

            if (!updated?.length) {
                throw new Error(`Не удалось обновить остаток товара: ${product.name}`);
            }
        }

    } catch (error) {
        // Удаляем незавершённый заказ
        await supabaseRequest(env, "order_items", {
            method: "DELETE",
            query: { order_id: `eq.${order.id}` }
        }).catch(() => {});

        await supabaseRequest(env, "orders", {
            method: "DELETE",
            query: { id: `eq.${order.id}` }
        }).catch(() => {});

        throw error;
    }

    return json({
        success: true,
        message: "Заказ успешно оформлен",
        order: {
            id: order.id,
            status: order.status,
            total_amount: total,
            items: orderItems
        }
    }, 201);
}

        } catch (error) {
            return json({
                success: false,
                error: error.message || "Внутренняя ошибка сервера"
            }, 500);
        }
    }
};