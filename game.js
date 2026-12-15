"use strict";

const CONFIG = Object.freeze({
    FIREBASE_URL: "https://rps-webgame-default-rtdb.asia-southeast1.firebasedatabase.app",
    MIN_WINS: 5, MAX_WINS: 100, DEFAULT_WINS: 5, MAX_STAT_VALUE: 60,
    EQUIPS_PER_PREFIX: 24, TOTAL_CHARS: 60, TOTAL_EQUIPS: 384,
    ROOM_CODE_LEN: 4, ROOM_CODE_MIN: 1000, ROOM_CODE_RANGE: 9000,
    MAX_BATTLE_LOGS: 80, NETWORK_TIMEOUT_MS: 4000,
    COUNTDOWN_SECONDS: 3, COUNTDOWN_STEP_MS: 780, VFX_DURATION_MS: 840,
    ROUND_RESET_DELAY_MS: 1050, GAME_END_DELAY_MS: 1150,
    EQUIP_FLOAT_DELAY_MS: 220, FLOAT_TEXT_LIFE_MS: 780, TOAST_DURATION_MS: 3200,
    COLORS: Object.freeze({
        PRIMARY: "#38BDF8", SECONDARY: "#A855F7", GOLD: "#FACC15",
        SUCCESS: "#22C55E", DANGER: "#EF4444", TEXT: "#FFFFFF"
    })
});

const MOVES_LIST = Object.freeze(["剪刀", "石頭", "布"]);
const MOVE_TO_IDX = Object.freeze({ "剪刀": 0, "石頭": 1, "布": 2 });
const CHOICE_SVG_KEYS = Object.freeze({ "剪刀": "scissors", "石頭": "rock", "布": "paper" });
const EFFECT_CODE_MAP = Object.freeze({
    0: "none",
    1: "attack",
    2: "overloaded",
    3: "energy",
    4: "quantum_p1",
    5: "quantum_p2",
    6: "quantum_clash"
});

const CENTERED_SVG_OVERRIDES = Object.freeze({
    rock: `<g fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" data-vb="64"><polygon points="10,38 10,24 22,10 42,10 54,22 54,38 44,54 20,54" fill="currentColor" fill-opacity="0.22" stroke-width="4"/><polyline points="22,10 28,26 10,38" stroke-width="2.8"/><polyline points="42,10 38,24 54,22" stroke-width="2.8"/><polyline points="28,26 38,24" stroke-width="2.8"/><polyline points="28,26 34,42 20,54" stroke-width="2.8"/><polyline points="38,24 46,38 54,38" stroke-width="2.8"/><polyline points="34,42 46,38 44,54" stroke-width="2.8"/><polygon points="22,10 42,10 38,24 28,26" fill="currentColor" fill-opacity="0.38"/><polygon points="34,42 46,38 44,54 20,54" fill="currentColor" fill-opacity="0.48"/></g>`,
    paper: `<g fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" data-vb="64"><path d="M12,18 C24,12 40,22 52,16 C50,32 53,44 48,52 C36,46 22,52 14,48 C18,36 11,28 12,18 Z" fill="currentColor" fill-opacity="0.24" stroke-width="3.5"/><path d="M25,15 C30,28 27,38 22,49" stroke-width="2.6" opacity="0.85"/><path d="M39,19 C44,30 41,40 36,48" stroke-width="2.6" opacity="0.85"/><path d="M16,22 C25,18 36,25 48,20 C46,32 49,41 44,48 C34,43 23,49 17,44 C19,34 14,28 16,22" stroke-width="1.8" stroke-dasharray="3 3" opacity="0.65"/><polygon points="12,18 20,24 16,13" fill="currentColor" fill-opacity="0.5" stroke-width="2"/></g>`,
    ring: `<g stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" fill="none"><circle cx="12" cy="14" r="6"/><polygon points="12,4 16,8 8,8"/></g>`,
    trophy: `<g fill="none" data-vb="64"><path d="M18,11 h28 v16 c0,8 -6,14 -14,14 s-14,-6 -14,-14 V11 z" fill="rgba(250,204,21,0.22)" stroke="var(--gold)" stroke-width="3.5"/><path d="M18,15 H10 v8 c0,5 4,8 8,8 M46,15 h8 v8 c0,5 -4,8 -8,8" stroke="var(--gold)" stroke-width="3.5"/><path d="M32,41 v12 M20,53 h24" stroke="var(--gold)" stroke-width="4" stroke-linecap="round"/></g>`,
    defeatSkull: `<g fill="none" data-vb="64"><polygon points="32,10 58,54 6,54" fill="rgba(239,68,68,0.2)" stroke="var(--danger)" stroke-width="3.5" stroke-linejoin="round"/><line x1="32" y1="25" x2="32" y2="39" stroke="var(--danger)" stroke-width="4" stroke-linecap="round"/><circle cx="32" cy="46" r="2.5" fill="var(--danger)"/></g>`
});

let db = null;
let firebaseLoadPromise = null;

function reportClientError(scope, err) {
    try {
        console.warn(`[TacticalHUD][${scope}]`, err && err.message ? err.message : err);
    } catch (_) {}
}

const animTokens = new WeakMap();
function cancelCssAnim(el) {
    if (!el) return;
    animTokens.set(el, (animTokens.get(el) || 0) + 1);
}
function restartCssClass(el, className) {
    if (!el || !className) return;
    const token = (animTokens.get(el) || 0) + 1;
    animTokens.set(el, token);
    el.classList.remove(className);
    requestAnimationFrame(() => {
        if (animTokens.get(el) !== token || !el.isConnected) return;
        requestAnimationFrame(() => {
            if (animTokens.get(el) !== token || !el.isConnected) return;
            el.classList.add(className);
        });
    });
}

function loadExternalScript(src, timeoutMs = 12000) {
    return new Promise((resolve, reject) => {
        const s = document.createElement("script");
        s.src = src;
        s.async = true;
        s.crossOrigin = "anonymous";
        s.referrerPolicy = "no-referrer";
        let settled = false;
        const timer = setTimeout(() => {
            if (settled) return;
            settled = true;
            s.remove();
            reject(new Error(`載入腳本逾時: ${src}`));
        }, timeoutMs);
        s.onload = () => {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            resolve();
        };
        s.onerror = () => {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            s.remove();
            reject(new Error(`無法載入腳本: ${src}`));
        };
        document.head.appendChild(s);
    });
}

async function ensureFirebaseLoaded() {
    if (db) return db;
    if (!firebaseLoadPromise) {
        firebaseLoadPromise = (async () => {
            try {
                if (typeof firebase === "undefined") {
                    await loadExternalScript("https://www.gstatic.com/firebasejs/8.10.0/firebase-app.js");
                    await loadExternalScript("https://www.gstatic.com/firebasejs/8.10.0/firebase-database.js");
                }
                if (typeof firebase !== "undefined") {
                    if (!firebase.apps.length) {
                        firebase.initializeApp({ databaseURL: CONFIG.FIREBASE_URL });
                    }
                    db = firebase.database();
                }
            } catch (err) {
                console.warn("[Firebase] 連線模組初始化受瀏覽器隱私防護或網路限制：", err);
                db = null;
                firebaseLoadPromise = null;
            }
            if (!db) firebaseLoadPromise = null;
            return db;
        })();
    }
    return firebaseLoadPromise;
}

let gameState = createInitialState("未知指揮官", { hasChar: true, hasEquip: true, isHighAi: true });

function createInitialState(playerName, customConfig) {
    return {
        gameMode: "pve",
        playerName,
        opponentName: "神經網路 AI",
        targetWins: CONFIG.DEFAULT_WINS,
        customConfig,
        tempSelectedCharId: null,
        tempSelectedPrefixIndex: null,
        tempSelectedEquipId: null,
        playerChar: null,
        playerEq: null,
        compChar: null,
        compEq: null,
        pScore: 0,
        cScore: 0,
        pCombo: 0,
        cCombo: 0,
        bestPlayerStreak: 0,
        aiStance: 0,
        roundNum: 1,
        lastProcessedRound: 0,
        isCalculatingRound: false,
        historyMoves: [],
        lastRoundTime: performance.now(),
        rhythmEma: 0.5,
        settings: { bgmVol: 1.0, sfxVol: 1.0, vfxEnabled: true, targetFps: 45 },
        roomCode: null,
        isHost: false,
        isGameOver: false,
        isBusy: false,
        isConnecting: false
    };
}

const DOM = {};
function cacheDomElements() {
    const ids = [
        "svg-sprite", "bg-particles", "game-container", "fx-flash-layer", "scifi-vfx-stage",
        "hud-toast", "hud-toast-text", "room-code-input", "display-room-code", "room-status-text",
        "btn-create-room", "btn-join-room", "btn-start-room-game", "custom-setting-title", "custom-target-wins", "win-error-msg", "pve-settings-container",
        "char-screen-title", "char-list", "btn-next-char", "prefix-screen-title", "equip-prefix-list",
        "btn-next-prefix", "equip-detail-title", "equip-detail-list", "btn-next-equip",
        "countdown-ring", "countdown-number", "countdown-tip", "p-name-display", "p-class-eq", "p-score",
        "p-progress-bar", "c-name-display", "c-class-eq", "c-score", "c-progress-bar", "target-win-display",
        "battle-arena", "p-wrapper", "p-aura", "p-action", "p-action-use", "arena-flare", "c-wrapper",
        "c-aura", "c-action", "c-action-use", "pvp-waiting-msg", "action-buttons-container", "battle-log",
        "result-icon-box", "result-icon-use", "result-title", "result-desc", "btn-rematch"
    ];
    ids.forEach(id => { DOM[id] = document.getElementById(id); });
    DOM.screens = Array.from(document.querySelectorAll(".screen"));
    DOM.actionButtons = Array.from(document.querySelectorAll(".btn-action"));
}

const activeTimeouts = new Set();
let countdownRafId = null;
let toastTimeoutId = null;
let vfxCleanupTimer = null;
let connectAttemptSeq = 0;

function registerTimeout(fn, delay) {
    const id = setTimeout(() => { activeTimeouts.delete(id); fn(); }, delay);
    activeTimeouts.add(id);
    return id;
}
function clearAllTimers() {
    activeTimeouts.forEach(id => clearTimeout(id));
    activeTimeouts.clear();
    if (countdownRafId !== null) { cancelAnimationFrame(countdownRafId); countdownRafId = null; }
    if (vfxCleanupTimer !== null) { clearTimeout(vfxCleanupTimer); vfxCleanupTimer = null; }
}
const escapeHtml = (typeof UIManager !== "undefined" && typeof UIManager.escapeHtml === "function")
    ? UIManager.escapeHtml
    : (str => String(str ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])));
let logScrollRafId = null;
let prefsSaveTimerId = null;
let isConfirmingMatch = false;
let isSubmittingSetup = false;
let wasDisconnectedOnPageHide = false;
function scheduleSaveUserPrefs(delayMs = 200) {
    if (prefsSaveTimerId !== null) clearTimeout(prefsSaveTimerId);
    prefsSaveTimerId = setTimeout(() => {
        prefsSaveTimerId = null;
        saveUserPrefs();
    }, delayMs);
}
const PREFS_STORAGE_KEY = "tactical_rps_prefs_v1";

function saveUserPrefs() {
    try {
        localStorage.setItem(PREFS_STORAGE_KEY, JSON.stringify({
            playerName: gameState.playerName,
            settings: gameState.settings
        }));
    } catch (_) {}
}

