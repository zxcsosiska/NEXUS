
(() => {
    "use strict";

    const API = window.NexusAPI;
    const $ = selector => document.querySelector(selector);

    const videoId = new URLSearchParams(window.location.search).get("id");

    let currentVideo = null;
    let currentReaction = 0;
    let comments = [];

    function escapeHTML(value) {
        return String(value ?? "").replace(/[&<>"']/g, char => ({
            "&": "&amp;",
            "<": "&lt;",
            ">": "&gt;",
            '"': "&quot;",
            "'": "&#039;"
        })[char]);
    }

    function hasSession() {
        return Boolean(localStorage.getItem("nexus_access_token"));
    }

    function showMessage(message) {
        alert(message);
    }

    function formatDate(value) {
        if (!value) return "";

        const date = new Date(value);

        if (Number.isNaN(date.getTime())) return "";

        return date.toLocaleDateString("ru-RU", {
            day: "numeric",
            month: "long",
            year: "numeric"
        });
    }

    function setText(selector, value) {
        const element = $(selector);

        if (element) {
            element.textContent = value ?? "";
        }
    }

    function renderPlayer(video) {
        const wrapper = $("#videoPlayerWrapper");

        if (!wrapper) return;

        if (video.source_type === "file" && video.video_url) {
            const url = new URL(video.video_url, window.location.href);

            if (!["http:", "https:"].includes(url.protocol)) {
                wrapper.textContent = "Некорректная ссылка на видео.";
                return;
            }

            wrapper.innerHTML = `
                <video
                    class="video-player"
                    controls
                    playsinline
                    preload="metadata"
                >
                    <source src="${escapeHTML(url.href)}">
                    Ваш браузер не поддерживает воспроизведение видео.
                </video>
            `;

            return;
        }

        const youtubeId = String(video.youtube_url || "").match(
            /(?:youtu\.be\/|youtube\.com\/(?:watch\?v=|embed\/|shorts\/))([\w-]{11})/
        )?.[1];

        if (youtubeId) {
            wrapper.innerHTML = `
                <iframe
                    class="video-player"
                    src="https://www.youtube-nocookie.com/embed/${youtubeId}"
                    title="${escapeHTML(video.title)}"
                    allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
                    allowfullscreen
                ></iframe>
            `;
            return;
        }

        wrapper.textContent = "Не удалось загрузить видео.";
    }

    function renderDeleteButton(video) {
        let button = $("#deleteVideoButton");

        if (!video.is_owner) {
            button?.remove();
            return;
        }

        if (!button) {
            button = document.createElement("button");

            button.id = "deleteVideoButton";
            button.type = "button";
            button.className = "delete-video-button";
            button.textContent = "Удалить видео";

            button.addEventListener("click", deleteCurrentVideo);

            const title = $("#videoTitle");

            if (title) {
                title.insertAdjacentElement("afterend", button);
            }
        }

        button.style.display = "inline-block";
    }

    function renderVideo(video) {
        currentVideo = video;
        currentReaction = Number(video.user_reaction || 0);

        renderPlayer(video);

        setText("#videoTitle", video.title);

        setText(
            "#videoAuthorName",
            video.author?.display_name ||
            video.author?.username ||
            "Пользователь NEXUS"
        );

        setText("#videoViews", `${video.views_count || 0} просмотров`);
        setText("#videoDate", formatDate(video.created_at));
        setText("#videoDescription", video.description || "Описание отсутствует.");

        const avatar = $("#videoAuthorAvatar");

        if (avatar) {
            if (video.author?.avatar_url) {
                avatar.src = video.author.avatar_url;
                avatar.style.display = "";
            } else {
                avatar.style.display = "none";
            }
        }

        updateReactionButtons(video);
        renderDeleteButton(video);
    }

    function updateReactionButtons(video) {
        setText("#likeCount", video.likes_count || 0);
        setText("#dislikeCount", video.dislikes_count || 0);

        const likeButton = $("#likeVideoButton");
        const dislikeButton = $("#dislikeVideoButton");

        if (likeButton) {
            likeButton.classList.toggle("active", currentReaction === 1);
        }

        if (dislikeButton) {
            dislikeButton.classList.toggle("active", currentReaction === -1);
        }
    }

    async function handleReaction(reaction) {
        if (!hasSession()) {
            showMessage("Войдите через Steam, чтобы оценивать видео.");
            return;
        }

        if (!currentVideo) return;

        const newReaction = currentReaction === reaction ? 0 : reaction;

        try {
            const result = await API.reactToVideo(videoId, newReaction);

            currentReaction = Number(result.user_reaction || 0);

            currentVideo.likes_count = result.likes_count;
            currentVideo.dislikes_count = result.dislikes_count;
            currentVideo.user_reaction = currentReaction;

            updateReactionButtons(currentVideo);
        } catch (error) {
            showMessage(error.message || "Не удалось сохранить реакцию.");
        }
    }

    function renderComments() {
        const container = $("#commentsList");

        if (!container) return;

        if (!comments.length) {
            container.innerHTML = `
                <p class="empty-state">Пока нет комментариев. Будьте первым!</p>
            `;
            return;
        }

        container.innerHTML = comments.map(comment => {
            const author = comment.author || {};

            const authorName =
                author.display_name ||
                author.username ||
                "Пользователь";

            return `
                <article class="comment-item">
                    <div class="comment-author">
                        <strong>${escapeHTML(authorName)}</strong>
                        <span>${escapeHTML(formatDate(comment.created_at))}</span>
                    </div>

                    <p class="comment-content">${escapeHTML(comment.content)}</p>
                </article>
            `;
        }).join("");
    }

    async function loadComments() {
        try {
            const result = await API.getVideoComments(videoId);

            comments = result.comments || [];

            renderComments();
        } catch (error) {
            const container = $("#commentsList");

            if (container) {
                container.textContent = "Не удалось загрузить комментарии.";
            }

            console.error("Ошибка загрузки комментариев:", error);
        }
    }

    async function submitComment(event) {
        event.preventDefault();

        if (!hasSession()) {
            showMessage("Войдите через Steam, чтобы оставлять комментарии.");
            return;
        }

        const input = $("#commentInput");
        const button = $("#commentForm button[type='submit']");

        if (!input) return;

        const content = input.value.trim();

        if (!content) {
            showMessage("Введите текст комментария.");
            return;
        }

        if (content.length > 2000) {
            showMessage("Комментарий не должен превышать 2000 символов.");
            return;
        }

        if (button) button.disabled = true;

        try {
            await API.createVideoComment(videoId, content);

            input.value = "";

            await loadComments();
        } catch (error) {
            showMessage(error.message || "Не удалось отправить комментарий.");
        } finally {
            if (button) button.disabled = false;
        }
    }

    async function deleteCurrentVideo() {
        if (!currentVideo || !currentVideo.is_owner) {
            showMessage("Вы можете удалять только собственные видео.");
            return;
        }

        const confirmed = confirm(
            `Вы действительно хотите удалить видео «${currentVideo.title}»?\n\nВидео, комментарии и реакции будут удалены без возможности восстановления.`
        );

        if (!confirmed) return;

        const button = $("#deleteVideoButton");

        if (button) {
            button.disabled = true;
            button.textContent = "Удаление...";
        }

        try {
            await API.deleteVideo(videoId);

            alert("Видео успешно удалено!");

            window.location.href = "index.html#videos";
        } catch (error) {
            showMessage(error.message || "Не удалось удалить видео.");

            if (button) {
                button.disabled = false;
                button.textContent = "Удалить видео";
            }
        }
    }

    function setupEvents() {
        $("#likeVideoButton")?.addEventListener("click", () => {
            handleReaction(1);
        });

        $("#dislikeVideoButton")?.addEventListener("click", () => {
            handleReaction(-1);
        });

        $("#commentForm")?.addEventListener("submit", submitComment);

        $("#backToVideos")?.addEventListener("click", () => {
            window.location.href = "index.html#videos";
        });
    }

    async function init() {
        if (!API) {
            showMessage("Ошибка: NexusAPI не подключён.");
            return;
        }

        if (!videoId) {
            showMessage("Не указан идентификатор видео.");
            return;
        }

        setupEvents();

        try {
            const result = await API.getVideo(videoId);

            if (!result.video) {
                throw new Error("Видео не найдено.");
            }

            renderVideo(result.video);

            await loadComments();
        } catch (error) {
            const wrapper = $("#videoPlayerWrapper");

            if (wrapper) {
                wrapper.textContent = "Не удалось загрузить видео.";
            }

            setText("#videoTitle", "Ошибка загрузки");

            console.error("Ошибка загрузки видео:", error);
        }
    }

    document.addEventListener("DOMContentLoaded", init);
})();
