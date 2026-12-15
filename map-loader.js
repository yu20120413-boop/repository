"use strict";

globalThis.MapLoader = (() => {
    const SCRIPT_BASE = (document.currentScript && document.currentScript.src) || window.location.href;
    const PARTICLES_CFG_URL = new URL("../../effect/dynamic/particles/particles-config.json", SCRIPT_BASE).href;
    const EXPLOSIONS_CFG_URL = new URL("../../effect/dynamic/explosions/explosions-config.json", SCRIPT_BASE).href;
    const FETCH_TIMEOUT_MS = 3000;
    const FORBIDDEN_KEYS = new Set(["__proto__", "constructor", "prototype"]);
    const HEX_RE = /^#[0-9a-fA-F]{3,8}$/;

    const DEFAULT_PALETTE = Object.freeze({
        0: "#38BDF8",
        1: "#A855F7",
        2: "#FACC15",
        3: "#EF4444",
        4: "#22C55E"
    });

    const DEFAULT_PARTICLE_CONFIG = Object.freeze({
        ambientCount: 48,
        maxPoolSize: 512
    });

    const DEFAULT_EXPLOSION_PRESETS = Object.freeze({
        attack: Object.freeze({ count: 18, colorType: 3, shake: false }),
        overloaded: Object.freeze({ count: 36, colorType: 2, shake: true }),
        energy: Object.freeze({ count: 24, colorType: 0, shake: false }),
        quantum: Object.freeze({ count: 32, colorType: 1, shake: false })
    });

    function createCleanPalette() {
        const pal = Object.create(null);
        for (let i = 0; i <= 4; ++i) {
            pal[i] = DEFAULT_PALETTE[i];
        }
        return pal;
    }

    function createCleanPresets() {
        const presets = Object.create(null);
        Object.keys(DEFAULT_EXPLOSION_PRESETS).forEach(key => {
            presets[key] = Object.assign({}, DEFAULT_EXPLOSION_PRESETS[key]);
        });
        return presets;
    }

    const particlePalette = createCleanPalette();
    const particleConfig = Object.assign({}, DEFAULT_PARTICLE_CONFIG);
    const explosionPresets = createCleanPresets();
    let loadPromise = null;

    function sanitizeExplosionPreset(raw, fallback) {
        const base = fallback || { count: 20, colorType: 0, shake: false };
        if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
            return Object.assign({}, base);
        }
        const count = Number.isFinite(raw.count) ? Math.max(1, Math.min(256, Math.round(raw.count))) : base.count;
        const colorType = Number.isFinite(raw.colorType) ? Math.max(0, Math.min(4, Math.round(raw.colorType))) : base.colorType;
        const shake = typeof raw.shake === "boolean" ? raw.shake : base.shake;
        return { count, colorType, shake };
    }

    function fetchWithTimeout(url, timeoutMs) {
        const controller = typeof AbortController === "function" ? new AbortController() : null;
        const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
        return fetch(url, controller ? { signal: controller.signal } : undefined)
            .catch(() => null)
            .finally(() => {
                if (timer !== null) clearTimeout(timer);
            });
    }

    async function loadResources() {
        if (typeof fetch !== "function" || window.location.protocol === "file:") return;
        if (loadPromise) return loadPromise;

        loadPromise = (async () => {
            const [pRes, eRes] = await Promise.all([
                fetchWithTimeout(PARTICLES_CFG_URL, FETCH_TIMEOUT_MS),
                fetchWithTimeout(EXPLOSIONS_CFG_URL, FETCH_TIMEOUT_MS)
            ]);

            if (pRes && pRes.ok) {
                try {
                    const pCfg = await pRes.json();
                    if (pCfg && typeof pCfg === "object" && !Array.isArray(pCfg)) {
                        if (pCfg.palette && typeof pCfg.palette === "object" && !Array.isArray(pCfg.palette)) {
                            for (let i = 0; i <= 4; ++i) {
                                const k = String(i);
                                if (Object.hasOwn(pCfg.palette, k)) {
                                    const color = pCfg.palette[k];
                                    if (typeof color === "string" && HEX_RE.test(color.trim())) {
                                        particlePalette[i] = color.trim();
                                    }
                                }
                            }
                        }
                        if (Number.isFinite(pCfg.ambientCount)) {
                            particleConfig.ambientCount = Math.max(0, Math.min(512, Math.round(pCfg.ambientCount)));
                        }
                        if (Number.isFinite(pCfg.maxPoolSize)) {
                            particleConfig.maxPoolSize = Math.max(32, Math.min(4096, Math.round(pCfg.maxPoolSize)));
                        }
                    }
                } catch (err) {
                    console.warn("[MapLoader] 解析粒子設定失敗，使用預設值：", err);
                }
            }

            if (eRes && eRes.ok) {
                try {
                    const eCfg = await eRes.json();
                    if (eCfg && typeof eCfg === "object" && !Array.isArray(eCfg)) {
                        Object.keys(eCfg).forEach(key => {
                            if (FORBIDDEN_KEYS.has(key)) return;
                            const fallback = Object.hasOwn(DEFAULT_EXPLOSION_PRESETS, key) ? DEFAULT_EXPLOSION_PRESETS[key] : undefined;
                            explosionPresets[key] = sanitizeExplosionPreset(eCfg[key], fallback);
                        });
                    }
                } catch (err) {
                    console.warn("[MapLoader] 解析爆破設定失敗，使用預設值：", err);
                }
            }
        })();

        return loadPromise;
    }

    return {
        loadResources,
        getPalette: () => particlePalette,
        getParticleConfig: () => particleConfig,
        getExplosionPresets: () => explosionPresets
    };
})();