function detectDeviceProfile() {
    const prefersReduced = !!(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
    const isCoarsePointer = !!(window.matchMedia && window.matchMedia("(pointer: coarse)").matches);
    const isSmallScreen = window.innerWidth <= 768;
    const cores = Number(navigator.hardwareConcurrency) || 4;
    const mem = Number(navigator.deviceMemory) || 0;
    const isLow = prefersReduced || (isCoarsePointer && isSmallScreen) || cores <= 4 || (mem > 0 && mem <= 4);
    const isHigh = !isLow && !isCoarsePointer && cores >= 8 && (mem === 0 || mem >= 8);
    if (isLow) {
        return { tier: "low", vfxEnabled: false, targetFps: 30, maxDpr: 1, starCount: 24 };
    }
    if (isHigh) {
        return { tier: "high", vfxEnabled: true, targetFps: 60, maxDpr: 2, starCount: 48 };
    }
    return { tier: "mid", vfxEnabled: true, targetFps: 45, maxDpr: 1.5, starCount: 36 };
}
const DEVICE_PROFILE = detectDeviceProfile();
const FPS_TIERS = Object.freeze([30, 45, 60]);
function normalizeFpsTier(val) {
    const n = Number(val);
    if (!Number.isFinite(n)) return 45;
    if (n <= 37) return 30;
    if (n >= 53) return 60;
    return 45;
}

function syncVfxSwitchUI() {
    const sw = document.getElementById("setting-vfx-switch");
    if (sw) {
        const isHigh = !!gameState.settings.vfxEnabled;
        sw.classList.toggle("active", isHigh);
        sw.setAttribute("aria-checked", String(isHigh));
    }
}

function applyVfxMode() {
    const isHigh = !!gameState.settings.vfxEnabled;
    document.body.classList.toggle("vfx-high", isHigh);
    document.body.classList.toggle("vfx-standard", !isHigh);
    syncVfxSwitchUI();
    if (isHigh) {
        WasmRenderer.start();
    } else {
        if (vfxCleanupTimer !== null) { clearTimeout(vfxCleanupTimer); vfxCleanupTimer = null; }
        WasmRenderer.stop();
        if (DOM["scifi-vfx-stage"]) { cancelCssAnim(DOM["scifi-vfx-stage"]); DOM["scifi-vfx-stage"].classList.remove(...VFX_STAGE_MODES); }
        if (DOM["arena-flare"]) { cancelCssAnim(DOM["arena-flare"]); DOM["arena-flare"].classList.remove("flare-active"); }
        if (DOM["fx-flash-layer"]) { cancelCssAnim(DOM["fx-flash-layer"]); DOM["fx-flash-layer"].classList.remove(...FLASH_LAYER_CLASSES); }
        if (DOM["game-container"]) { cancelCssAnim(DOM["game-container"]); DOM["game-container"].classList.remove("shake-screen"); }
    }
}

function toggleVfxSetting() {
    playSound("click");
    gameState.settings.vfxEnabled = !gameState.settings.vfxEnabled;
    applyVfxMode();
    saveUserPrefs();
}

function loadUserPrefs() {
    document.body.classList.toggle("device-low", DEVICE_PROFILE.tier === "low");
    gameState.settings.vfxEnabled = DEVICE_PROFILE.vfxEnabled;
    gameState.settings.targetFps = DEVICE_PROFILE.targetFps;
    try {
        const raw = localStorage.getItem(PREFS_STORAGE_KEY);
        if (raw) {
            const parsed = JSON.parse(raw);
            if (parsed && typeof parsed === "object") {
                if (typeof parsed.playerName === "string" && parsed.playerName.trim()) {
                    gameState.playerName = parsed.playerName.trim().slice(0, 16);
                }
                if (parsed.settings && typeof parsed.settings === "object") {
                    const s = parsed.settings;
                    if (Number.isFinite(s.bgmVol)) gameState.settings.bgmVol = Math.round(Math.max(0, Math.min(1, s.bgmVol)) * 10) / 10;
                    if (Number.isFinite(s.sfxVol)) gameState.settings.sfxVol = Math.round(Math.max(0, Math.min(1, s.sfxVol)) * 10) / 10;
                    if (typeof s.vfxEnabled === "boolean") gameState.settings.vfxEnabled = s.vfxEnabled;
                    if (s.targetFps !== undefined) gameState.settings.targetFps = normalizeFpsTier(s.targetFps);
                }
            }
        }
    } catch (_) {}
    AudioManager.setVolumes({ bgm: gameState.settings.bgmVol, sfx: gameState.settings.sfxVol });
    const bgmSlider = document.getElementById("setting-bgm-vol");
    const sfxSlider = document.getElementById("setting-sfx-vol");
    const fpsSlider = document.getElementById("setting-fps-limit");
    const fpsValueEl = document.getElementById("setting-fps-value");
    const bgmLevel = Math.round(gameState.settings.bgmVol * 10);
    const sfxLevel = Math.round(gameState.settings.sfxVol * 10);
    const bgmValueEl = document.getElementById("setting-bgm-value");
    const sfxValueEl = document.getElementById("setting-sfx-value");
    if (bgmSlider) bgmSlider.value = String(bgmLevel);
    if (sfxSlider) sfxSlider.value = String(sfxLevel);
    if (bgmValueEl) bgmValueEl.textContent = `${bgmLevel} / 10`;
    if (sfxValueEl) sfxValueEl.textContent = `${sfxLevel} / 10`;
    if (fpsSlider) fpsSlider.value = String(gameState.settings.targetFps);
    if (fpsValueEl) fpsValueEl.textContent = `${gameState.settings.targetFps} FPS`;
    applyVfxMode();
}

function showToast(message) {
    if (!DOM["hud-toast"] || !DOM["hud-toast-text"]) return;
    DOM["hud-toast-text"].textContent = message;
    DOM["hud-toast"].hidden = false;
    if (toastTimeoutId) clearTimeout(toastTimeoutId);
    toastTimeoutId = setTimeout(() => { if (DOM["hud-toast"]) DOM["hud-toast"].hidden = true; }, CONFIG.TOAST_DURATION_MS);
}
function sanitizeIconKey(iconKey) {
    if (typeof iconKey !== "string" || !/^[a-zA-Z0-9_-]{1,32}$/.test(iconKey)) return "";
    if (!SVG_LIB_DEFINITIONS[iconKey] && !CENTERED_SVG_OVERRIDES[iconKey]) return "";
    return iconKey;
}
function buildInlineIconHtml(iconKey) {
    const safeKey = sanitizeIconKey(iconKey);
    if (!safeKey) return "";
    return `<span class="inline-tag-svg" aria-hidden="true"><svg><use href="#icon-${safeKey}"></use></svg></span>`;
}
function buildCharNameWithIcon(charObj) {
    if (!charObj) return "";
    return `<span>${escapeHtml(charObj.name)}</span><span class="inline-tag-group">${buildInlineIconHtml(charObj.iconKey)}</span>`;
}
function buildEquipNameWithIcon(eqObj) {
    if (!eqObj) return "<span>無武裝</span>";
    return `<span>${escapeHtml(eqObj.name)}</span><span class="inline-tag-group">${buildInlineIconHtml(eqObj.prefixIconKey)}${buildInlineIconHtml(eqObj.iconKey)}</span>`;
}
function setHeaderTitle(elId, iconKey, text) {
    const el = DOM[elId] || document.getElementById(elId);
    if (!el) return;
    const safeKey = sanitizeIconKey(iconKey);
    const iconHtml = safeKey ? `<span class="svg-icon header-svg" aria-hidden="true"><svg><use href="#icon-${safeKey}"></use></svg></span>` : "";
    el.innerHTML = `${iconHtml}<span class="header-text">${escapeHtml(text)}</span>`;
}

function playSound(type) { AudioManager.playSound(type); }
function playBGM(type) { return AudioManager.switchBGM(type); }

const WasmRenderer = (() => {
    let canvas, ctx, w = 960, h = 540;
    let isInitialized = false;
    let isRunning = false;
    let rafId = null;
    let resizeRaf = null;
    let lastTs = 0;

    function resize() {
        if (!canvas) return;
        const dpr = Math.min(window.devicePixelRatio || 1, DEVICE_PROFILE.maxDpr);
        w = Math.max(1, window.innerWidth || 960);
        h = Math.max(1, window.innerHeight || 540);
        canvas.width = Math.round(w * dpr);
        canvas.height = Math.round(h * dpr);
        if (ctx) ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        if (WasmBridge.isReady()) {
            WasmBridge.resizePhysics(w, h);
        }
    }

    function init() {
        if (isInitialized) return;
        canvas = DOM["bg-particles"];
        if (!canvas) return;
        ctx = canvas.getContext("2d");
        isInitialized = true;
        resize();
        window.addEventListener("resize", () => {
            if (resizeRaf !== null) return;
            resizeRaf = requestAnimationFrame(() => {
                resizeRaf = null;
                resize();
            });
        }, { passive: true });
    }

    function start() {
        if (rafId !== null || !gameState.settings.vfxEnabled) return;
        isRunning = true;
        lastTs = performance.now();
        rafId = requestAnimationFrame(loop);
    }

    function stop() {
        isRunning = false;
        if (rafId !== null) {
            cancelAnimationFrame(rafId);
            rafId = null;
        }
        if (resizeRaf !== null) {
            cancelAnimationFrame(resizeRaf);
            resizeRaf = null;
        }
        if (ctx && canvas) ctx.clearRect(0, 0, w, h);
    }

    function spawnEffectWave(elId, presetKey) {
        if (!gameState.settings.vfxEnabled || !WasmBridge.isReady()) return;
        const presets = MapLoader.getExplosionPresets();
        const cfg = presets[presetKey] || { count: 20, colorType: 0 };
        const el = elId ? (DOM[elId] || document.getElementById(elId)) : null;
        let x = w * 0.5, y = h * 0.45;
        if (el) {
            const rect = el.getBoundingClientRect();
            if (rect.width > 0 && rect.height > 0) {
                x = rect.left + rect.width * 0.5;
                y = rect.top + rect.height * 0.5;
            }
        }
        WasmBridge.spawnExplosion(x, y, cfg.count, cfg.colorType);
    }

    function loop(ts) {
        if (!isRunning) return;
        if (document.hidden) {
            isRunning = false;
            rafId = null;
            return;
        }
        const targetFps = normalizeFpsTier(gameState.settings.targetFps);
        const frameIntervalMs = 1000 / targetFps;
        const elapsedMs = ts - lastTs;
        if (elapsedMs < frameIntervalMs - 0.5) {
            rafId = requestAnimationFrame(loop);
            return;
        }
        const dt = Math.min(0.05, Math.max(0.001, elapsedMs / 1000));
        lastTs = ts;

        if (!gameState.settings.vfxEnabled) {
            if (ctx) ctx.clearRect(0, 0, w, h);
            stop();
            return;
        }
        if (ctx && WasmBridge.isReady()) {
            WasmBridge.stepPhysics(dt);
            ctx.clearRect(0, 0, w, h);
            const palette = MapLoader.getPalette();

            const pView = WasmBridge.getParticlesView();
            if (pView) {
                const d = pView.data;
                let lastFill = "";
                let lastAlpha = -1;
                const TWO_PI = Math.PI * 2;
                for (let i = 0; i < pView.count; i++) {
                    const base = i * pView.stride;
                    const x = d[base];
                    const y = d[base + 1];
                    const life = d[base + 4];
                    const maxLife = d[base + 5];
                    const r = d[base + 6];
                    const alpha = life < 0 ? 0.52 : (maxLife > 0 ? Math.min(1, Math.max(0, life / maxLife)) : 0);
                    if (alpha <= 0.01 || r <= 0) continue;
                    const colorIdx = Math.round(d[base + 7]);
                    const nextFill = (colorIdx >= 0 && colorIdx < palette.length) ? palette[colorIdx] : CONFIG.COLORS.PRIMARY;
                    if (nextFill !== lastFill) {
                        ctx.fillStyle = nextFill;
                        lastFill = nextFill;
                    }
                    const glowAlpha = Math.round(alpha * 28) / 100;
                    if (glowAlpha !== lastAlpha) {
                        ctx.globalAlpha = glowAlpha;
                        lastAlpha = glowAlpha;
                    }
                    ctx.beginPath();
                    ctx.arc(x, y, r * 2.4, 0, TWO_PI);
                    ctx.fill();

                    const coreAlpha = Math.round(alpha * 100) / 100;
                    if (coreAlpha !== lastAlpha) {
                        ctx.globalAlpha = coreAlpha;
                        lastAlpha = coreAlpha;
                    }
                    ctx.beginPath();
                    ctx.arc(x, y, r, 0, TWO_PI);
                    ctx.fill();
                }
            }

            ctx.globalAlpha = 1;
        }
        rafId = requestAnimationFrame(loop);
    }

    return { init, start, stop, clearCanvas: () => { if (ctx && canvas) ctx.clearRect(0, 0, w, h); }, spawnEffectWave };
})();

function buildSvgSprite() {
    const spriteContainer = DOM["svg-sprite"];
    if (!spriteContainer) return;
    const chunks = [];
    const mergedDefs = Object.assign({}, SVG_LIB_DEFINITIONS, CENTERED_SVG_OVERRIDES);
    for (const [key, raw] of Object.entries(mergedDefs)) {
        let viewBox = "0 0 24 24";
        if (raw.includes('data-vb="64"')) viewBox = "0 0 64 64";
        const cleanContent = raw.replace(/\s*data-vb="(64|120|512)"/g, "");
        chunks.push(`<symbol id="icon-${key}" viewBox="${viewBox}">${cleanContent}</symbol>`);
    }
    spriteContainer.innerHTML = chunks.join("");
}

function toggleButtons(enable) {
    DOM.actionButtons.forEach(btn => { btn.disabled = !enable; });
}

function showScreen(id) {
    DOM.screens.forEach(s => s.classList.remove("active"));
    const target = document.getElementById(id);
    if (target) target.classList.add("active");
    if (gameState.settings.vfxEnabled) {
        WasmRenderer.start();
        } else {
        WasmRenderer.stop();
    }
}

function logMsg(msg, color = "var(--text-muted)") {
    const logBox = DOM["battle-log"];
    if (!logBox) return;
    const p = document.createElement("div");
    p.innerHTML = msg;
    p.style.color = color;
    logBox.appendChild(p);
    while (logBox.children.length > CONFIG.MAX_BATTLE_LOGS) logBox.removeChild(logBox.firstChild);
    if (logScrollRafId === null) {
        logScrollRafId = requestAnimationFrame(() => {
            logScrollRafId = null;
            if (logBox.isConnected) logBox.scrollTop = logBox.scrollHeight;
        });
    }
}

function showFloatingText(wrapperId, text, color, delay = 0) {
    registerTimeout(() => {
        const wrapper = DOM[wrapperId] || document.getElementById(wrapperId);
        if (!wrapper) return;
        const floatEl = document.createElement("div");
        floatEl.className = "floating-text";
        floatEl.style.color = color;
        floatEl.style.textShadow = `0 0 12px ${color}, 0 0 24px #000`;
        floatEl.textContent = text;
        wrapper.appendChild(floatEl);
        registerTimeout(() => floatEl.remove(), CONFIG.FLOAT_TEXT_LIFE_MS);
    }, delay);
}

const FLASH_LAYER_CLASSES = ["fx-flash-red", "fx-flash-cyan", "fx-flash-gold", "fx-flash-purple"];
const VFX_STAGE_MODES = ["vfx-mode-attack", "vfx-mode-overloaded", "vfx-mode-energy", "vfx-mode-quantum"];

function shouldShakeForPreset(presetKey, defaultShake = false) {
    const preset = MapLoader.getExplosionPresets()?.[presetKey];
    if (preset && typeof preset.shake === "boolean") return preset.shake;
    return defaultShake;
}

function triggerScreenEffect(flashClass, shake = false) {
    if (!gameState.settings.vfxEnabled) return;
    const flashLayer = DOM["fx-flash-layer"];
    const container = DOM["game-container"];
    if (flashLayer && flashClass) {
        flashLayer.classList.remove(...FLASH_LAYER_CLASSES);
        restartCssClass(flashLayer, flashClass);
    }
    if (container && shake) {
        restartCssClass(container, "shake-screen");
    }
}

function triggerSciFiVFX(modeKey, targetWrapperId) {
    if (!gameState.settings.vfxEnabled) return;
    const stage = DOM["scifi-vfx-stage"];
    const flare = DOM["arena-flare"];
    if (flare && modeKey !== "attack") {
        restartCssClass(flare, "flare-active");
    }
    if (stage) {
        stage.classList.remove(...VFX_STAGE_MODES);
        restartCssClass(stage, `vfx-mode-${modeKey}`);
        if (vfxCleanupTimer) clearTimeout(vfxCleanupTimer);
        vfxCleanupTimer = setTimeout(() => { stage.classList.remove(...VFX_STAGE_MODES); }, CONFIG.VFX_DURATION_MS);
    }
    WasmRenderer.spawnEffectWave(targetWrapperId || "battle-arena", modeKey);
}

function setActionIcon(side, iconKey, className = "action-icon") {
    const iconEl = DOM[`${side}-action`];
    const useEl = DOM[`${side}-action-use`];
    if (useEl) useEl.setAttribute("href", `#icon-${iconKey}`);
    if (iconEl) {
        const token = (animTokens.get(iconEl) || 0) + 1;
        animTokens.set(iconEl, token);
        iconEl.className = "action-icon";
        const extraClasses = className.split(/\s+/).filter(c => c && c !== "action-icon");
        if (extraClasses.length > 0) {
            requestAnimationFrame(() => {
                if (animTokens.get(iconEl) !== token || !iconEl.isConnected) return;
                requestAnimationFrame(() => {
                    if (animTokens.get(iconEl) !== token || !iconEl.isConnected) return;
                    iconEl.classList.add(...extraClasses);
                });
            });
        }
    }
}

function resetArena() {
    if (vfxCleanupTimer !== null) {
        clearTimeout(vfxCleanupTimer);
        vfxCleanupTimer = null;
    }
    setActionIcon("p", "mystery", "action-icon");
    setActionIcon("c", "mystery", "action-icon");
    if (DOM["p-aura"]) DOM["p-aura"].className = "aura-ring";
    if (DOM["c-aura"]) DOM["c-aura"].className = "aura-ring";
    if (DOM["scifi-vfx-stage"]) { cancelCssAnim(DOM["scifi-vfx-stage"]); DOM["scifi-vfx-stage"].classList.remove(...VFX_STAGE_MODES); }
    if (DOM["arena-flare"]) { cancelCssAnim(DOM["arena-flare"]); DOM["arena-flare"].classList.remove("flare-active"); }
    if (DOM["fx-flash-layer"]) { cancelCssAnim(DOM["fx-flash-layer"]); DOM["fx-flash-layer"].classList.remove(...FLASH_LAYER_CLASSES); }
    if (DOM["game-container"]) { cancelCssAnim(DOM["game-container"]); DOM["game-container"].classList.remove("shake-screen"); }
    document.querySelectorAll(".floating-text").forEach(el => el.remove());
}

let isCharListRendered = false;
let isPrefixListRendered = false;

function renderCharSelection() {
    gameState.tempSelectedCharId = null;
    if (DOM["btn-next-char"]) DOM["btn-next-char"].disabled = true;
    const cl = DOM["char-list"];
    if (!cl) return;
    if (isCharListRendered) {
        cl.querySelectorAll(".card.selected").forEach(x => { x.classList.remove("selected"); x.setAttribute("aria-selected", "false"); });
        return;
    }
    const frag = document.createDocumentFragment();
    let idx = 0;
    for (const id in CHARACTER_DB) {
        const c = CHARACTER_DB[id];
        const div = document.createElement("div");
        div.className = "card card-interactive";
        div.id = `char-card-${id}`;
        div.setAttribute("data-char-id", id);
        div.setAttribute("role", "option");
        div.setAttribute("tabindex", "0");
        div.setAttribute("aria-selected", "false");
        div.style.animationDelay = `${Math.min(idx * 10, 300)}ms`;
        div.innerHTML = `<span class="role-type-badge ${c.roleClass}"><span class="role-dot"></span>${c.roleLabel}</span><h4><span>${escapeHtml(c.name)}</span><span class="inline-tag-group">${buildInlineIconHtml(c.iconKey)}</span></h4><div class="stat-bars"><div class="stat-seg-overloaded" style="width:${(c.overloaded / CONFIG.MAX_STAT_VALUE) * 100}%"></div><div class="stat-seg-energy" style="width:${(c.energy / CONFIG.MAX_STAT_VALUE) * 100}%"></div><div class="stat-seg-quantum" style="width:${(c.quantum / CONFIG.MAX_STAT_VALUE) * 100}%"></div></div><div class="stat-tags"><span class="tag-overloaded">超載:${c.overloaded}%</span><span class="tag-energy">能量:${c.energy}%</span><span class="tag-quantum">量子:${c.quantum}%</span></div><p>${escapeHtml(c.desc)}</p>`;
        frag.appendChild(div);
        idx++;
    }
    cl.appendChild(frag);
    isCharListRendered = true;
}

function renderPrefixSelection() {
    gameState.tempSelectedPrefixIndex = null;
    if (DOM["btn-next-prefix"]) DOM["btn-next-prefix"].disabled = true;
    const pl = DOM["equip-prefix-list"];
    if (!pl) return;
    if (isPrefixListRendered) {
        pl.querySelectorAll(".card.selected").forEach(x => { x.classList.remove("selected"); x.setAttribute("aria-selected", "false"); });
        return;
    }
    const frag = document.createDocumentFragment();
    PREFIX_EFFECTS.forEach((p, i) => {
        const div = document.createElement("div");
        div.className = "card card-interactive";
        div.id = `prefix-card-${i}`;
        div.setAttribute("data-prefix-idx", i);
        div.setAttribute("role", "option");
        div.setAttribute("tabindex", "0");
        div.setAttribute("aria-selected", "false");
        div.style.animationDelay = `${i * 15}ms`;
        div.innerHTML = `<h4><span>${escapeHtml(p[0])} 核心系列</span><span class="inline-tag-group">${buildInlineIconHtml(p[3])}</span></h4><p class="eq-pos-line">${escapeHtml(p[1])}</p>`;
        frag.appendChild(div);
    });
    pl.appendChild(frag);
    isPrefixListRendered = true;
}

function renderEquipDetailSelection(prefixIndex) {
    const idx = Number(prefixIndex);
    if (!Number.isInteger(idx) || idx < 0 || idx >= PREFIX_EFFECTS.length) return;
    const prefixInfo = PREFIX_EFFECTS[idx];
    if (!prefixInfo) return;
    gameState.tempSelectedEquipId = null;
    if (DOM["btn-next-equip"]) DOM["btn-next-equip"].disabled = true;
    setHeaderTitle("equip-detail-title", prefixInfo[3], `【${prefixInfo[0]}系列】選擇具體科技武裝`);
    const dl = DOM["equip-detail-list"];
    if (!dl) return;
    dl.innerHTML = "";
    const frag = document.createDocumentFragment();
    const startId = idx * CONFIG.EQUIPS_PER_PREFIX + 1;
    for (let i = startId; i < startId + CONFIG.EQUIPS_PER_PREFIX; i++) {
        const eq = Object.hasOwn(EQUIPMENT_DB, i) ? EQUIPMENT_DB[i] : null;
        if (!eq) continue;
        const div = document.createElement("div");
        div.className = "card card-interactive";
        div.id = `equip-card-${i}`;
        div.setAttribute("data-equip-id", i);
        div.setAttribute("role", "option");
        div.setAttribute("tabindex", "0");
        div.setAttribute("aria-selected", "false");
        div.style.animationDelay = `${(i - startId) * 12}ms`;
        div.innerHTML = `<h4><span>${escapeHtml(eq.name)}</span><span class="inline-tag-group">${buildInlineIconHtml(eq.prefixIconKey)}${buildInlineIconHtml(eq.iconKey)}</span></h4><p><span class="eq-pos-line">${escapeHtml(eq.posText)}</span><span class="eq-neg-line">${escapeHtml(eq.negText)}</span></p>`;
        frag.appendChild(div);
    }
    dl.appendChild(frag);
}

function cleanupFirebaseListeners() {
    if (db && gameState.roomCode) {
        const roomRef = db.ref("rooms/" + gameState.roomCode);
        roomRef.off();
        roomRef.child("status").off();
        roomRef.child("choices").off();
        roomRef.child("results").off();
    }
}

function abortOnlineRoomAndLeave() {
    cleanupFirebaseListeners();
    if (db && gameState.roomCode) {
        const roomRef = db.ref("rooms/" + gameState.roomCode);
        if (gameState.isHost) {
            roomRef.onDisconnect().cancel().catch(() => {});
            roomRef.remove().catch(() => {});
        } else {
            roomRef.child("guest").onDisconnect().cancel().catch(() => {});
            roomRef.child("guestName").onDisconnect().cancel().catch(() => {});
            roomRef.child("guest").remove().catch(() => {});
            roomRef.child("guestName").remove().catch(() => {});
        }
    }
    connectAttemptSeq++;
    gameState.roomCode = null;
    gameState.isHost = false;
    gameState.isConnecting = false;
    setOnlineButtonsBusy(false);
}

function setOnlineButtonsBusy(isBusy, activeId = null, busyLabel = "連線中...") {
    const createBtn = DOM["btn-create-room"] || document.getElementById("btn-create-room");
    const joinBtn = DOM["btn-join-room"] || document.getElementById("btn-join-room");
    [
        { btn: createBtn, id: "btn-create-room", defaultText: "建立新戰術艙 (Host)" },
        { btn: joinBtn, id: "btn-join-room", defaultText: "接入戰術艙" }
    ].forEach(({ btn, id, defaultText }) => {
        if (!btn) return;
        btn.disabled = isBusy;
        btn.classList.toggle("is-loading", isBusy && activeId === id);
        btn.setAttribute("aria-busy", String(isBusy && activeId === id));
        const labelSpan = btn.querySelector("span:last-child");
        if (labelSpan) labelSpan.textContent = (isBusy && activeId === id) ? busyLabel : defaultText;
    });
}

function goBack(fromScreen) {
    playSound("click");
    clearAllTimers();
    resetArena();
    connectAttemptSeq++;
    gameState.isConnecting = false;
    if (gameState.gameMode === "pvp_online" && gameState.roomCode) {
        if (["screen-room-waiting", "screen-guest-waiting", "screen-custom", "screen-char"].includes(fromScreen)) {
            abortOnlineRoomAndLeave();
            showScreen("screen-online-lobby");
            playBGM("lobby");
            return;
        }
    }
    playBGM("lobby");
    switch (fromScreen) {
        case "screen-mode-type": window.location.href = "../../index.html#modes"; break;
        case "screen-online-lobby": showScreen("screen-mode-type"); break;
        case "screen-custom": showScreen(gameState.gameMode === "pvp_online" ? "screen-online-lobby" : "screen-mode-type"); break;
        case "screen-char": showScreen(gameState.gameMode === "pvp_online" ? "screen-online-lobby" : "screen-custom"); break;
        case "screen-equip-prefix": showScreen((gameState.gameMode === "pve" && !gameState.customConfig.hasChar) ? "screen-custom" : "screen-char"); break;
        case "screen-equip-detail": showScreen("screen-equip-prefix"); break;
        default: showScreen("screen-mode-type"); break;
    }
}

function syncCustomSwitchUI() {
    ["hasChar", "hasEquip", "isHighAi"].forEach(key => {
        const track = document.getElementById(`switch-${key}`);
        if (track && track.parentElement) {
            const isActive = !!gameState.customConfig[key];
            track.parentElement.classList.toggle("active", isActive);
            track.parentElement.setAttribute("aria-checked", String(isActive));
        }
    });
}

function setGameMode(mode) {
    playSound("click");
    gameState.gameMode = mode;
    if (DOM["pve-settings-container"]) {
        DOM["pve-settings-container"].style.display = mode === "pve" ? "flex" : "none";
    }
    syncCustomSwitchUI();
    if (mode === "pvp_online") {
        showScreen("screen-online-lobby");
        ensureFirebaseLoaded();
    } else {
        setHeaderTitle("custom-setting-title", "sliders", "自訂對局參數");
        showScreen("screen-custom");
    }
}

async function createOnlineRoom() {
    if (gameState.isConnecting) return;
    playSound("click");
    abortOnlineRoomAndLeave();
    const attemptId = ++connectAttemptSeq;
    gameState.isConnecting = true;
    setOnlineButtonsBusy(true, "btn-create-room", "建立戰術艙中...");
    await ensureFirebaseLoaded();
    if (attemptId !== connectAttemptSeq) return;
    if (!db) {
        gameState.isConnecting = false;
        setOnlineButtonsBusy(false);
        return showToast("Firebase 雲端模組受瀏覽器追蹤防護或網路阻擋，無法建立連線房！");
    }
    const timeoutId = registerTimeout(() => {
        if (attemptId !== connectAttemptSeq) return;
        connectAttemptSeq++;
        gameState.isConnecting = false;
        abortOnlineRoomAndLeave();
        if (document.getElementById("screen-room-waiting")?.classList.contains("active")) {
            showScreen("screen-online-lobby");
        }
        showToast("連線逾時！請確認網路或 Firebase 讀寫權限。");
    }, CONFIG.NETWORK_TIMEOUT_MS);
    const candidateCode = Math.floor(CONFIG.ROOM_CODE_MIN + Math.random() * CONFIG.ROOM_CODE_RANGE).toString();
    const roomRef = db.ref("rooms/" + candidateCode);
    roomRef.transaction(current => {
        if (current !== null) return;
        return { hostName: gameState.playerName, status: "waiting", targetWins: CONFIG.DEFAULT_WINS };
    }).then(({ committed }) => {
        clearTimeout(timeoutId);
        activeTimeouts.delete(timeoutId);
        if (attemptId !== connectAttemptSeq) {
            if (committed) {
                roomRef.onDisconnect().cancel().catch(() => {});
                roomRef.remove().catch(() => {});
            }
            return;
        }
        gameState.isConnecting = false;
        setOnlineButtonsBusy(false);
        if (!committed) {
            showToast("艙號恰好被佔用，請再點一次建立新戰術艙！");
            return;
        }
        gameState.isHost = true;
        gameState.roomCode = candidateCode;
        roomRef.onDisconnect().remove().catch(err => reportClientError("createOnlineRoom.onDisconnect", err));
        DOM["display-room-code"].textContent = candidateCode;
        DOM["room-status-text"].textContent = "艙號已生成，等待挑戰者接入...";
        DOM["btn-start-room-game"].style.display = "none";
        showScreen("screen-room-waiting");
        roomRef.on("value", snap => {
            const data = snap.val();
            if (data && data.guestName && data.status === "waiting") {
                const safeGuest = (typeof data.guestName === "string" && data.guestName.trim()) ? data.guestName.trim().slice(0, 16) : "遠端指揮官";
                gameState.opponentName = safeGuest;
                DOM["room-status-text"].textContent = `指揮官【${safeGuest}】已接入戰術艙！`;
                DOM["btn-start-room-game"].style.display = "inline-flex";
            } else if (data && !data.guestName && data.status === "waiting") {
                DOM["room-status-text"].textContent = "艙號已生成，等待挑戰者接入...";
                DOM["btn-start-room-game"].style.display = "none";
            }
        });
    }).catch(err => {
        clearTimeout(timeoutId);
        activeTimeouts.delete(timeoutId);
        if (attemptId !== connectAttemptSeq) return;
        reportClientError("createOnlineRoom", err);
        gameState.isConnecting = false;
        abortOnlineRoomAndLeave();
        if (document.getElementById("screen-room-waiting")?.classList.contains("active")) {
            showScreen("screen-online-lobby");
        }
        showToast("建立戰術艙失敗: " + err.message);
    });
}

async function joinOnlineRoom() {
    if (gameState.isConnecting) return;
    playSound("click");
    const code = DOM["room-code-input"] ? DOM["room-code-input"].value.trim() : "";
    if (!/^[0-9]{4}$/.test(code)) return showToast("請輸入有效的 4 碼數字戰術艙號！");
    abortOnlineRoomAndLeave();
    const attemptId = ++connectAttemptSeq;
    gameState.isConnecting = true;
    setOnlineButtonsBusy(true, "btn-join-room", "接入戰術艙中...");
    await ensureFirebaseLoaded();
    if (attemptId !== connectAttemptSeq) return;
    if (!db) {
        gameState.isConnecting = false;
        setOnlineButtonsBusy(false);
        return showToast("Firebase 雲端模組受瀏覽器追蹤防護或網路阻擋，無法加入連線房！");
    }
    const timeoutId = registerTimeout(() => {
        if (attemptId !== connectAttemptSeq) return;
        connectAttemptSeq++;
        gameState.isConnecting = false;
        setOnlineButtonsBusy(false);
        showToast("連線逾時！請確認艙號是否正確。");
    }, CONFIG.NETWORK_TIMEOUT_MS);
    const roomRef = db.ref("rooms/" + code);
    roomRef.transaction(current => {
        if (!current || current.status !== "waiting" || current.guestName) return;
        return Object.assign({}, current, { guestName: gameState.playerName });
    }).then(({ committed, snapshot }) => {
        clearTimeout(timeoutId);
        activeTimeouts.delete(timeoutId);
        if (attemptId !== connectAttemptSeq) {
            if (committed) {
                roomRef.child("guestName").remove().catch(() => {});
            }
            return;
        }
        gameState.isConnecting = false;
        setOnlineButtonsBusy(false);
        const data = snapshot.val();
        if (!data) return showToast("找不到此戰術艙，請確認艙號是否正確！");
        if (!committed) return showToast("此戰術艙已經開始對決或人數已滿！");
        gameState.isHost = false;
        gameState.roomCode = code;
        const safeHost = (typeof data.hostName === "string" && data.hostName.trim()) ? data.hostName.trim().slice(0, 16) : "遠端指揮官";
        gameState.opponentName = safeHost;
        roomRef.child("guestName").onDisconnect().remove().catch(err => reportClientError("joinOnlineRoom.onDisconnect", err));
        roomRef.child("guest").onDisconnect().remove().catch(err => reportClientError("joinOnlineRoom.onDisconnect", err));
        DOM["display-room-code"].textContent = code;
        DOM["room-status-text"].textContent = `成功接入【${safeHost}】的戰術艙！等待設定局數...`;
        DOM["btn-start-room-game"].style.display = "none";
        showScreen("screen-room-waiting");
        roomRef.on("value", roomSnap => {
            const rData = roomSnap.val();
            if (!rData || !rData.hostName) {
                cleanupFirebaseListeners();
                showToast("艙主已關閉戰術艙！");
                gameState.roomCode = null;
                showScreen("screen-online-lobby");
                return;
            }
            if (rData.status === "selecting") {
                const parsedWins = parseInt(rData.targetWins, 10);
                gameState.targetWins = Number.isFinite(parsedWins) ? Math.min(CONFIG.MAX_WINS, Math.max(CONFIG.MIN_WINS, parsedWins)) : CONFIG.DEFAULT_WINS;
                roomRef.off("value");
                setHeaderTitle("char-screen-title", "energy", `選擇戰術職業 (${gameState.playerName})`);
                renderCharSelection();
                showScreen("screen-char");
            }
        });
    }).catch(err => {
        clearTimeout(timeoutId);
        activeTimeouts.delete(timeoutId);
        if (attemptId !== connectAttemptSeq) return;
        reportClientError("joinOnlineRoom", err);
        gameState.isConnecting = false;
        setOnlineButtonsBusy(false);
        showToast("連線失敗: " + err.message);
    });
}

function hostStartGame() {
    playSound("click");
    if (db && gameState.roomCode) {
        const expectedRoomCode = gameState.roomCode;
        const roomRef = db.ref("rooms/" + expectedRoomCode);
        roomRef.off("value");
        roomRef.on("value", snap => {
            if (gameState.roomCode !== expectedRoomCode) return;
            const data = snap.val();
            if (!data || !data.hostName || !data.guestName) {
                abortOnlineRoomAndLeave();
                showToast("挑戰者已離開戰術艙！");
                showScreen("screen-online-lobby");
                playBGM("lobby");
            }
        });
    }
    setHeaderTitle("custom-setting-title", "sliders", "戰術艙局數設定");
    if (DOM["pve-settings-container"]) DOM["pve-settings-container"].style.display = "none";
    showScreen("screen-custom");
}

function toggleSwitch(key) {
    playSound("click");
    gameState.customConfig[key] = !gameState.customConfig[key];
    syncCustomSwitchUI();
}

async function confirmCustomMatch() {
    if (isConfirmingMatch) return;
    isConfirmingMatch = true;
    try {
        playSound("click");
        const winInput = DOM["custom-target-wins"];
        const errTip = DOM["win-error-msg"];
        let wins = winInput ? parseInt(winInput.value, 10) : CONFIG.DEFAULT_WINS;
        if (winInput) winInput.classList.remove("input-invalid");
        if (isNaN(wins) || wins < CONFIG.MIN_WINS) {
            wins = CONFIG.MIN_WINS;
            if (winInput) winInput.value = CONFIG.MIN_WINS;
            if (errTip) errTip.textContent = `已校正為最低 ${CONFIG.MIN_WINS} 分`;
            showToast(`目標分數已自動校正為最低 ${CONFIG.MIN_WINS} 分`);
        } else if (wins > CONFIG.MAX_WINS) {
            wins = CONFIG.MAX_WINS;
            if (winInput) winInput.value = CONFIG.MAX_WINS;
            if (errTip) errTip.textContent = `已校正為最高 ${CONFIG.MAX_WINS} 分`;
            showToast(`目標分數已自動校正為最高 ${CONFIG.MAX_WINS} 分`);
        } else if (errTip) {
            errTip.textContent = "";
        }
        gameState.targetWins = wins;
        if (gameState.gameMode === "pvp_online" && gameState.isHost) {
            if (!db || !gameState.roomCode) {
                showToast("雲端連線已中斷，無法同步戰術艙局數！");
                showScreen("screen-online-lobby");
                return;
            }
            const expectedRoomCode = gameState.roomCode;
            const expectedAttempt = connectAttemptSeq;
            const roomRef = db.ref("rooms/" + expectedRoomCode);
            try {
                await roomRef.update({ targetWins: wins, status: "selecting" });
            } catch (err) {
                reportClientError("confirmCustomMatch", err);
                showToast("同步戰術艙局數失敗，請確認網路連線！");
                return;
            }
            if (gameState.roomCode !== expectedRoomCode || connectAttemptSeq !== expectedAttempt) return;
        }
    if (gameState.gameMode === "pve" && !gameState.customConfig.hasChar) {
        gameState.playerChar = { id: 0, name: "標準訓練機 (無職業)", overloaded: 0, energy: 0, quantum: 0, iconKey: "userEnergy" };
        if (gameState.customConfig.hasEquip) {
            renderPrefixSelection();
            showScreen("screen-equip-prefix");
        } else {
            gameState.playerEq = null;
            startCountdownPhase();
        }
        return;
    }
        setHeaderTitle("char-screen-title", "energy", `選擇戰術職業 (${gameState.playerName})`);
        renderCharSelection();
        showScreen("screen-char");
    } finally {
        isConfirmingMatch = false;
    }
}

function confirmCharSelection() {
    if (!gameState.tempSelectedCharId || !CHARACTER_DB[gameState.tempSelectedCharId]) return;
    playSound("click");
    gameState.playerChar = CHARACTER_DB[gameState.tempSelectedCharId];
    if (gameState.gameMode === "pve" && !gameState.customConfig.hasEquip) {
        gameState.playerEq = null;
        startCountdownPhase();
        return;
    }
    renderPrefixSelection();
    showScreen("screen-equip-prefix");
}

function confirmPrefixSelection() {
    if (gameState.tempSelectedPrefixIndex === null) return;
    playSound("click");
    renderEquipDetailSelection(gameState.tempSelectedPrefixIndex);
    showScreen("screen-equip-detail");
}

function proceedAfterSetup() {
    if (isSubmittingSetup) return;
    if (!gameState.tempSelectedEquipId || !Object.hasOwn(EQUIPMENT_DB, gameState.tempSelectedEquipId)) return;
    isSubmittingSetup = true;
    playSound("click");
    gameState.playerEq = EQUIPMENT_DB[gameState.tempSelectedEquipId];
    if (gameState.gameMode === "pvp_online") {
        if (!db || !gameState.roomCode) {
            showToast("雲端連線已中斷，無法同步戰術艙資料！");
            showScreen("screen-online-lobby");
            return;
        }
        const role = gameState.isHost ? "host" : "guest";
        const expectedRoomCode = gameState.roomCode;
        const expectedAttempt = connectAttemptSeq;
        const roomRef = db.ref("rooms/" + expectedRoomCode);
        showScreen("screen-guest-waiting");
        const writeReadyPromise = gameState.isHost
            ? roomRef.child(role).set({
                name: gameState.playerName,
                charId: gameState.playerChar.id,
                eqId: gameState.playerEq.id
            }).then(() => true)
            : roomRef.child("hostName").once("value").then(hostSnap => {
                if (gameState.roomCode !== expectedRoomCode || connectAttemptSeq !== expectedAttempt) return false;
                if (!hostSnap.val()) {
                    abortOnlineRoomAndLeave();
                    showToast("艙主已關閉戰術艙！");
                    showScreen("screen-online-lobby");
                    return false;
                }
                return roomRef.child(role).set({
                    name: gameState.playerName,
                    charId: gameState.playerChar.id,
                    eqId: gameState.playerEq.id
                }).then(() => true);
            });
        writeReadyPromise.then(proceed => {
            isSubmittingSetup = false;
            if (!proceed) return;
            if (gameState.roomCode !== expectedRoomCode || connectAttemptSeq !== expectedAttempt) return;
            roomRef.off("value");
            roomRef.on("value", snap => {
                const data = snap.val();
                if (!data || !data.hostName || (gameState.isHost && !data.guestName)) {
                    abortOnlineRoomAndLeave();
                    showToast("對手已離開戰術艙！");
                    showScreen("screen-online-lobby");
                    return;
                }
                if (data.host && data.guest && data.host.charId && data.guest.charId) {
                    roomRef.off("value");
                    const oppData = gameState.isHost ? data.guest : data.host;
                    gameState.opponentName = (typeof oppData.name === "string" && oppData.name.trim()) ? oppData.name.trim().slice(0, 16) : "遠端指揮官";
                    gameState.compChar = (oppData.charId && Object.hasOwn(CHARACTER_DB, oppData.charId)) ? CHARACTER_DB[oppData.charId] : CHARACTER_DB[1];
                    gameState.compEq = (oppData.eqId && Object.hasOwn(EQUIPMENT_DB, oppData.eqId)) ? EQUIPMENT_DB[oppData.eqId] : null;
                    startCountdownPhase();
                }
            });
        }).catch(err => {
            isSubmittingSetup = false;
            if (gameState.roomCode !== expectedRoomCode || connectAttemptSeq !== expectedAttempt) return;
            reportClientError("proceedAfterSetup", err);
            abortOnlineRoomAndLeave();
            showToast("戰術配置同步失敗，請重新加入戰術艙！");
            showScreen("screen-online-lobby");
        });
    } else {
        isSubmittingSetup = false;
        startCountdownPhase();
    }
}

function startCountdownPhase() {
    clearAllTimers();
    showScreen("screen-countdown");
    playBGM("battle");
    const countEl = DOM["countdown-number"];
    const ringEl = DOM["countdown-ring"];
    const tipEl = DOM["countdown-tip"];
    const triggerCountdownAnim = contentHtml => {
        countEl.innerHTML = contentHtml;
        restartCssClass(countEl, "countdown-pulse");
        restartCssClass(ringEl, "ring-burst");
    };
    let currentStep = CONFIG.COUNTDOWN_SECONDS;
    let lastTick = performance.now();
    tipEl.textContent = "準備迎戰！";
    triggerCountdownAnim(String(currentStep));
    playSound("countdown");
    function stepCountdown(now) {
        if (now - lastTick >= CONFIG.COUNTDOWN_STEP_MS) {
            lastTick = now;
            currentStep--;
            if (currentStep > 0) {
                triggerCountdownAnim(String(currentStep));
                playSound("countdown");
            } else if (currentStep === 0) {
                triggerCountdownAnim(`<svg><use href="#icon-swords"></use></svg>`);
                tipEl.textContent = "戰術交鋒開始！";
                playSound("start");
                WasmRenderer.spawnEffectWave("countdown-number", "energy");
            } else {
                countdownRafId = null;
                initBattle();
                return;
            }
        }
        countdownRafId = requestAnimationFrame(stepCountdown);
    }
    countdownRafId = requestAnimationFrame(stepCountdown);
}

function initBattle() {
    clearAllTimers();
    gameState.isGameOver = false;
    gameState.isBusy = false;
    gameState.isCalculatingRound = false;
    gameState.pScore = 0;
    gameState.cScore = 0;
    gameState.pCombo = 0;
    gameState.cCombo = 0;
    gameState.bestPlayerStreak = 0;
    gameState.aiStance = 0;
    gameState.roundNum = 1;
    gameState.lastProcessedRound = 0;
    gameState.historyMoves = [];
    gameState.lastRoundTime = performance.now();
    gameState.rhythmEma = 0.5;

    if (WasmBridge.isReady()) {
        WasmBridge.resetBattle((Date.now() ^ 0x5A3C) >>> 0);
    }

    DOM["pvp-waiting-msg"].style.display = "none";
    toggleButtons(true);
    resetArena();

    if (gameState.gameMode === "pve") {
        gameState.compChar = gameState.customConfig.hasChar
            ? CHARACTER_DB[Math.floor(Math.random() * CONFIG.TOTAL_CHARS) + 1]
            : { name: "自律訓練機 (無模組)", overloaded: 0, energy: 0, quantum: 0, iconKey: "cpu" };
        gameState.compEq = gameState.customConfig.hasEquip
            ? EQUIPMENT_DB[Math.floor(Math.random() * CONFIG.TOTAL_EQUIPS) + 1]
            : null;
        gameState.opponentName = gameState.compChar.name;
    } else if (gameState.gameMode === "pvp_online") {
        setupOnlineBattleListeners();
    }

    DOM["p-name-display"].textContent = gameState.playerName;
    DOM["p-class-eq"].innerHTML = `<span class="badge-pill">${buildCharNameWithIcon(gameState.playerChar)}</span><span class="badge-pill">${buildEquipNameWithIcon(gameState.playerEq)}</span>`;
    DOM["c-name-display"].textContent = gameState.opponentName;
    DOM["c-class-eq"].innerHTML = `<span class="badge-pill">${buildCharNameWithIcon(gameState.compChar)}</span><span class="badge-pill">${buildEquipNameWithIcon(gameState.compEq)}</span>`;
    DOM["target-win-display"].textContent = `目標: ${gameState.targetWins} 分`;

    updateScoreUI(false, false);
    const isOnline = gameState.gameMode === "pvp_online";
    UIManager.updateAiTelemetry({
        aiTier: gameState.customConfig.isHighAi ? 1 : 0,
        decision: null,
        reset: true,
        modeLabel: isOnline ? "線上雙人同步引擎 (WASM)" : null,
        isOnline
    });

    DOM["battle-log"].innerHTML = "";
    const aiTag = isOnline
        ? "線上雙人同步引擎 (WASM)"
        : (gameState.customConfig.isHighAi ? "神經網路高階 AI (WASM)" : "戰術分析低階 AI (WASM)");
    logMsg(`${buildInlineIconHtml("swords")} <span>戰術終端連線完畢！對手引擎：<strong>${aiTag}</strong>，率先取得 <strong>${gameState.targetWins}</strong> 分者獲勝！</span>`, "var(--primary)");
    showScreen("screen-battle");
}

function checkPendingOnlineChoices() {
    if (!db || !gameState.roomCode || !gameState.isHost || gameState.isGameOver || gameState.isCalculatingRound) return;
    db.ref(`rooms/${gameState.roomCode}/choices/${gameState.roundNum}`).once("value").then(snap => {
        if (gameState.isGameOver || gameState.isCalculatingRound) return;
        const curChoices = snap.val();
        if (curChoices && curChoices.host && curChoices.guest) {
            gameState.isCalculatingRound = true;
            computeAndBroadcastOnlineRound(curChoices.host, curChoices.guest, gameState.roundNum);
        }
    }).catch(() => {});
}

function setupOnlineBattleListeners() {
    cleanupFirebaseListeners();
    if (!db || !gameState.roomCode) return;
    const roomRef = db.ref("rooms/" + gameState.roomCode);
    roomRef.on("value", snap => {
        if (gameState.isGameOver) return;
        const data = snap.val();
        if (!data || !data.hostName || (gameState.isHost && !data.guestName)) {
            gameState.isGameOver = true;
            clearAllTimers();
            abortOnlineRoomAndLeave();
            showToast("對手已中斷連線或離開戰術艙！");
            showScreen("screen-online-lobby");
            playBGM("lobby");
        }
    });
    if (gameState.isHost) {
        roomRef.child("choices").on("value", snap => {
            if (gameState.isGameOver || gameState.isCalculatingRound) return;
            const allChoices = snap.val();
            const curChoices = allChoices ? allChoices[gameState.roundNum] : null;
            if (curChoices && curChoices.host && curChoices.guest) {
                gameState.isCalculatingRound = true;
                computeAndBroadcastOnlineRound(curChoices.host, curChoices.guest, gameState.roundNum);
            }
        });
    }
    roomRef.child("results").on("value", snap => {
        if (gameState.isGameOver) return;
        const allResults = snap.val();
        if (!allResults) return;
        const res = allResults[gameState.roundNum];
        if (res && res.roundNum === gameState.roundNum && res.roundNum > gameState.lastProcessedRound) {
            gameState.lastProcessedRound = res.roundNum;
            renderSyncedOnlineRound(res);
        }
    });
}

function computeAiFeatures() {
    const len = gameState.historyMoves.length;
    const lastMoves = [
        len >= 1 ? gameState.historyMoves[len - 1] : -1,
        len >= 2 ? gameState.historyMoves[len - 2] : -1,
        len >= 3 ? gameState.historyMoves[len - 3] : -1
    ];
    return {
        aiTier: gameState.customConfig.isHighAi ? 1 : 0,
        lastMoves,
        attackFreq: 1.0,
        defenseFreq: 0.0,
        hpGap: Math.max(-1, Math.min(1, (gameState.cScore - gameState.pScore) / Math.max(1, gameState.targetWins))),
        playerCombo: Math.min(1, gameState.pCombo / 5),
        aiCombo: Math.min(1, gameState.cCombo / 5),
        battleRhythm: gameState.rhythmEma,
        roundProgress: Math.min(1, Math.max(gameState.pScore, gameState.cScore) / Math.max(1, gameState.targetWins)),
        aiEnergy: 0.0,
        currentStance: gameState.aiStance
    };
}

function playRound(pChoice) {
    if (gameState.isGameOver || gameState.isBusy) return;
    playSound("click");

    const now = performance.now();
    const elapsedSec = Math.max(0.2, (now - gameState.lastRoundTime) / 1000);
    gameState.lastRoundTime = now;
    const instantRhythm = Math.max(0.05, Math.min(1.0, 2.2 / elapsedSec));
    gameState.rhythmEma = gameState.rhythmEma * 0.65 + instantRhythm * 0.35;

    if (gameState.gameMode === "pvp_online") {
        if (!db || !gameState.roomCode) {
            showToast("雲端連線已中斷，無法送出戰術指令！");
            return;
        }
        gameState.isBusy = true;
        toggleButtons(false);
        DOM["pvp-waiting-msg"].style.display = "inline-flex";
        const roleKey = gameState.isHost ? "host" : "guest";
        const expectedRoomCode = gameState.roomCode;
        const expectedRound = gameState.roundNum;
        const expectedAttempt = connectAttemptSeq;
        const sendMovePromise = gameState.isHost
            ? db.ref(`rooms/${expectedRoomCode}/choices/${expectedRound}/${roleKey}`).set({ move: pChoice })
            : db.ref(`rooms/${expectedRoomCode}/hostName`).once("value").then(hostSnap => {
                if (gameState.isGameOver || gameState.roomCode !== expectedRoomCode || gameState.roundNum !== expectedRound || connectAttemptSeq !== expectedAttempt) return;
                if (!hostSnap.val()) {
                    gameState.isGameOver = true;
                    clearAllTimers();
                    abortOnlineRoomAndLeave();
                    showToast("艙主已關閉戰術艙！");
                    showScreen("screen-online-lobby");
                    playBGM("lobby");
                    return;
                }
                return db.ref(`rooms/${expectedRoomCode}/choices/${expectedRound}/${roleKey}`).set({ move: pChoice });
            });
        sendMovePromise.catch(() => {
            if (gameState.isGameOver || gameState.roomCode !== expectedRoomCode || gameState.roundNum !== expectedRound || connectAttemptSeq !== expectedAttempt) return;
            gameState.isBusy = false;
            toggleButtons(true);
            if (DOM["pvp-waiting-msg"]) DOM["pvp-waiting-msg"].style.display = "none";
            showToast("戰術指令傳輸失敗，請再試一次！");
        });
    } else {
        if (!WasmBridge.isReady()) {
            showToast("WASM 核心尚未就緒，請確認透過本機 HTTP 伺服器開啟遊戲！");
            return;
        }
        if (!Object.hasOwn(MOVE_TO_IDX, pChoice)) return;
        gameState.isBusy = true;
        toggleButtons(false);

        const pMoveIdx = MOVE_TO_IDX[pChoice];
        let decision;
        try {
            decision = WasmBridge.decideAI(computeAiFeatures());
        } catch (err) {
            reportClientError("playRound:decideAI", err);
            gameState.isBusy = false;
            toggleButtons(true);
            showToast("AI 演算核心異常，請再試一次！");
            return;
        }
        const cChoice = MOVES_LIST[decision.move] || MOVES_LIST[0];
        gameState.aiStance = gameState.customConfig.hasChar ? decision.stance : 0;

        UIManager.updateAiTelemetry({
            aiTier: gameState.customConfig.isHighAi ? 1 : 0,
            decision: Object.assign({}, decision, { stance: gameState.aiStance })
        });

        gameState.historyMoves.push(pMoveIdx);
        executePvERound(pChoice, cChoice);
    }
}

function evaluateGearPure(eq, ctx, ownerTag) {
    let act = 0, opp = 0, logs = [];
    if (!eq) return { act, opp, logs };
    [eq.pos, eq.neg].forEach(code => {
        if (code && Object.hasOwn(EFFECT_HANDLERS, code)) {
            const res = EFFECT_HANDLERS[code](ctx);
            if (res) {
                act += res[0];
                opp += res[1];
                logs.push({
                    prefixIconKey: eq.prefixIconKey || "",
                    iconKey: eq.iconKey || "",
                    owner: String(ownerTag || ""),
                    eqName: String(eq.name || ""),
                    text: String(res[2] || "")
                });
            }
        }
    });
    return { act, opp, logs };
}

function formatGearLogEntry(entry) {
    if (!entry) return "";
    if (typeof entry === "string") {
        return `<span>${escapeHtml(entry)}</span>`;
    }
    const icons = `${buildInlineIconHtml(entry.prefixIconKey)}${buildInlineIconHtml(entry.iconKey)}`;
    return `${icons} <span>[武裝] ${escapeHtml(entry.owner)}的【${escapeHtml(entry.eqName)}】: ${escapeHtml(entry.text)}</span>`;
}

function executePvERound(pChoice, cChoice) {
    const rNum = gameState.roundNum;
    const pMoveIdx = MOVE_TO_IDX[pChoice];
    const cMoveIdx = MOVE_TO_IDX[cChoice];

    let core;
    try {
        core = WasmBridge.resolveCombat({
            p1Move: pMoveIdx,
            p2Move: cMoveIdx,
            p1Action: 0,
            p2Action: 0,
            p1Overloaded: gameState.playerChar?.overloaded || 0,
            p1Energy: gameState.playerChar?.energy || 0,
            p1Quantum: gameState.playerChar?.quantum || 0,
            p2Overloaded: gameState.compChar?.overloaded || 0,
            p2Energy: gameState.compChar?.energy || 0,
            p2Quantum: gameState.compChar?.quantum || 0,
            p1Combo: gameState.pCombo,
            p2Combo: gameState.cCombo,
            aiStance: gameState.customConfig.hasChar ? gameState.aiStance : 0
        });
    } catch (err) {
        reportClientError("executePvERound:resolveCombat", err);
        gameState.isBusy = false;
        toggleButtons(true);
        showToast("戰鬥結算核心異常，請再試一次！");
        return;
    }

    const effectType = EFFECT_CODE_MAP[core.effectCode] || "none";
    const isStart = rNum === 1;
    const ctxP = { is_tie: core.isTie, win: core.p1Win, loss: core.p2Win, blocked: core.roundBlocked, is_start: isStart };
    const ctxC = { is_tie: core.isTie, win: core.p2Win, loss: core.p1Win, blocked: core.roundBlocked, is_start: isStart };
    const pGear = evaluateGearPure(gameState.playerEq, ctxP, gameState.playerName);
    const cGear = evaluateGearPure(gameState.compEq, ctxC, gameState.opponentName);
    const pGearNet = pGear.act + cGear.opp;
    const cGearNet = cGear.act + pGear.opp;

    let aiReward = 0.0;
    if (core.p2Win) aiReward = 1.0 + (core.p2Delta > 1 ? 0.4 : 0.0);
    else if (core.p1Win) aiReward = core.roundBlocked ? 0.15 : -1.0;
    else aiReward = effectType === "quantum_p2" ? 0.6 : (effectType === "quantum_p1" ? -0.6 : 0.05);
    WasmBridge.feedbackAI(gameState.customConfig.isHighAi ? 1 : 0, pMoveIdx, 0, aiReward);

    if (core.p1Win && !core.roundBlocked) {
        gameState.pCombo++;
        gameState.cCombo = 0;
        gameState.bestPlayerStreak = Math.max(gameState.bestPlayerStreak, gameState.pCombo);
    } else if (core.p2Win && !core.roundBlocked) {
        gameState.cCombo++;
        gameState.pCombo = 0;
    } else {
        gameState.pCombo = 0;
        gameState.cCombo = 0;
    }

    const rawPScore = gameState.pScore + core.p1Delta + pGearNet;
    const rawCScore = gameState.cScore + core.p2Delta + cGearNet;

    presentRoundVisuals({
        rNum,
        myChoice: pChoice,
        opChoice: cChoice,
        isTie: core.isTie,
        myWin: core.p1Win,
        effectType,
        myQuantum: effectType === "quantum_p1",
        opQuantum: effectType === "quantum_p2",
        dmgVal: core.dmgVal,
        gearLogs: [...pGear.logs, ...cGear.logs],
        myGearNet: pGearNet,
        opGearNet: cGearNet,
        newPScore: Math.max(0, rawPScore),
        newCScore: Math.max(0, rawCScore)
    });
}

function applyCombatOutcomeVisuals({ playerWon, effectType, dmgVal, safeOName, pIcon, cIcon, pAura, cAura }) {
    const atkIcon = playerWon ? pIcon : cIcon;
    const defIcon = playerWon ? cIcon : pIcon;
    const atkAura = playerWon ? pAura : cAura;
    const defAura = playerWon ? cAura : pAura;
    const atkWrap = playerWon ? "p-wrapper" : "c-wrapper";
    const defWrap = playerWon ? "c-wrapper" : "p-wrapper";

    if (effectType === "overloaded") {
        const msg = playerWon
            ? `獲勝！【超載觸發】系統輸出突破限制 (+${dmgVal}分)`
            : `敗北！${safeOName}【超載觸發】系統突破限制 (對手+${dmgVal}分)`;
        logMsg(`${buildInlineIconHtml("bolt")} <span>${msg}</span>`, "var(--gold)");
        playSound("overloaded");
        atkIcon.classList.add("icon-overloaded");
        defIcon.classList.add("icon-shake");
        atkAura.classList.add("aura-overloaded");
        triggerScreenEffect("fx-flash-gold", shouldShakeForPreset("overloaded", true));
        triggerSciFiVFX("overloaded", defWrap);
        showFloatingText(atkWrap, `OVERLOAD +${dmgVal}`, "var(--gold)");
    } else if (effectType === "energy") {
        const msg = playerWon ? "攻擊被對手【能量護盾】六角力場完全偏折！" : "成功展開【能量護盾】六角力場偏折對手攻擊！";
        logMsg(`${buildInlineIconHtml("energy")} <span>${msg}</span>`, "var(--primary)");
        playSound("energy");
        defIcon.classList.add("icon-energy");
        atkIcon.classList.add("icon-shake");
        defAura.classList.add("aura-energy");
        triggerScreenEffect("fx-flash-cyan", shouldShakeForPreset("energy", false));
        triggerSciFiVFX("energy", defWrap);
        showFloatingText(defWrap, "ENERGY BARRIER", "var(--primary)");
    } else {
        const color = playerWon ? "var(--primary)" : "var(--danger)";
        const msg = playerWon
            ? `獲勝！【常規打擊】命中目標 (+${dmgVal}分)`
            : `敗北！${safeOName}【常規打擊】命中 (對手+${dmgVal}分)`;
        logMsg(`<span>${msg}</span>`, color);
        playSound("attack");
        atkIcon.classList.add("icon-attack");
        defIcon.classList.add("icon-shake");
        atkAura.classList.add("aura-attack");
        triggerScreenEffect("fx-flash-red", shouldShakeForPreset("attack", false));
        triggerSciFiVFX("attack", defWrap);
        showFloatingText(atkWrap, `+${dmgVal}`, color);
    }
}

function presentRoundVisuals(params) {
    const {
        rNum, myChoice, opChoice, isTie, myWin, effectType, myQuantum, opQuantum,
        dmgVal, gearLogs, myGearNet, opGearNet, newPScore, newCScore
    } = params;

    setActionIcon("p", CHOICE_SVG_KEYS[myChoice], "action-icon pop-left");
    setActionIcon("c", CHOICE_SVG_KEYS[opChoice], "action-icon pop-right");
    const pIcon = DOM["p-action"];
    const cIcon = DOM["c-action"];
    const pAura = DOM["p-aura"];
    const cAura = DOM["c-aura"];
    const safePName = escapeHtml(gameState.playerName);
    const safeOName = escapeHtml(gameState.opponentName);

    const safeRound = escapeHtml(String(rNum));
    const safeMyChoice = escapeHtml(myChoice);
    const safeOpChoice = escapeHtml(opChoice);
    logMsg(`--- 第 ${safeRound} 回合 ---`, "var(--text)");
    logMsg(`${buildInlineIconHtml(CHOICE_SVG_KEYS[myChoice])} <span>${safePName}出: <strong>${safeMyChoice}</strong> ｜</span> ${buildInlineIconHtml(CHOICE_SVG_KEYS[opChoice])} <span>${safeOName}出: <strong>${safeOpChoice}</strong></span>`);

    if (isTie) {
        logMsg(`${buildInlineIconHtml("handshake")} <span>戰術指令平手！</span>`, "var(--text)");
        if (effectType === "quantum_clash") {
            logMsg(`${buildInlineIconHtml("staff")} <span>雙方同時觸發【量子脈衝】，高維電弧互相抵銷！</span>`, "var(--secondary)");
            playSound("quantum");
            pIcon.classList.add("icon-quantum");
            cIcon.classList.add("icon-quantum");
            pAura.classList.add("aura-quantum");
            cAura.classList.add("aura-quantum");
            triggerScreenEffect("fx-flash-purple", shouldShakeForPreset("quantum", false));
            triggerSciFiVFX("quantum", null);
        } else if (myQuantum) {
            logMsg(`${buildInlineIconHtml("staff")} <span>${safePName}【量子觸發】，高壓量子閃電逆轉奪取 1 分！</span>`, "var(--secondary)");
            playSound("quantum");
            pIcon.classList.add("icon-quantum");
            cIcon.classList.add("icon-shake");
            pAura.classList.add("aura-quantum");
            triggerScreenEffect("fx-flash-purple", shouldShakeForPreset("quantum", false));
            triggerSciFiVFX("quantum", "p-wrapper");
            showFloatingText("p-wrapper", "QUANTUM +1", "var(--secondary)");
        } else if (opQuantum) {
            logMsg(`${buildInlineIconHtml("staff")} <span>${safeOName}【量子觸發】，高壓量子閃電逆轉奪取 1 分！</span>`, "var(--danger)");
            playSound("quantum");
            cIcon.classList.add("icon-quantum");
            pIcon.classList.add("icon-shake");
            cAura.classList.add("aura-quantum");
            triggerScreenEffect("fx-flash-purple", shouldShakeForPreset("quantum", false));
            triggerSciFiVFX("quantum", "c-wrapper");
            showFloatingText("c-wrapper", "QUANTUM +1", "var(--danger)");
        } else {
            pIcon.classList.add("icon-tie");
            cIcon.classList.add("icon-tie");
            playSound("tie");
        }
    } else {
        applyCombatOutcomeVisuals({
            playerWon: myWin, effectType, dmgVal,
            safeOName, pIcon, cIcon, pAura, cAura
        });
    }

    gearLogs.forEach(entry => logMsg(formatGearLogEntry(entry), "var(--gold)"));
    if (myGearNet !== 0) showFloatingText("p-wrapper", `MODULE ${myGearNet > 0 ? "+" + myGearNet : myGearNet}`, myGearNet > 0 ? "var(--gold)" : "var(--danger)", CONFIG.EQUIP_FLOAT_DELAY_MS);
    if (opGearNet !== 0) showFloatingText("c-wrapper", `MODULE ${opGearNet > 0 ? "+" + opGearNet : opGearNet}`, opGearNet > 0 ? "var(--gold)" : "var(--danger)", CONFIG.EQUIP_FLOAT_DELAY_MS);

    const pChanged = newPScore !== gameState.pScore;
    const cChanged = newCScore !== gameState.cScore;
    gameState.pScore = newPScore;
    gameState.cScore = newCScore;
    updateScoreUI(pChanged, cChanged);
    gameState.roundNum = rNum + 1;

    const reachedEnd =
        gameState.pScore >= gameState.targetWins ||
        gameState.cScore >= gameState.targetWins;

    if (reachedEnd) {
        gameState.isGameOver = true;
        toggleButtons(false);
        registerTimeout(endGame, CONFIG.GAME_END_DELAY_MS);
    } else {
        registerTimeout(() => {
            resetArena();
            gameState.isBusy = false;
            gameState.isCalculatingRound = false;
            toggleButtons(true);
            checkPendingOnlineChoices();
        }, CONFIG.ROUND_RESET_DELAY_MS);
    }
}

function computeAndBroadcastOnlineRound(hostPayload, guestPayload, rNum) {
    if (!db || !gameState.roomCode) {
        showToast("雲端連線已中斷，無法結算連線回合！");
        gameState.isCalculatingRound = false;
        return;
    }
    if (!WasmBridge.isReady()) {
        showToast("WASM 核心尚未就緒，無法結算連線回合！");
        gameState.isCalculatingRound = false;
        return;
    }
    const rawHostChoice = typeof hostPayload === "object" && hostPayload !== null ? hostPayload.move : hostPayload;
    const rawGuestChoice = typeof guestPayload === "object" && guestPayload !== null ? guestPayload.move : guestPayload;
    const hostChoice = Object.hasOwn(MOVE_TO_IDX, rawHostChoice) ? rawHostChoice : MOVES_LIST[0];
    const guestChoice = Object.hasOwn(MOVE_TO_IDX, rawGuestChoice) ? rawGuestChoice : MOVES_LIST[0];
    let core;
    try {
        core = WasmBridge.resolveCombat({
            p1Move: MOVE_TO_IDX[hostChoice],
            p2Move: MOVE_TO_IDX[guestChoice],
            p1Action: 0,
            p2Action: 0,
            p1Overloaded: gameState.playerChar?.overloaded || 0,
            p1Energy: gameState.playerChar?.energy || 0,
            p1Quantum: gameState.playerChar?.quantum || 0,
            p2Overloaded: gameState.compChar?.overloaded || 0,
            p2Energy: gameState.compChar?.energy || 0,
            p2Quantum: gameState.compChar?.quantum || 0,
            p1Combo: gameState.pCombo,
            p2Combo: gameState.cCombo,
            aiStance: 0
        });
    } catch (err) {
        reportClientError("computeAndBroadcastOnlineRound:resolveCombat", err);
        gameState.isCalculatingRound = false;
        showToast("連線回合演算異常！");
        return;
    }
    const effectType = EFFECT_CODE_MAP[core.effectCode] || "none";
    const isStart = rNum === 1;
    let seedHash = 0x811c9dc5;
    const seedInput = `${gameState.roomCode}:${rNum}`;
    for (let i = 0; i < seedInput.length; i++) {
        seedHash ^= seedInput.charCodeAt(i);
        seedHash = Math.imul(seedHash, 0x01000193) >>> 0;
    }
    const onlineRng = (typeof SharedUtils !== "undefined" && typeof SharedUtils.createSeededRng === "function")
        ? SharedUtils.createSeededRng(seedHash)
        : (() => {
            let s = seedHash || 1;
            return () => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return (s >>> 0) / 4294967296; };
        })();
    const ctxH = { is_tie: core.isTie, win: core.p1Win, loss: core.p2Win, blocked: core.roundBlocked, is_start: isStart, rng: onlineRng };
    const ctxG = { is_tie: core.isTie, win: core.p2Win, loss: core.p1Win, blocked: core.roundBlocked, is_start: isStart, rng: onlineRng };
    const hGear = evaluateGearPure(gameState.playerEq, ctxH, gameState.playerName);
    const gGear = evaluateGearPure(gameState.compEq, ctxG, gameState.opponentName);
    const hostNetGear = hGear.act + gGear.opp;
    const guestNetGear = gGear.act + hGear.opp;
    const rawHostScore = gameState.pScore + core.p1Delta + hostNetGear;
    const rawGuestScore = gameState.cScore + core.p2Delta + guestNetGear;
    const newHostScore = Math.max(0, rawHostScore);
    const newGuestScore = Math.max(0, rawGuestScore);
    const resultPayload = {
        roundNum: rNum, hostChoice, guestChoice,
        isTie: core.isTie, hWin: core.p1Win, roundBlocked: core.roundBlocked,
        effectType, dmgVal: core.dmgVal, hGearLogs: hGear.logs, gGearLogs: gGear.logs,
        hostScore: newHostScore, guestScore: newGuestScore, hostGearNet: hostNetGear, guestGearNet: guestNetGear
    };
    db.ref(`rooms/${gameState.roomCode}/results/${rNum}`).transaction(cur => cur === null ? resultPayload : undefined).catch(err => {
        reportClientError("computeAndBroadcastOnlineRound", err);
        gameState.isCalculatingRound = false;
        showToast("回合結果同步失敗，系統將自動重試...");
        registerTimeout(checkPendingOnlineChoices, 1200);
    });
}

