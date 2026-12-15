"use strict";

globalThis.SharedUtils = (() => {
    const PREF_KEY = "rps_arena_user_prefs_v1";
    const HEX_COLOR_RE = /^#[0-9a-fA-F]{3,8}$/;
    let toastTimer = null;

    function detectDeviceProfile() {
        const ua = (navigator.userAgent || "").toLowerCase();
        const isMobile = /android|iphone|ipad|ipod|mobile|tablet/.test(ua) ||
            (typeof window.matchMedia === "function" && window.matchMedia("(pointer: coarse)").matches);
        const cores = Number.isFinite(navigator.hardwareConcurrency) ? navigator.hardwareConcurrency : 4;
        const mem = Number.isFinite(navigator.deviceMemory) ? navigator.deviceMemory : 4;
        const isLowEnd = cores <= 4 || mem <= 4 || (isMobile && cores <= 6);
        return { isMobile, isLowEnd, defaultFps: isLowEnd ? 30 : 60 };
    }

    function normalizeFpsTier(fps) {
        const n = Number(fps);
        if (!Number.isFinite(n)) return 60;
        if (n <= 40) return 30;
        if (n <= 52) return 45;
        return 60;
    }

    function restartCssClass(el, className) {
        if (!el) return;
        el.classList.remove(className);
        void el.offsetWidth;
        el.classList.add(className);
    }

    function cancelCssAnim(el, className) {
        if (!el) return;
        el.classList.remove(className);
        el.style.animation = "none";
        void el.offsetWidth;
        el.style.animation = "";
    }

    function loadUserPrefs(defaults = {}) {
        const base = Object.assign({ bgm: 1.0, sfx: 1.0, muted: false, vfx: true, fps: 60 }, defaults);
        try {
            const raw = localStorage.getItem(PREF_KEY);
            if (!raw) return base;
            const parsed = JSON.parse(raw);
            if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return base;
            return {
                bgm: Number.isFinite(parsed.bgm) ? Math.min(1, Math.max(0, parsed.bgm)) : base.bgm,
                sfx: Number.isFinite(parsed.sfx) ? Math.min(1, Math.max(0, parsed.sfx)) : base.sfx,
                muted: typeof parsed.muted === "boolean" ? parsed.muted : base.muted,
                vfx: typeof parsed.vfx === "boolean" ? parsed.vfx : base.vfx,
                fps: Number.isFinite(parsed.fps) ? normalizeFpsTier(parsed.fps) : base.fps
            };
        } catch (_) {
            return base;
        }
    }

    function saveUserPrefs(prefs) {
        try {
            localStorage.setItem(PREF_KEY, JSON.stringify(prefs));
        } catch (_) {}
    }

    function showToast(toastEl, msg, durationMs = 2400) {
        if (!toastEl) return;
        toastEl.textContent = String(msg ?? "");
        toastEl.hidden = false;
        if (toastTimer !== null) clearTimeout(toastTimer);
        toastTimer = setTimeout(() => {
            toastEl.hidden = true;
            toastTimer = null;
        }, durationMs);
    }

    function showScreen(targetId, screenClass = "screen") {
        const screens = document.querySelectorAll(`.${screenClass}`);
        screens.forEach(s => {
            const isTarget = s.id === targetId;
            s.classList.toggle("active", isTarget);
            s.hidden = !isTarget;
        });
    }

    function isValidHexColor(val) {
        return typeof val === "string" && HEX_COLOR_RE.test(val.trim());
    }

    function createSeededRng(seedStr) {
        let h = 2166136261 >>> 0;
        const s = String(seedStr || "default");
        for (let i = 0; i < s.length; ++i) {
            h ^= s.charCodeAt(i);
            h = Math.imul(h, 16777619) >>> 0;
        }
        let state = h || 0x9E3779B9;
        return () => {
            state ^= state << 13;
            state ^= state >>> 17;
            state ^= state << 5;
            state >>>= 0;
            return (state & 0x00FFFFFF) / 16777216.0;
        };
    }

    function setText(el, val) {
        if (el) el.textContent = String(val ?? "");
    }

    function addClass(el, ...cls) {
        if (el) el.classList.add(...cls);
    }

    function removeClass(el, ...cls) {
        if (el) el.classList.remove(...cls);
    }

    function setDisplay(el, val) {
        if (el) el.style.display = val;
    }

    return {
        detectDeviceProfile,
        normalizeFpsTier,
        restartCssClass,
        cancelCssAnim,
        loadUserPrefs,
        saveUserPrefs,
        showToast,
        showScreen,
        isValidHexColor,
        createSeededRng,
        setText,
        addClass,
        removeClass,
        setDisplay
    };
})();
