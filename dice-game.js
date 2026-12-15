"use strict";

(() => {
    const PREFS_STORAGE_KEY = "tactical_rps_prefs_v1";
    const MAP_LENGTH = 20;
    const TARGET_STEPS = 40;
    const MAX_LOGS = 80;

    const MAP_EVENTS = Object.freeze([
        "出發點", "平地", "機會", "平地", "命運", "平地", "許願池", "平地", "機會", "平地",
        "命運", "平地", "平地", "許願池", "平地", "機會", "平地", "命運", "平地", "許願池"
    ]);

    const SKILL_META = Object.freeze({
        "1": { key: "purple", name: "魔法紫", duration: 3, badgeClass: "buff-purple" },
        "2": { key: "blue", name: "星空藍", duration: 1, badgeClass: "buff-blue" },
        "3": { key: "red", name: "勇氣紅", duration: 1, badgeClass: "buff-red" },
        "4": { key: "gold", name: "幸運金", duration: 3, badgeClass: "buff-gold" }
    });

    const FLASH_CLASSES = ["fx-flash-red", "fx-flash-cyan", "fx-flash-gold", "fx-flash-purple"];
    const VFX_MODES = ["vfx-dice-double", "vfx-dice-chance", "vfx-dice-fate", "vfx-dice-skill"];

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
    const deviceProfile = detectDeviceProfile();

    const state = {
        playerName: "未知指揮官",
        settings: { bgmVol: 1.0, sfxVol: 1.0, vfxEnabled: deviceProfile.vfxEnabled, targetFps: deviceProfile.targetFps },
        pSteps: 0,
        cSteps: 0,
        roundNum: 1,
        isBusy: false,
        isGameOver: false,
        selectedSkill: null,
        inventory: { "1": 1, "2": 1, "3": 1, "4": 1 },
        activeSkills: { purple: 0, blue: 0, red: 0, gold: 0 }
    };

    let vfxTimer = null;
    let toastTimer = null;
    let roundTimer = null;
    let resultTimer = null;
    let lastBoardPPos = -1;
    let lastBoardCPos = -1;
    const pingTimers = new Set();

    function clearMatchTimers() {
        if (roundTimer) { clearTimeout(roundTimer); roundTimer = null; }
        if (resultTimer) { clearTimeout(resultTimer); resultTimer = null; }
        if (vfxTimer) { clearTimeout(vfxTimer); vfxTimer = null; }
        pingTimers.forEach(t => clearTimeout(t));
        pingTimers.clear();
        document.querySelectorAll(".board-tile.tile-step-ping").forEach(el => { cancelCssAnim(el); el.classList.remove("tile-step-ping"); });
        const calloutEl = document.getElementById("dice-arena-callout"); cancelCssAnim(calloutEl); calloutEl?.classList.remove("show");
        const stageEl = document.getElementById("dice-vfx-stage"); cancelCssAnim(stageEl); stageEl?.classList.remove(...VFX_MODES);
        const flashEl = document.getElementById("fx-flash-layer"); cancelCssAnim(flashEl); flashEl?.classList.remove(...FLASH_CLASSES);
        const gcEl = document.getElementById("game-container"); cancelCssAnim(gcEl); gcEl?.classList.remove("shake-screen");
    }

    function normalizeFpsTier(val) {
        const n = Number(val);
        if (!Number.isFinite(n)) return 45;
        if (n <= 37) return 30;
        if (n >= 53) return 60;
        return 45;
    }

    function randDie() {
        if (window.crypto && typeof window.crypto.getRandomValues === "function") {
            const buf = new Uint32Array(1);
            const limit = 0xFFFFFFFF - (0xFFFFFFFF % 6);
            do {
                window.crypto.getRandomValues(buf);
            } while (buf[0] >= limit);
            return (buf[0] % 6) + 1;
        }
        return Math.floor(Math.random() * 6) + 1;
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

    function buildDieSvg(value) {
        const pipCoords = {
            1: [[24, 24]],
            2: [[14, 14], [34, 34]],
            3: [[14, 14], [24, 24], [34, 34]],
            4: [[14, 14], [34, 14], [14, 34], [34, 34]],
            5: [[14, 14], [34, 14], [24, 24], [14, 34], [34, 34]],
            6: [[14, 12], [34, 12], [14, 24], [34, 24], [14, 36], [34, 36]]
        };
        const coords = pipCoords[value];
        if (!coords) {
            return `<svg viewBox="0 0 48 48" aria-hidden="true"><text x="24" y="31" text-anchor="middle" fill="currentColor" font-size="22" font-weight="800">?</text></svg>`;
        }
        const circles = coords.map(([cx, cy]) => `<circle cx="${cx}" cy="${cy}" r="4.2" fill="currentColor"/>`).join("");
        return `<svg viewBox="0 0 48 48" aria-hidden="true">${circles}</svg>`;
    }

    const StarRenderer = (() => {
        const STAR_COLORS = ["#A855F7", "#FACC15", "#34D399", "#F472B6"];
        let canvas = null, ctx = null, w = 960, h = 540, rafId = null, resizeRaf = null, isInitialized = false, lastTs = 0;
        const stars = [];
        const starsByColor = new Map(STAR_COLORS.map(c => [c, []]));

        function resize() {
            if (!canvas || !ctx) return;
            const dpr = Math.min(window.devicePixelRatio || 1, deviceProfile.maxDpr);
            w = Math.max(1, window.innerWidth || 960);
            h = Math.max(1, window.innerHeight || 540);
            canvas.width = Math.round(w * dpr);
            canvas.height = Math.round(h * dpr);
            ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        }

        function init() {
            if (isInitialized) return;
            canvas = document.getElementById("bg-particles");
            if (!canvas) return;
            isInitialized = true;
            ctx = canvas.getContext("2d");
            resize();
            stars.length = 0;
            STAR_COLORS.forEach(c => starsByColor.get(c).length = 0);
            for (let i = 0; i < deviceProfile.starCount; i++) {
                const color = STAR_COLORS[i % STAR_COLORS.length];
                const star = {
                    x: Math.random() * w,
                    y: Math.random() * h,
                    vx: (Math.random() - 0.5) * 26,
                    vy: (Math.random() - 0.5) * 26,
                    r: 1.4 + (i % 3) * 0.7,
                    color
                };
                stars.push(star);
                starsByColor.get(color).push(star);
            }
            window.addEventListener("resize", () => {
                if (resizeRaf !== null) return;
                resizeRaf = requestAnimationFrame(() => {
                    resizeRaf = null;
                    resize();
                });
            }, { passive: true });
        }

        function loop(ts) {
            if (!state.settings.vfxEnabled) {
                stop();
                return;
            }
            if (document.hidden) {
                rafId = null;
                return;
            }
            const interval = 1000 / normalizeFpsTier(state.settings.targetFps);
            const elapsed = ts - lastTs;
            if (elapsed >= interval - 0.5) {
                const dt = Math.min(0.05, Math.max(0.001, elapsed / 1000));
                lastTs = ts;
                if (ctx) {
                    ctx.clearRect(0, 0, w, h);
                    for (const p of stars) {
                        p.x = (p.x + p.vx * dt + w) % w;
                        p.y = (p.y + p.vy * dt + h) % h;
                    }
                    for (const [color, group] of starsByColor.entries()) {
                        if (group.length === 0) continue;
                        ctx.fillStyle = color;
                        ctx.globalAlpha = 0.16;
                        ctx.beginPath();
                        for (const p of group) {
                            ctx.moveTo(p.x + p.r * 2.4, p.y);
                            ctx.arc(p.x, p.y, p.r * 2.4, 0, Math.PI * 2);
                        }
                        ctx.fill();
                        ctx.globalAlpha = 0.52;
                        ctx.beginPath();
                        for (const p of group) {
                            ctx.moveTo(p.x + p.r, p.y);
                            ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
                        }
                        ctx.fill();
                    }
                    ctx.globalAlpha = 1;
                }
            }
            rafId = requestAnimationFrame(loop);
        }

        function start() {
            if (rafId !== null || !state.settings.vfxEnabled) return;
            lastTs = performance.now();
            rafId = requestAnimationFrame(loop);
        }

        function stop() {
            if (rafId !== null) {
                cancelAnimationFrame(rafId);
                rafId = null;
            }
            if (resizeRaf !== null) {
                cancelAnimationFrame(resizeRaf);
                resizeRaf = null;
            }
            if (ctx) ctx.clearRect(0, 0, w, h);
        }

        return { init, start, stop };
    })();

    function saveUserPrefs() {
        try {
            localStorage.setItem(PREFS_STORAGE_KEY, JSON.stringify({
                playerName: state.playerName,
                settings: state.settings
            }));
        } catch (_) {}
    }

    function applyVfxMode() {
        const isHigh = !!state.settings.vfxEnabled;
        document.body.classList.toggle("vfx-high", isHigh);
        document.body.classList.toggle("vfx-standard", !isHigh);
        const sw = document.getElementById("setting-vfx-switch");
        if (sw) {
            sw.classList.toggle("active", isHigh);
            sw.setAttribute("aria-checked", String(isHigh));
        }
        if (isHigh) {
            StarRenderer.start();
        } else {
            if (vfxTimer) { clearTimeout(vfxTimer); vfxTimer = null; }
            StarRenderer.stop();
            const calloutEl = document.getElementById("dice-arena-callout"); cancelCssAnim(calloutEl); calloutEl?.classList.remove("show");
            const stageEl = document.getElementById("dice-vfx-stage"); cancelCssAnim(stageEl); stageEl?.classList.remove(...VFX_MODES);
            const flashEl = document.getElementById("fx-flash-layer"); cancelCssAnim(flashEl); flashEl?.classList.remove(...FLASH_CLASSES);
            const gcEl = document.getElementById("game-container"); cancelCssAnim(gcEl); gcEl?.classList.remove("shake-screen");
        }
    }

    function loadUserPrefs() {
        document.body.classList.toggle("device-low", deviceProfile.tier === "low");
        try {
            const raw = localStorage.getItem(PREFS_STORAGE_KEY);
            if (raw) {
                const parsed = JSON.parse(raw);
                if (parsed && typeof parsed === "object") {
                    if (typeof parsed.playerName === "string" && parsed.playerName.trim()) {
                        state.playerName = parsed.playerName.trim().slice(0, 16);
                    }
                    if (parsed.settings && typeof parsed.settings === "object") {
                        const s = parsed.settings;
                        if (Number.isFinite(s.bgmVol)) state.settings.bgmVol = Math.round(Math.max(0, Math.min(1, s.bgmVol)) * 10) / 10;
                        if (Number.isFinite(s.sfxVol)) state.settings.sfxVol = Math.round(Math.max(0, Math.min(1, s.sfxVol)) * 10) / 10;
                        if (typeof s.vfxEnabled === "boolean") state.settings.vfxEnabled = s.vfxEnabled;
                        if (s.targetFps !== undefined) state.settings.targetFps = normalizeFpsTier(s.targetFps);
                    }
                }
            }
        } catch (_) {}

        AudioManager.setVolumes({ bgm: state.settings.bgmVol, sfx: state.settings.sfxVol });
        const bgmLvl = Math.round(state.settings.bgmVol * 10);
        const sfxLvl = Math.round(state.settings.sfxVol * 10);
        const bgmSlider = document.getElementById("setting-bgm-vol");
        const sfxSlider = document.getElementById("setting-sfx-vol");
        const bgmVal = document.getElementById("setting-bgm-value");
        const sfxVal = document.getElementById("setting-sfx-value");
        const fpsSlider = document.getElementById("setting-fps-limit");
        const fpsVal = document.getElementById("setting-fps-value");
        if (bgmSlider) bgmSlider.value = String(bgmLvl);
        if (sfxSlider) sfxSlider.value = String(sfxLvl);
        if (bgmVal) bgmVal.textContent = `${bgmLvl} / 10`;
        if (sfxVal) sfxVal.textContent = `${sfxLvl} / 10`;
        if (fpsSlider) fpsSlider.value = String(state.settings.targetFps);
        if (fpsVal) fpsVal.textContent = `${state.settings.targetFps} FPS`;
        applyVfxMode();
    }

    function showToast(msg) {
        const el = document.getElementById("hud-toast");
        const textEl = document.getElementById("hud-toast-text");
        if (!el || !textEl) return;
        textEl.textContent = msg;
        el.hidden = false;
        if (toastTimer) clearTimeout(toastTimer);
        toastTimer = setTimeout(() => { el.hidden = true; }, 2600);
    }

    function showScreen(id) {
        document.querySelectorAll(".screen").forEach(s => s.classList.remove("active"));
        const target = document.getElementById(id);
        if (target) target.classList.add("active");
    }

    function triggerVfx(mode, flashClass, shake = false) {
        if (!state.settings.vfxEnabled) return;
        const flash = document.getElementById("fx-flash-layer");
        const container = document.getElementById("game-container");
        const stage = document.getElementById("dice-vfx-stage");
        if (flash && flashClass) {
            flash.classList.remove(...FLASH_CLASSES);
            restartCssClass(flash, flashClass);
        }
        if (container && shake) {
            restartCssClass(container, "shake-screen");
        }
        if (stage && mode) {
            stage.classList.remove(...VFX_MODES);
            restartCssClass(stage, `vfx-dice-${mode}`);
            if (vfxTimer) clearTimeout(vfxTimer);
            vfxTimer = setTimeout(() => { stage.classList.remove(...VFX_MODES); }, 880);
        }
    }

    let diceLogScrollRaf = null;
    function appendLog(text, color = "var(--text-muted)") {
        const logBox = document.getElementById("dice-log");
        if (!logBox) return;
        const row = document.createElement("div");
        row.textContent = text;
        row.style.color = color;
        logBox.appendChild(row);
        while (logBox.children.length > MAX_LOGS) logBox.removeChild(logBox.firstChild);
        if (diceLogScrollRaf === null) {
            diceLogScrollRaf = requestAnimationFrame(() => {
                diceLogScrollRaf = null;
                logBox.scrollTop = logBox.scrollHeight;
            });
        }
    }

    function buildBoard() {
        lastBoardPPos = -1;
        lastBoardCPos = -1;
        const grid = document.getElementById("orbital-board-grid");
        if (!grid) return;
        grid.innerHTML = "";
        const frag = document.createDocumentFragment();
        MAP_EVENTS.forEach((evName, idx) => {
            const tile = document.createElement("div");
            let typeCls = "tile-plain";
            if (evName === "出發點") typeCls = "tile-start";
            else if (evName === "機會") typeCls = "tile-chance";
            else if (evName === "命運") typeCls = "tile-fate";
            else if (evName === "許願池") typeCls = "tile-wish";
            tile.className = `board-tile ${typeCls}`;
            tile.id = `board-tile-${idx}`;
            tile.innerHTML = `<span class="tile-idx">${String(idx).padStart(2, "0")}</span><span class="tile-name">${evName}</span><div class="tile-tokens" id="tile-tokens-${idx}"></div>`;
            frag.appendChild(tile);
        });
        grid.appendChild(frag);
    }

    function updateBoardAndScoreUI() {
        const pPos = state.pSteps % MAP_LENGTH;
        const cPos = state.cSteps % MAP_LENGTH;
        const pLap = Math.min(2, Math.floor(state.pSteps / MAP_LENGTH) + 1);
        const cLap = Math.min(2, Math.floor(state.cSteps / MAP_LENGTH) + 1);

        const pNameEl = document.getElementById("dp-name");
        const pStepsEl = document.getElementById("dp-steps");
        const cStepsEl = document.getElementById("dc-steps");
        const pLapEl = document.getElementById("dp-lap");
        const cLapEl = document.getElementById("dc-lap");
        const pProg = document.getElementById("dp-progress");
        const cProg = document.getElementById("dc-progress");

        if (pNameEl) pNameEl.textContent = state.playerName;
        if (pStepsEl) pStepsEl.textContent = `${state.pSteps} / ${TARGET_STEPS}`;
        if (cStepsEl) cStepsEl.textContent = `${state.cSteps} / ${TARGET_STEPS}`;
        if (pLapEl) pLapEl.innerHTML = `<span class="badge-pill">第 ${pLap} 圈 · ${MAP_EVENTS[pPos]} (${pPos})</span>`;
        if (cLapEl) cLapEl.innerHTML = `<span class="badge-pill">第 ${cLap} 圈 · ${MAP_EVENTS[cPos]} (${cPos})</span>`;
        const safeTargetSteps = Math.max(1, TARGET_STEPS);
        if (pProg) pProg.style.transform = `scaleX(${Math.min(1, Math.max(0, state.pSteps / safeTargetSteps))})`;
        if (cProg) cProg.style.transform = `scaleX(${Math.min(1, Math.max(0, state.cSteps / safeTargetSteps))})`;

        const dirtyTiles = new Set([pPos, cPos]);
        if (lastBoardPPos >= 0) dirtyTiles.add(lastBoardPPos);
        if (lastBoardCPos >= 0) dirtyTiles.add(lastBoardCPos);
        dirtyTiles.forEach(i => {
            const tile = document.getElementById(`board-tile-${i}`);
            const tokens = document.getElementById(`tile-tokens-${i}`);
            if (!tile || !tokens) return;
            const hasP = i === pPos;
            const hasC = i === cPos;
            tile.classList.toggle("has-player", hasP);
            tile.classList.toggle("has-ai", hasC);
            let html = "";
            if (hasP) html += `<span class="token-pin player" title="玩家位置"></span>`;
            if (hasC) html += `<span class="token-pin ai" title="電腦位置"></span>`;
            tokens.innerHTML = html;
        });
        lastBoardPPos = pPos;
        lastBoardCPos = cPos;
    }

    function updateSkillsUI() {
        Object.entries(SKILL_META).forEach(([id, meta]) => {
            const btn = document.getElementById(`skill-btn-${id}`);
            const cnt = document.getElementById(`skill-cnt-${id}`);
            const left = state.inventory[id];
            if (cnt) cnt.textContent = `剩 ${left} 次`;
            if (btn) {
                btn.disabled = left <= 0 || state.isBusy || state.isGameOver;
                btn.classList.toggle("selected", state.selectedSkill === id);
            }
        });

        const hintEl = document.getElementById("selected-skill-hint");
        if (hintEl) {
            hintEl.textContent = (state.selectedSkill && Object.hasOwn(SKILL_META, state.selectedSkill))
                ? `本回合將發動：【${SKILL_META[state.selectedSkill].name}】`
                : "目前：不使用技能";
        }

        const buffsEl = document.getElementById("dice-active-buffs");
        if (buffsEl) {
            const chips = [];
            Object.values(SKILL_META).forEach(meta => {
                const rem = state.activeSkills[meta.key];
                if (rem > 0) {
                    chips.push(`<span class="buff-chip ${meta.badgeClass}">${meta.name} 剩 ${rem} 回合</span>`);
                }
            });
            buffsEl.innerHTML = chips.length ? chips.join("") : "<span>目前無生效技能</span>";
        }
    }

    function showArenaCallout(text, color = "var(--gold)") {
        const el = document.getElementById("dice-arena-callout");
        if (!el) return;
        el.textContent = text;
        el.style.color = color;
        restartCssClass(el, "show");
    }

    function pingBoardTile(stepIdx) {
        const tile = document.getElementById(`board-tile-${stepIdx % MAP_LENGTH}`);
        if (!tile) return;
        restartCssClass(tile, "tile-step-ping");
        const timerId = setTimeout(() => {
            pingTimers.delete(timerId);
            tile.classList.remove("tile-step-ping");
        }, 320);
        pingTimers.add(timerId);
    }

    function scheduleSecondaryVfx(fn, delay = 400) {
        const timerId = setTimeout(() => {
            pingTimers.delete(timerId);
            fn();
        }, delay);
        pingTimers.add(timerId);
    }

    function applyTileEvent(who) {
        const isPlayer = who === "player";
        const stepKey = isPlayer ? "pSteps" : "cSteps";
        if (state[stepKey] >= TARGET_STEPS) return;
        const actorLabel = isPlayer ? state.playerName : "軌道電腦";
        const currentEvent = MAP_EVENTS[state[stepKey] % MAP_LENGTH];
        appendLog(`${actorLabel}停留地形：【${currentEvent}】`, "var(--text)");
        if (currentEvent === "機會") {
            state[stepKey] += 3;
            pingBoardTile(state[stepKey]);
            appendLog(`-> ${actorLabel}抽到機會卡：好風憑藉力，額外前進 3 步！`, isPlayer ? "var(--gold)" : "var(--danger)");
            AudioManager.playSound("dice_chance");
            scheduleSecondaryVfx(() => {
                triggerVfx("chance", "fx-flash-cyan", false);
                showArenaCallout(isPlayer ? "機會卡！額外 +3 步" : "電腦機會卡！額外 +3 步", isPlayer ? "var(--success)" : "var(--danger)");
            }, 400);
        } else if (currentEvent === "命運") {
            state[stepKey] = Math.max(0, state[stepKey] - 2);
            pingBoardTile(state[stepKey]);
            appendLog(`-> ${actorLabel}踩到香蕉皮：倒退 2 步！`, isPlayer ? "var(--danger)" : "var(--success)");
            AudioManager.playSound("dice_fate");
            scheduleSecondaryVfx(() => {
                triggerVfx("fate", "fx-flash-red", false);
                showArenaCallout(isPlayer ? "命運事件！倒退 2 步" : "電腦命運事件！倒退 2 步", isPlayer ? "var(--danger)" : "var(--success)");
            }, 400);
        } else if (currentEvent === "許願池") {
            appendLog(`-> ${actorLabel}抵達許願池，軌道能量平穩充能中。`, "var(--secondary)");
        }
    }

    function setDieFace(elId, value, isDouble = false, animate = false) {
        const el = document.getElementById(elId);
        if (!el) return;
        el.innerHTML = buildDieSvg(value);
        el.classList.toggle("die-double", isDouble);
        if (animate) {
            restartCssClass(el, "die-rolling");
        } else {
            cancelCssAnim(el);
            el.classList.remove("die-rolling");
        }
    }

    function startDiceMatch() {
        clearMatchTimers();
        state.pSteps = 0;
        state.cSteps = 0;
        state.roundNum = 1;
        state.isBusy = false;
        state.isGameOver = false;
        state.selectedSkill = null;
        state.inventory = { "1": 1, "2": 1, "3": 1, "4": 1 };
        state.activeSkills = { purple: 0, blue: 0, red: 0, gold: 0 };

        const logBox = document.getElementById("dice-log");
        if (logBox) logBox.innerHTML = "";
        setDieFace("p-die-1", null);
        setDieFace("p-die-2", null);
        setDieFace("c-die-1", null);
        setDieFace("c-die-2", null);
        const pSum = document.getElementById("p-roll-sum");
        const cSum = document.getElementById("c-roll-sum");
        const vsRes = document.getElementById("dice-vs-result");
        const rLbl = document.getElementById("dice-round-label");
        if (pSum) pSum.textContent = "等待擲骰";
        if (cSum) cSum.textContent = "等待擲骰";
        if (vsRes) vsRes.textContent = "READY";
        if (rLbl) rLbl.textContent = "第 1 回合";
        const rollBtn = document.getElementById("btn-roll-dice");
        if (rollBtn) {
            rollBtn.disabled = false;
            rollBtn.classList.remove("is-loading");
            rollBtn.setAttribute("aria-busy", "false");
            rollBtn.textContent = "擲出雙骰 [Space]";
        }

        buildBoard();
        updateBoardAndScoreUI();
        updateSkillsUI();
        appendLog("=== 擲雙骰對決：大富翁進階版啟動！先繞滿兩圈（40 步）者獲勝 ===", "var(--primary)");
        showScreen("screen-dice-battle");
        AudioManager.switchBGM("dice_battle");
    }

    function selectSkill(id) {
        if (state.isBusy || state.isGameOver) return;
        if (typeof id !== "string" || !Object.hasOwn(SKILL_META, id) || !(state.inventory[id] > 0)) {
            showToast("此技能次數已用盡！");
            return;
        }
        window.AudioManager?.playSound("click");
        state.selectedSkill = (state.selectedSkill === id) ? null : id;
        updateSkillsUI();
    }

    function executeRollRound() {
        if (state.isBusy || state.isGameOver) return;
        state.isBusy = true;
        const rollBtn = document.getElementById("btn-roll-dice");
        if (rollBtn) {
            rollBtn.disabled = true;
            rollBtn.classList.add("is-loading");
            rollBtn.setAttribute("aria-busy", "true");
            rollBtn.textContent = "擲骰演算中...";
        }
        AudioManager.playSound("dice_roll");

        const rNum = state.roundNum;
        appendLog(`--- 第 ${rNum} 回合 ---`, "var(--text)");

        if (state.selectedSkill && state.inventory[state.selectedSkill] > 0) {
            const meta = SKILL_META[state.selectedSkill];
            state.inventory[state.selectedSkill] -= 1;
            state.activeSkills[meta.key] = meta.duration;
            appendLog(`發動技能：【${meta.name}】（持續 ${meta.duration} 回合）！`, "var(--gold)");
            AudioManager.playSound("dice_skill");
            triggerVfx("skill", "fx-flash-purple", false);
            state.selectedSkill = null;
        }

        let p1, p2;
        if (state.activeSkills.blue > 0 && state.activeSkills.purple > 0) {
            p1 = 6;
            p2 = 6;
        } else if (state.activeSkills.blue > 0) {
            p1 = p2 = randDie();
        } else if (state.activeSkills.purple > 0) {
            p1 = 6;
            p2 = randDie();
        } else {
            p1 = randDie();
            p2 = randDie();
        }

        let c1 = randDie(), c2 = randDie();
        let goldTriggeredCount = 0;
        const MAX_GOLD_REROLLS = 12;
        while (state.activeSkills.gold > 0 && c1 === c2 && goldTriggeredCount < MAX_GOLD_REROLLS) {
            goldTriggeredCount++;
            appendLog("【幸運金】生效：電腦擲出豹子，強制重新擲骰！", "var(--gold)");
            c1 = randDie();
            c2 = randDie();
        }
        if (state.activeSkills.gold > 0 && c1 === c2) {
            c2 = (c1 % 6) + 1;
        }

        const pTotal = p1 + p2;
        const cTotal = c1 + c2;
        const pDouble = p1 === p2;
        const cDouble = c1 === c2;

        setDieFace("p-die-1", p1, pDouble, true);
        setDieFace("p-die-2", p2, pDouble, true);
        setDieFace("c-die-1", c1, cDouble, true);
        setDieFace("c-die-2", c2, cDouble, true);

        const pSum = document.getElementById("p-roll-sum");
        const cSum = document.getElementById("c-roll-sum");
        const rLbl = document.getElementById("dice-round-label");
        const vsRes = document.getElementById("dice-vs-result");
        if (pSum) pSum.textContent = `總計 ${pTotal}${pDouble ? " 【豹子！】" : ""}`;
        if (cSum) cSum.textContent = `總計 ${cTotal}${cDouble ? " 【豹子！】" : ""}`;
        if (rLbl) rLbl.textContent = `第 ${rNum} 回合`;

        appendLog(`${state.playerName}擲出：${p1}, ${p2}（總計 ${pTotal}）${pDouble ? "【豹子！】" : ""}`, "var(--primary)");
        appendLog(`軌道電腦擲出：${c1}, ${c2}（總計 ${cTotal}）${cDouble ? "【豹子！】" : ""}`, "var(--danger)");

        let winner = null;
        if (pDouble && !cDouble) winner = "player";
        else if (cDouble && !pDouble) winner = "computer";
        else if (pTotal > cTotal) winner = "player";
        else if (cTotal > pTotal) winner = "computer";

        if (winner === "computer" && state.activeSkills.red > 0) {
            appendLog("【勇氣紅】生效：電腦的勝利被抵銷了，本回合無法前進！", "var(--gold)");
            winner = null;
            if (vsRes) vsRes.textContent = "抵銷!";
            AudioManager.playSound("dice_block");
            triggerVfx("skill", "fx-flash-cyan", false);
            showArenaCallout("勇氣紅抵銷！", "var(--gold)");
        } else if (winner === "player") {
            state.pSteps += pTotal;
            pingBoardTile(state.pSteps);
            appendLog(`玩家獲勝！前進 ${pTotal} 步。`, "var(--primary)");
            if (vsRes) vsRes.textContent = pDouble ? "豹子勝!" : `+${pTotal} 步`;
            if (pDouble) {
                AudioManager.playSound("dice_double");
                triggerVfx("double", "fx-flash-gold", true);
                showArenaCallout(`豹子壓制 +${pTotal} 步！`, "var(--gold)");
            } else {
                showArenaCallout(`前進 +${pTotal} 步`, "var(--primary)");
            }

            applyTileEvent("player");
        } else if (winner === "computer") {
            state.cSteps += cTotal;
            pingBoardTile(state.cSteps);
            appendLog(`電腦獲勝！前進 ${cTotal} 步。`, "var(--danger)");
            if (vsRes) vsRes.textContent = `敵方 +${cTotal}`;
            if (cDouble) {
                AudioManager.playSound("dice_double");
                triggerVfx("fate", "fx-flash-red", true);
                showArenaCallout(`電腦豹子 +${cTotal} 步`, "var(--danger)");
            } else {
                showArenaCallout(`電腦前進 +${cTotal} 步`, "var(--danger)");
            }
            applyTileEvent("computer");
        } else {
            appendLog("雙方平手！無人前進。", "var(--text-muted)");
            if (vsRes) vsRes.textContent = "平手";
            AudioManager.playSound("tie");
            showArenaCallout("點數平手", "var(--text-muted)");
            if (goldTriggeredCount > 0) triggerVfx("skill", "fx-flash-purple", false);
        }

        Object.keys(state.activeSkills).forEach(k => {
            if (state.activeSkills[k] > 0) state.activeSkills[k] -= 1;
        });

        state.roundNum += 1;
        updateBoardAndScoreUI();
        updateSkillsUI();

        if (state.pSteps >= TARGET_STEPS || state.cSteps >= TARGET_STEPS) {
            state.isGameOver = true;
            resultTimer = setTimeout(() => {
                resultTimer = null;
                showResultScreen();
            }, 850);
        } else {
            roundTimer = setTimeout(() => {
                roundTimer = null;
                state.isBusy = false;
                if (rollBtn) {
                    rollBtn.disabled = false;
                    rollBtn.classList.remove("is-loading");
                    rollBtn.setAttribute("aria-busy", "false");
                    rollBtn.textContent = "擲出雙骰 [Space]";
                }
                updateSkillsUI();
            }, 460);
        }
    }

    function showResultScreen() {
        const titleEl = document.getElementById("dice-result-title");
        const descEl = document.getElementById("dice-result-desc");
        const playerWon = state.pSteps >= TARGET_STEPS;
        if (playerWon) {
            if (titleEl) titleEl.textContent = "軌道大富翁奪冠！";
            if (descEl) descEl.textContent = `恭喜【${state.playerName}】總共走了 ${state.pSteps} 步，率先繞滿兩圈成為大贏家！`;
            AudioManager.playSound("win");
            triggerVfx("double", "fx-flash-gold", false);
        } else {
            if (titleEl) titleEl.textContent = "對決落敗...";
            if (descEl) descEl.textContent = `軌道電腦走了 ${state.cSteps} 步，率先繞滿兩圈奪冠！`;
            AudioManager.playSound("lose");
            triggerVfx("fate", "fx-flash-red", false);
        }
        showScreen("screen-dice-result");
    }

    function bindEvents() {
        document.addEventListener("click", e => {
            const targetEl = e.target instanceof Element ? e.target : null;
            if (!targetEl) return;
            const modal = document.getElementById("modal-settings");
            if (modal && targetEl === modal) {
                window.AudioManager?.playSound("click");
                window.UIManager?.closeModal("modal-settings");
                return;
            }
            const actionEl = targetEl.closest("[data-action]");
            if (!actionEl || actionEl.disabled) return;
            const act = actionEl.getAttribute("data-action");
            if (act === "open-settings") {
                AudioManager.playSound("click");
                UIManager.openModal("modal-settings");
            } else if (act === "close-settings") {
                AudioManager.playSound("click");
                UIManager.closeModal("modal-settings");
            } else if (act === "toggle-vfx") {
                AudioManager.playSound("click");
                state.settings.vfxEnabled = !state.settings.vfxEnabled;
                applyVfxMode();
                saveUserPrefs();
            } else if (act === "restart-dice") {
                AudioManager.playSound("click");
                startDiceMatch();
            } else if (act === "select-skill") {
                selectSkill(actionEl.getAttribute("data-skill"));
            } else if (act === "roll-dice") {
                executeRollRound();
            }
        });

        document.addEventListener("keydown", e => {
            if (e.isComposing || e.keyCode === 229) return;
            const targetEl = e.target instanceof Element ? e.target : null;
            if (e.key === "Escape") {
                window.UIManager?.closeModal("modal-settings");
                return;
            }
            if ((e.key === "Enter" || e.key === " ") && targetEl?.matches('[role="switch"][data-action="toggle-vfx"]')) {
                e.preventDefault();
                window.AudioManager?.playSound("click");
                state.settings.vfxEnabled = !state.settings.vfxEnabled;
                applyVfxMode();
                saveUserPrefs();
                return;
            }
            if (e.ctrlKey || e.metaKey || e.altKey) return;
            if (targetEl && (targetEl.tagName === "INPUT" || targetEl.tagName === "TEXTAREA")) return;
            const modal = document.getElementById("modal-settings");
            if (modal && !modal.hidden) return;
            const battleActive = document.getElementById("screen-dice-battle")?.classList.contains("active");
            if (!battleActive) return;
            if (e.key === " " || e.key === "Enter") {
                const interactive = targetEl?.closest('button, a[href], [role="switch"]');
                if (interactive && interactive.id !== "btn-roll-dice") return;
                e.preventDefault();
                executeRollRound();
            } else if (["1", "2", "3", "4"].includes(e.key)) {
                selectSkill(e.key);
            } else if (e.key === "0") {
                if (state.isBusy || state.isGameOver) return;
                state.selectedSkill = null;
                updateSkillsUI();
            }
        });

        const bgmSlider = document.getElementById("setting-bgm-vol");
        const sfxSlider = document.getElementById("setting-sfx-vol");
        const bgmVal = document.getElementById("setting-bgm-value");
        const sfxVal = document.getElementById("setting-sfx-value");
        const fpsSlider = document.getElementById("setting-fps-limit");
        const fpsVal = document.getElementById("setting-fps-value");

        let prefSaveTimer = null;
        const schedulePrefSave = () => {
            if (prefSaveTimer !== null) clearTimeout(prefSaveTimer);
            prefSaveTimer = setTimeout(() => { prefSaveTimer = null; saveUserPrefs(); }, 250);
        };
        bgmSlider?.addEventListener("input", () => {
            const lvl = Math.max(0, Math.min(10, Math.round(Number(bgmSlider.value) || 0)));
            bgmSlider.value = String(lvl);
            state.settings.bgmVol = lvl / 10;
            if (bgmVal) bgmVal.textContent = `${lvl} / 10`;
            window.AudioManager?.setVolumes({ bgm: state.settings.bgmVol });
            schedulePrefSave();
        });
        bgmSlider?.addEventListener("change", saveUserPrefs);
        sfxSlider?.addEventListener("input", () => {
            const lvl = Math.max(0, Math.min(10, Math.round(Number(sfxSlider.value) || 0)));
            sfxSlider.value = String(lvl);
            state.settings.sfxVol = lvl / 10;
            if (sfxVal) sfxVal.textContent = `${lvl} / 10`;
            window.AudioManager?.setVolumes({ sfx: state.settings.sfxVol });
            schedulePrefSave();
        });
        sfxSlider?.addEventListener("change", saveUserPrefs);
        fpsSlider?.addEventListener("input", () => {
            const tier = normalizeFpsTier(fpsSlider.value);
            fpsSlider.value = String(tier);
            state.settings.targetFps = tier;
            if (fpsVal) fpsVal.textContent = `${tier} FPS`;
            schedulePrefSave();
        });
        fpsSlider?.addEventListener("change", saveUserPrefs);
    }

    document.addEventListener("DOMContentLoaded", () => {
        StarRenderer.init();
        loadUserPrefs();
        bindEvents();
        startDiceMatch();
        const unlockDiceBgm = () => {
            Promise.resolve(window.AudioManager?.switchBGM("dice_battle")).then(ok => {
                if (ok) {
                    document.removeEventListener("pointerdown", unlockDiceBgm);
                    document.removeEventListener("keydown", unlockDiceBgm);
                }
            });
        };
        document.addEventListener("pointerdown", unlockDiceBgm);
        document.addEventListener("keydown", unlockDiceBgm);
        document.addEventListener("visibilitychange", () => {
            if (!document.hidden && state.settings.vfxEnabled) StarRenderer.start();
        });
        window.addEventListener("pagehide", () => {
            if (toastTimer) { clearTimeout(toastTimer); toastTimer = null; }
            clearMatchTimers();
            StarRenderer.stop();
            AudioManager.stopAllBGM();
            AudioManager.suspendContext();
        });
        window.addEventListener("pageshow", e => {
            if (!e.persisted) return;
            loadUserPrefs();
            updateBoardAndScoreUI();
            if (state.isGameOver && !document.getElementById("screen-dice-result")?.classList.contains("active")) {
                showResultScreen();
            } else if (state.isBusy && !state.isGameOver) {
                state.isBusy = false;
                const rollBtn = document.getElementById("btn-roll-dice");
                if (rollBtn) {
                    rollBtn.disabled = false;
                    rollBtn.classList.remove("is-loading");
                    rollBtn.setAttribute("aria-busy", "false");
                    rollBtn.textContent = "擲出雙骰 [Space]";
                }
                updateSkillsUI();
            }
            AudioManager.switchBGM("dice_battle");
        });
    });
})();