function renderSyncedOnlineRound(res) {
    DOM["pvp-waiting-msg"].style.display = "none";
    const rawMyChoice = gameState.isHost ? res.hostChoice : res.guestChoice;
    const rawOpChoice = gameState.isHost ? res.guestChoice : res.hostChoice;
    const myChoice = CHOICE_SVG_KEYS[rawMyChoice] ? rawMyChoice : MOVES_LIST[0];
    const opChoice = CHOICE_SVG_KEYS[rawOpChoice] ? rawOpChoice : MOVES_LIST[0];
    const myWin = (gameState.isHost && res.hWin) || (!gameState.isHost && !res.hWin && !res.isTie);
    const myQuantum = (gameState.isHost && res.effectType === "quantum_p1") || (!gameState.isHost && res.effectType === "quantum_p2");
    const opQuantum = (gameState.isHost && res.effectType === "quantum_p2") || (!gameState.isHost && res.effectType === "quantum_p1");

    if (myWin && !res.roundBlocked) {
        gameState.pCombo++;
        gameState.cCombo = 0;
        gameState.bestPlayerStreak = Math.max(gameState.bestPlayerStreak, gameState.pCombo);
    } else if (!res.isTie && !myWin && !res.roundBlocked) {
        gameState.cCombo++;
        gameState.pCombo = 0;
    } else {
        gameState.pCombo = 0;
        gameState.cCombo = 0;
    }

    const validEffect = Object.values(EFFECT_CODE_MAP).includes(res.effectType) ? res.effectType : "none";
    const safeHLogs = Array.isArray(res.hGearLogs) ? res.hGearLogs.slice(0, 4) : [];
    const safeGLogs = Array.isArray(res.gGearLogs) ? res.gGearLogs.slice(0, 4) : [];
    presentRoundVisuals({
        rNum: res.roundNum, myChoice, opChoice, isTie: !!res.isTie, myWin, effectType: validEffect,
        myQuantum, opQuantum, dmgVal: Math.max(0, Math.min(12, Math.round(Number(res.dmgVal) || 0))),
        gearLogs: [...safeHLogs, ...safeGLogs],
        myGearNet: gameState.isHost ? (res.hostGearNet || 0) : (res.guestGearNet || 0),
        opGearNet: gameState.isHost ? (res.guestGearNet || 0) : (res.hostGearNet || 0),
        newPScore: Math.min(gameState.pScore + 12, Math.max(0, Math.round(Number(gameState.isHost ? res.hostScore : res.guestScore) || 0))),
        newCScore: Math.min(gameState.cScore + 12, Math.max(0, Math.round(Number(gameState.isHost ? res.guestScore : res.hostScore) || 0)))
    });
}

function updateScoreUI(pBump = false, cBump = false) {
    const pScoreEl = DOM["p-score"];
    const cScoreEl = DOM["c-score"];
    if (pScoreEl) {
        pScoreEl.textContent = gameState.pScore;
        if (pBump) restartCssClass(pScoreEl, "score-bump");
    }
    if (cScoreEl) {
        cScoreEl.textContent = gameState.cScore;
        if (cBump) restartCssClass(cScoreEl, "score-bump");
    }
    const safeTargetWins = Math.max(1, Number(gameState.targetWins) || 1);
    const pPct = Math.min(100, Math.round((gameState.pScore / safeTargetWins) * 100));
    const cPct = Math.min(100, Math.round((gameState.cScore / safeTargetWins) * 100));
    if (DOM["p-progress-bar"]) DOM["p-progress-bar"].style.transform = `scaleX(${pPct / 100})`;
    if (DOM["c-progress-bar"]) DOM["c-progress-bar"].style.transform = `scaleX(${cPct / 100})`;
}

function endGame() {
    const resultScreen = document.getElementById("screen-result");
    if (resultScreen && resultScreen.classList.contains("active")) return;
    gameState.isBusy = false;
    gameState.isCalculatingRound = false;
    let title = "", desc = "", iconKey = "", resultClass = "";
    const pReachedWin = gameState.pScore >= gameState.targetWins;
    const cReachedWin = gameState.cScore >= gameState.targetWins;
    const isDraw = pReachedWin && cReachedWin;
    const pWon = pReachedWin && !cReachedWin;

    if (isDraw) {
        title = "戰術演算平手！";
        desc = "雙方同時達成決戰條件，戰力完全對等！";
        iconKey = "swords";
        resultClass = "result-icon-box result-tie";
        playSound("tie");
    } else if (pWon) {
        title = "最終戰術勝利！";
        desc = `恭喜指揮官【${gameState.playerName}】取得勝利！`;
        iconKey = "trophy";
        resultClass = "result-icon-box result-win";
        playSound("win");
    } else {
        title = "戰術行動失敗...";
        desc = `【${gameState.opponentName}】贏得本次對決！`;
        iconKey = "defeatSkull";
        resultClass = "result-icon-box result-lose";
        playSound("lose");
    }
    if (DOM["result-icon-use"]) DOM["result-icon-use"].setAttribute("href", `#icon-${iconKey}`);
    if (DOM["result-icon-box"]) DOM["result-icon-box"].className = resultClass;
    if (DOM["result-title"]) DOM["result-title"].textContent = title;
    if (DOM["result-desc"]) DOM["result-desc"].textContent = desc;
    cleanupFirebaseListeners();
    if (DOM["btn-rematch"]) {
        DOM["btn-rematch"].style.display = gameState.gameMode === "pve" ? "inline-flex" : "none";
    }
    showScreen("screen-result");
    WasmRenderer.spawnEffectWave(null, isDraw ? "quantum" : (pWon ? "overloaded" : "attack"));
}

function selectCardOption(listEl, cardEl) {
    if (!listEl || !cardEl) return;
    listEl.querySelectorAll(".card.selected").forEach(x => {
        x.classList.remove("selected");
        x.setAttribute("aria-selected", "false");
    });
    cardEl.classList.add("selected");
    cardEl.setAttribute("aria-selected", "true");
    cardEl.scrollIntoView({ behavior: "smooth", block: "nearest" });
}

function randomPickChar() {
    const id = String(Math.floor(Math.random() * CONFIG.TOTAL_CHARS) + 1);
    const card = document.getElementById(`char-card-${id}`);
    if (!card || !DOM["char-list"]) return;
    playSound("click");
    gameState.tempSelectedCharId = id;
    selectCardOption(DOM["char-list"], card);
    if (DOM["btn-next-char"]) DOM["btn-next-char"].disabled = false;
}

function randomPickPrefix() {
    const idx = Math.floor(Math.random() * PREFIX_EFFECTS.length);
    const card = document.getElementById(`prefix-card-${idx}`);
    if (!card || !DOM["equip-prefix-list"]) return;
    playSound("click");
    gameState.tempSelectedPrefixIndex = idx;
    selectCardOption(DOM["equip-prefix-list"], card);
    if (DOM["btn-next-prefix"]) DOM["btn-next-prefix"].disabled = false;
}

function randomPickEquip() {
    if (gameState.tempSelectedPrefixIndex === null) return;
    const startId = gameState.tempSelectedPrefixIndex * CONFIG.EQUIPS_PER_PREFIX + 1;
    const eqId = startId + Math.floor(Math.random() * CONFIG.EQUIPS_PER_PREFIX);
    const card = document.getElementById(`equip-card-${eqId}`);
    if (!card || !DOM["equip-detail-list"]) return;
    playSound("click");
    gameState.tempSelectedEquipId = eqId;
    selectCardOption(DOM["equip-detail-list"], card);
    if (DOM["btn-next-equip"]) DOM["btn-next-equip"].disabled = false;
}

function startRematch() {
    if (gameState.gameMode !== "pve") return resetGame();
    playSound("click");
    clearAllTimers();
    if (DOM["battle-log"]) DOM["battle-log"].innerHTML = "";
    if (DOM["win-error-msg"]) DOM["win-error-msg"].textContent = "";
    if (DOM["pvp-waiting-msg"]) DOM["pvp-waiting-msg"].style.display = "none";
    resetArena();
    startCountdownPhase();
}

function resetGame() {
    playSound("click");
    clearAllTimers();
    abortOnlineRoomAndLeave();
    const savedSettings = Object.assign({}, gameState.settings);
    gameState = createInitialState(gameState.playerName, gameState.customConfig);
    gameState.settings = savedSettings;
    syncCustomSwitchUI();
    applyVfxMode();
    toggleButtons(true);
    if (DOM["battle-log"]) DOM["battle-log"].innerHTML = "";
    resetArena();
    showScreen("screen-mode-type");
    AudioManager.stopAllBGM();
    playBGM("lobby");
}

function handleActionDispatch(actionEl) {
    const action = actionEl.getAttribute("data-action");
    switch (action) {
        case "go-back": goBack(actionEl.getAttribute("data-from")); break;
        case "set-mode": setGameMode(actionEl.getAttribute("data-mode")); break;
        case "create-room": createOnlineRoom(); break;
        case "join-room": joinOnlineRoom(); break;
        case "host-start-game": hostStartGame(); break;
        case "toggle-switch": toggleSwitch(actionEl.getAttribute("data-switch")); break;
        case "toggle-vfx": toggleVfxSetting(); break;
        case "confirm-custom": confirmCustomMatch(); break;
        case "confirm-char": confirmCharSelection(); break;
        case "confirm-prefix": confirmPrefixSelection(); break;
        case "confirm-equip": proceedAfterSetup(); break;
        case "play-round": playRound(actionEl.getAttribute("data-choice")); break;
        case "random-char": randomPickChar(); break;
        case "random-prefix": randomPickPrefix(); break;
        case "random-equip": randomPickEquip(); break;
        case "rematch": startRematch(); break;
        case "reset-game": resetGame(); break;
        case "open-settings":
            playSound("click");
            UIManager.openModal("modal-settings");
            break;
        case "close-modal":
            playSound("click");
            UIManager.closeModal(actionEl.getAttribute("data-target"));
            break;
    }
}

let globalEventsBound = false;
function bindGlobalEvents() {
    if (globalEventsBound) return;
    globalEventsBound = true;
    document.addEventListener("click", e => {
        const targetEl = e.target instanceof Element ? e.target : null;
        if (!targetEl) return;
        const lobbyLink = targetEl.closest(".hud-link-btn");
        if (lobbyLink && gameState.gameMode === "pvp_online" && gameState.roomCode) {
            abortOnlineRoomAndLeave();
        }
        if (targetEl.classList.contains("modal-overlay")) {
            playSound("click");
            UIManager.closeModal(targetEl.id);
            return;
        }
        const actionEl = targetEl.closest("[data-action]");
        if (actionEl) {
            if (actionEl.disabled) return;
            handleActionDispatch(actionEl);
            return;
        }
        const charCard = targetEl.closest(".card[data-char-id]");
        if (charCard && DOM["char-list"]) {
            playSound("click");
            gameState.tempSelectedCharId = charCard.getAttribute("data-char-id");
            selectCardOption(DOM["char-list"], charCard);
            if (DOM["btn-next-char"]) DOM["btn-next-char"].disabled = false;
            return;
        }
        const prefixCard = targetEl.closest(".card[data-prefix-idx]");
        if (prefixCard && DOM["equip-prefix-list"]) {
            playSound("click");
            gameState.tempSelectedPrefixIndex = parseInt(prefixCard.getAttribute("data-prefix-idx"), 10);
            selectCardOption(DOM["equip-prefix-list"], prefixCard);
            if (DOM["btn-next-prefix"]) DOM["btn-next-prefix"].disabled = false;
            return;
        }
        const equipCard = targetEl.closest(".card[data-equip-id]");
        if (equipCard && DOM["equip-detail-list"]) {
            playSound("click");
            gameState.tempSelectedEquipId = parseInt(equipCard.getAttribute("data-equip-id"), 10);
            selectCardOption(DOM["equip-detail-list"], equipCard);
            if (DOM["btn-next-equip"]) DOM["btn-next-equip"].disabled = false;
        }
    });

    document.addEventListener("keydown", e => {
        if (e.isComposing || e.keyCode === 229) return;
        if (e.key === "Escape") {
            ["modal-settings"].forEach(id => UIManager.closeModal(id));
            return;
        }
        const targetEl = e.target instanceof Element ? e.target : null;
        if (targetEl) {
            if (e.key === "Enter" && targetEl.id === "room-code-input") { e.preventDefault(); joinOnlineRoom(); return; }
            if (e.key === "Enter" && targetEl.id === "custom-target-wins") { e.preventDefault(); confirmCustomMatch(); return; }
            if ((e.key === "Enter" || e.key === " ") && targetEl.matches('[role="switch"][data-action="toggle-switch"]')) {
                e.preventDefault();
                toggleSwitch(targetEl.getAttribute("data-switch"));
                return;
            }
            if ((e.key === "Enter" || e.key === " ") && targetEl.matches('[role="switch"][data-action="toggle-vfx"]')) {
                e.preventDefault();
                toggleVfxSetting();
                return;
            }
            if ((e.key === "Enter" || e.key === " ") && targetEl.matches('.card[role="option"]')) {
                e.preventDefault();
                targetEl.click();
                return;
            }
            if (targetEl.tagName === "INPUT" || targetEl.tagName === "TEXTAREA") return;
        }

        if (e.ctrlKey || e.metaKey || e.altKey) return;
        const hasOpenModal = ["modal-settings"].some(id => {
            const el = document.getElementById(id);
            return el && !el.hidden;
        });
        if (hasOpenModal) return;
        const battleActive = document.getElementById("screen-battle")?.classList.contains("active");
        if (!battleActive) return;
        if (e.key === "1") playRound("剪刀");
        else if (e.key === "2") playRound("石頭");
        else if (e.key === "3") playRound("布");
    });

    const bgmSlider = document.getElementById("setting-bgm-vol");
    const sfxSlider = document.getElementById("setting-sfx-vol");
    const fpsSlider = document.getElementById("setting-fps-limit");
    const fpsValueEl = document.getElementById("setting-fps-value");
    const bgmValueEl = document.getElementById("setting-bgm-value");
    const sfxValueEl = document.getElementById("setting-sfx-value");
    if (bgmSlider) {
        bgmSlider.addEventListener("input", () => {
            const level = Math.max(0, Math.min(10, Math.round(Number(bgmSlider.value) || 0)));
            bgmSlider.value = String(level);
            gameState.settings.bgmVol = level / 10;
            if (bgmValueEl) bgmValueEl.textContent = `${level} / 10`;
            AudioManager.setVolumes({ bgm: gameState.settings.bgmVol });
            scheduleSaveUserPrefs();
        });
        bgmSlider.addEventListener("change", saveUserPrefs);
    }
    if (sfxSlider) {
        sfxSlider.addEventListener("input", () => {
            const level = Math.max(0, Math.min(10, Math.round(Number(sfxSlider.value) || 0)));
            sfxSlider.value = String(level);
            gameState.settings.sfxVol = level / 10;
            if (sfxValueEl) sfxValueEl.textContent = `${level} / 10`;
            AudioManager.setVolumes({ sfx: gameState.settings.sfxVol });
            scheduleSaveUserPrefs();
        });
        sfxSlider.addEventListener("change", saveUserPrefs);
    }
    if (fpsSlider) {
        fpsSlider.addEventListener("input", () => {
            const tier = normalizeFpsTier(fpsSlider.value);
            fpsSlider.value = String(tier);
            gameState.settings.targetFps = tier;
            if (fpsValueEl) fpsValueEl.textContent = `${tier} FPS`;
            scheduleSaveUserPrefs();
        });
        fpsSlider.addEventListener("change", saveUserPrefs);
    }
    const winInput = DOM["custom-target-wins"];
    if (winInput) winInput.addEventListener("input", () => {
        const errTip = DOM["win-error-msg"];
        const v = parseInt(winInput.value, 10);
        if (winInput.value.trim() === "" || isNaN(v) || v < CONFIG.MIN_WINS || v > CONFIG.MAX_WINS) {
            winInput.classList.add("input-invalid");
            if (errTip) errTip.textContent = `請輸入 ${CONFIG.MIN_WINS} ~ ${CONFIG.MAX_WINS} 分`;
        } else {
            winInput.classList.remove("input-invalid");
            if (errTip) errTip.textContent = "";
        }
    });
}

document.addEventListener("DOMContentLoaded", async () => {
    try {
    cacheDomElements();
    WasmRenderer.init();
    loadUserPrefs();
    buildSvgSprite();
    bindGlobalEvents();
    playBGM("lobby");
    const unlockLobbyBgm = () => {
        const inBattle = document.getElementById("screen-battle")?.classList.contains("active")
            || document.getElementById("screen-countdown")?.classList.contains("active");
        const targetBgm = inBattle ? "battle" : "lobby";
        Promise.resolve(playBGM(targetBgm)).then(ok => {
            if (ok) {
                document.removeEventListener("pointerdown", unlockLobbyBgm);
                document.removeEventListener("keydown", unlockLobbyBgm);
            }
        });
    };
    document.addEventListener("pointerdown", unlockLobbyBgm);
    document.addEventListener("keydown", unlockLobbyBgm);

    document.addEventListener("visibilitychange", () => {
        if (!document.hidden && gameState.settings.vfxEnabled) WasmRenderer.start();
    });
    window.addEventListener("pagehide", () => {
        if (prefsSaveTimerId !== null) {
            clearTimeout(prefsSaveTimerId);
            prefsSaveTimerId = null;
            saveUserPrefs();
        }
        if (toastTimeoutId) { clearTimeout(toastTimeoutId); toastTimeoutId = null; }
        if (logScrollRafId !== null) { cancelAnimationFrame(logScrollRafId); logScrollRafId = null; }
        clearAllTimers();
        WasmRenderer.stop();
        if (gameState.gameMode === "pvp_online" && gameState.roomCode) {
            wasDisconnectedOnPageHide = true;
            abortOnlineRoomAndLeave();
        } else {
            cleanupFirebaseListeners();
        }
        AudioManager.stopAllBGM();
        AudioManager.suspendContext();
    });
    window.addEventListener("pageshow", e => {
        if (!e.persisted) return;
        loadUserPrefs();
        if (wasDisconnectedOnPageHide || (gameState.gameMode === "pvp_online" && gameState.roomCode)) {
            wasDisconnectedOnPageHide = false;
            abortOnlineRoomAndLeave();
            gameState.isBusy = false;
            gameState.isCalculatingRound = false;
            toggleButtons(true);
            showScreen("screen-online-lobby");
            showToast("離開頁面已中斷戰術艙連線，請重新建立或加入房間。");
            playBGM("lobby");
            return;
        }
        if (document.getElementById("screen-countdown")?.classList.contains("active")) {
            startCountdownPhase();
            return;
        }
        if (gameState.isGameOver && !document.getElementById("screen-result")?.classList.contains("active")) {
            endGame();
        } else if (gameState.isBusy && !gameState.isGameOver) {
            gameState.isBusy = false;
            gameState.isCalculatingRound = false;
            resetArena();
            toggleButtons(true);
        }
        const inBattle = document.getElementById("screen-battle")?.classList.contains("active")
            || document.getElementById("screen-countdown")?.classList.contains("active");
        playBGM(inBattle ? "battle" : "lobby");
    });

    const wasmOk = await WasmBridge.load();
    if (wasmOk) {
        WasmBridge.initEngine(window.innerWidth, window.innerHeight, Date.now() >>> 0);
        await MapLoader.loadResources();
        if (gameState.settings.vfxEnabled) WasmRenderer.start();
    } else {
        showToast("提示：請透過 HTTP 伺服器執行專案以載入 wasm/game.wasm");
    }
    } catch (err) {
        reportClientError("DOMContentLoaded", err);
        showToast("系統初始化發生異常，請重新整理頁面！");
    }
});
