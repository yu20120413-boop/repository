"use strict";
        (() => {
            const PREFS_KEY = "tactical_rps_prefs_v1";
            const FOCUSABLE_SEL = 'button:not([disabled]), a[href], input:not([disabled]), [tabindex]:not([tabindex="-1"])';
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
            document.body.classList.toggle("device-low", deviceProfile.tier === "low");

            const state = {
                playerName: "未知指揮官",
                settings: { bgmVol: 1.0, sfxVol: 1.0, vfxEnabled: deviceProfile.vfxEnabled, targetFps: deviceProfile.targetFps }
            };

            function normalizeFpsTier(val) {
                const n = Number(val);
                if (!Number.isFinite(n)) return 45;
                if (n <= 37) return 30;
                if (n >= 53) return 60;
                return 45;
            }

            function savePrefs() {
                try {
                    localStorage.setItem(PREFS_KEY, JSON.stringify(state));
                } catch (_) {}
            }

            function loadPrefs() {
                try {
                    const raw = localStorage.getItem(PREFS_KEY);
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
            }

            const canvas = document.getElementById("bg-particles");
            const ctx = canvas ? canvas.getContext("2d") : null;
            let w = 960, h = 540, rafId = null, lastTs = 0;
            const stars = [];

            function resizeCanvas() {
                if (!canvas || !ctx) return;
                const dpr = Math.min(window.devicePixelRatio || 1, deviceProfile.maxDpr);
                w = Math.max(1, window.innerWidth || 960);
                h = Math.max(1, window.innerHeight || 540);
                canvas.width = Math.round(w * dpr);
                canvas.height = Math.round(h * dpr);
                ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
                if (stars.length === 0) {
                    for (let i = 0; i < deviceProfile.starCount; i++) {
                        stars.push({
                            x: Math.random() * w,
                            y: Math.random() * h,
                            vx: (Math.random() - 0.5) * 24,
                            vy: (Math.random() - 0.5) * 24,
                            r: 1.4 + (i % 3) * 0.7,
                            color: i % 2 === 0 ? "#38BDF8" : "#A855F7"
                        });
                    }
                }
            }

            function renderStars(ts) {
                if (!state.settings.vfxEnabled || document.hidden) {
                    if (rafId !== null) { cancelAnimationFrame(rafId); rafId = null; }
                    if (!state.settings.vfxEnabled && ctx) ctx.clearRect(0, 0, w, h);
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
                        for (const color of ["#38BDF8", "#A855F7"]) {
                            ctx.fillStyle = color;
                            ctx.globalAlpha = 0.16;
                            ctx.beginPath();
                            for (const p of stars) {
                                if (p.color !== color) continue;
                                ctx.moveTo(p.x + p.r * 2.4, p.y);
                                ctx.arc(p.x, p.y, p.r * 2.4, 0, Math.PI * 2);
                            }
                            ctx.fill();
                            ctx.globalAlpha = 0.5;
                            ctx.beginPath();
                            for (const p of stars) {
                                if (p.color !== color) continue;
                                ctx.moveTo(p.x + p.r, p.y);
                                ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
                            }
                            ctx.fill();
                        }
                        ctx.globalAlpha = 1;
                    }
                }
                rafId = requestAnimationFrame(renderStars);
            }

            function applyVfx() {
                const isHigh = !!state.settings.vfxEnabled;
                document.body.classList.toggle("vfx-high", isHigh);
                document.body.classList.toggle("vfx-standard", !isHigh);
                const sw = document.getElementById("setting-vfx-switch");
                if (sw) {
                    sw.classList.toggle("active", isHigh);
                    sw.setAttribute("aria-checked", String(isHigh));
                }
                if (isHigh) {
                    if (rafId === null) {
                        lastTs = performance.now();
                        rafId = requestAnimationFrame(renderStars);
                    }
                } else {
                    if (rafId !== null) {
                        cancelAnimationFrame(rafId);
                        rafId = null;
                    }
                    if (ctx) ctx.clearRect(0, 0, w, h);
                }
            }

            function showHubScreen(id) {
                document.querySelectorAll(".screen").forEach(s => s.classList.remove("active"));
                const target = document.getElementById(id);
                if (target) target.classList.add("active");
            }

            function syncCommanderUI() {
                const nameEl = document.getElementById("hub-commander-name");
                if (nameEl) nameEl.textContent = state.playerName;
            }

            const loadingAudio = new Audio("effect/sound/loading.ogg");
            loadingAudio.preload = "auto";
            try { loadingAudio.load(); } catch (_) {}
            let loadingProgressRaf = null;
            let loadingSafetyTimer = null;
            let isLoadingAssets = false;
            let assetsPreloaded = false;
            try {
                if (sessionStorage.getItem("hub_assets_preloaded") === "1") assetsPreloaded = true;
            } catch (_) {}
            let isReadyToEnterHub = false;
            let isTransitioningHub = false;
            let isNavigatingMode = false;
            let loadSessionSeq = 0;

            const GAME_ASSET_URLS = [
                { url: "wasm/game.wasm", label: "WebAssembly 演算核心" },
                { url: "effect/dynamic/particles/particles-config.json", label: "粒子系統設定" },
                { url: "effect/dynamic/explosions/explosions-config.json", label: "動態特效設定" },
                { url: "src/js/wasm-bridge.js", label: "WASM 橋接模組" },
                { url: "src/js/audio.js", label: "音訊控制核心" },
                { url: "src/js/data.js", label: "職業與武裝資料庫" },
                { url: "src/js/map-loader.js", label: "資源載入器" },
                { url: "src/js/ui.js", label: "介面控制模組" },
                { url: "src/js/game.js", label: "星際戰術猜拳引擎" },
                { url: "src/js/dice-game.js", label: "擲雙骰對決引擎" },
                { url: "effect/sound/attack.ogg", label: "戰鬥音效資源" },
                { url: "effect/sound/battle.ogg", label: "猜拳戰鬥音樂" },
                { url: "effect/sound/click.ogg", label: "介面點擊音效" },
                { url: "effect/sound/countdown.ogg", label: "倒數計時音效" },
                { url: "effect/sound/dice_battle.ogg", label: "雙骰對決音樂" },
                { url: "effect/sound/energy.ogg", label: "能量力場音效" },
                { url: "effect/sound/lobby.ogg", label: "大廳背景音樂" },
                { url: "effect/sound/lose.ogg", label: "戰敗結算音效" },
                { url: "effect/sound/overloaded.ogg", label: "超載爆發音效" },
                { url: "effect/sound/quantum.ogg", label: "量子脈衝音效" },
                { url: "effect/sound/start.ogg", label: "開戰啟動音效" },
                { url: "effect/sound/tie.ogg", label: "平手判定音效" },
                { url: "effect/sound/win.ogg", label: "勝利結算音效" }
            ];

            function stopLoadingAudio() {
                if (loadingProgressRaf !== null) {
                    cancelAnimationFrame(loadingProgressRaf);
                    loadingProgressRaf = null;
                }
                if (loadingSafetyTimer !== null) {
                    clearTimeout(loadingSafetyTimer);
                    loadingSafetyTimer = null;
                }
                if (!loadingAudio.paused) {
                    loadingAudio.pause();
                }
                loadingAudio.currentTime = 0;
            }

            function enterHubModes() {
                if (isLoadingAssets) return;
                const nameInput = document.getElementById("hub-player-name");
                if (nameInput) {
                    const val = nameInput.value.trim().slice(0, 16);
                    state.playerName = val || "未知指揮官";
                    savePrefs();
                }
                syncCommanderUI();
                if (assetsPreloaded) {
                    showHubScreen("screen-hub-modes");
                    return;
                }
                isLoadingAssets = true;
                const currentLoadSeq = ++loadSessionSeq;
                showHubScreen("screen-hub-loading");
                stopLoadingAudio();

                const barEl = document.getElementById("hub-loading-bar");
                const pctEl = document.getElementById("hub-loading-pct");
                const statusEl = document.getElementById("hub-loading-status");
                const total = GAME_ASSET_URLS.length;
                let completed = 0;
                let lastLabel = "初始化資源佇列";
                let audioDone = false;
                let fetchDone = false;
                const startTs = performance.now();
                const targetVol = Math.min(1, Math.max(0, state.settings.sfxVol * 0.8));

                const audioFinishedPromise = new Promise(resolve => {
                    let settled = false;
                    const done = () => {
                        if (settled) return;
                        settled = true;
                        audioDone = true;
                        loadingAudio.removeEventListener("ended", done);
                        loadingAudio.removeEventListener("error", done);
                        if (loadingSafetyTimer !== null) {
                            clearTimeout(loadingSafetyTimer);
                            loadingSafetyTimer = null;
                        }
                        resolve();
                    };

                    loadingAudio.volume = targetVol;
                    if (targetVol <= 0) {
                        loadingSafetyTimer = setTimeout(done, 1200);
                        return;
                    }

                    loadingAudio.addEventListener("ended", done, { once: true });
                    loadingAudio.addEventListener("error", done, { once: true });

                    const safetyMs = Number.isFinite(loadingAudio.duration) && loadingAudio.duration > 0
                        ? Math.ceil(loadingAudio.duration * 1000) + 1500
                        : 12000;
                    loadingSafetyTimer = setTimeout(done, safetyMs);

                    loadingAudio.play().catch(() => {
                        if (loadingSafetyTimer !== null) clearTimeout(loadingSafetyTimer);
                        loadingSafetyTimer = setTimeout(done, 1200);
                    });
                });

                function tickLoadingBar() {
                    if (currentLoadSeq !== loadSessionSeq) {
                        loadingProgressRaf = null;
                        return;
                    }
                    const assetRatio = total > 0 ? completed / total : 1;
                    let audioRatio = audioDone ? 1 : 0;
                    if (!audioDone) {
                        if (targetVol <= 0 || loadingAudio.paused) {
                            audioRatio = Math.min(0.99, (performance.now() - startTs) / 1200);
                        } else if (Number.isFinite(loadingAudio.duration) && loadingAudio.duration > 0) {
                            audioRatio = Math.min(0.99, loadingAudio.currentTime / loadingAudio.duration);
                        } else {
                            audioRatio = Math.min(0.95, (performance.now() - startTs) / 8000);
                        }
                    }
                    const combined = (fetchDone && audioDone) ? 1 : Math.min(assetRatio, audioRatio);
                    const pct = Math.min(100, Math.max(0, Math.round(combined * 100)));
                    if (barEl) barEl.style.transform = `scaleX(${pct / 100})`;
                    if (pctEl) pctEl.textContent = `${pct}%`;
                    if (statusEl) {
                        statusEl.textContent = fetchDone
                            ? "資源同步完成，正在完成系統啟動程序..."
                            : `載入中：${lastLabel} (${completed}/${total})`;
                    }
                    if (!fetchDone || !audioDone) {
                        loadingProgressRaf = requestAnimationFrame(tickLoadingBar);
                    } else {
                        loadingProgressRaf = null;
                    }
                }
                loadingProgressRaf = requestAnimationFrame(tickLoadingBar);

                const fetchAllPromise = (typeof fetch === "function" && window.location.protocol !== "file:")
                    ? Promise.all(GAME_ASSET_URLS.map(item =>
                        fetch(item.url, { cache: "force-cache" })
                            .then(res => (res && res.ok ? res.arrayBuffer() : null))
                            .catch(() => null)
                            .finally(() => {
                                completed++;
                                lastLabel = item.label;
                            })
                    )).then(() => { fetchDone = true; })
                    : Promise.resolve().then(() => { completed = total; fetchDone = true; });

                Promise.all([fetchAllPromise, audioFinishedPromise]).then(() => {
                    if (currentLoadSeq !== loadSessionSeq) return;
                    if (loadingProgressRaf !== null) {
                        cancelAnimationFrame(loadingProgressRaf);
                        loadingProgressRaf = null;
                    }
                    if (barEl) barEl.style.transform = "scaleX(1)";
                    if (pctEl) pctEl.textContent = "100%";
                    if (statusEl) statusEl.textContent = "全部系統載入完成！";
                    assetsPreloaded = true;
                    try { sessionStorage.setItem("hub_assets_preloaded", "1"); } catch (_) {}
                    isLoadingAssets = false;
                    isReadyToEnterHub = true;
                    const loadScreen = document.getElementById("screen-hub-loading");
                    if (loadScreen) loadScreen.classList.add("is-ready");
                });
            }

            function transitionToHubModes() {
                if (!isReadyToEnterHub || isTransitioningHub) return;
                isReadyToEnterHub = false;
                isTransitioningHub = true;
                const loadScreen = document.getElementById("screen-hub-loading");
                const modesScreen = document.getElementById("screen-hub-modes");
                const finishEnter = () => {
                    if (loadScreen) loadScreen.classList.remove("is-ready", "hub-transition-out");
                    showHubScreen("screen-hub-modes");
                    if (modesScreen) {
                        modesScreen.classList.remove("hub-transition-in");
                        requestAnimationFrame(() => {
                            modesScreen.classList.add("hub-transition-in");
                            setTimeout(() => {
                                modesScreen.classList.remove("hub-transition-in");
                                isTransitioningHub = false;
                            }, 460);
                        });
                    } else {
                        isTransitioningHub = false;
                    }
                };
                if (loadScreen) {
                    loadScreen.classList.add("hub-transition-out");
                    setTimeout(finishEnter, 360);
                } else {
                    finishEnter();
                }
            }

            function navigateToMode(url) {
                if (isNavigatingMode || !url) return;
                isNavigatingMode = true;
                const container = document.getElementById("game-container");
                if (container) {
                    container.classList.add("hub-page-leaving");
                    setTimeout(() => { window.location.href = url; }, 250);
                } else {
                    window.location.href = url;
                }
            }

            loadPrefs();
            resizeCanvas();
            let resizeRaf = null;
            window.addEventListener("resize", () => {
                if (resizeRaf !== null) return;
                resizeRaf = requestAnimationFrame(() => {
                    resizeRaf = null;
                    resizeCanvas();
                });
            }, { passive: true });
            document.addEventListener("visibilitychange", () => {
                if (!document.hidden && state.settings.vfxEnabled && rafId === null) {
                    lastTs = performance.now();
                    rafId = requestAnimationFrame(renderStars);
                }
            });
            window.addEventListener("pagehide", () => {
                if (rafId !== null) { cancelAnimationFrame(rafId); rafId = null; }
                if (resizeRaf !== null) { cancelAnimationFrame(resizeRaf); resizeRaf = null; }
                stopLoadingAudio();
                if (isLoadingAssets || isReadyToEnterHub) {
                    loadSessionSeq++;
                    isLoadingAssets = false;
                    isReadyToEnterHub = false;
                    isTransitioningHub = false;
                    document.getElementById("screen-hub-loading")?.classList.remove("is-ready", "hub-transition-out");
                }
            });
            window.addEventListener("pageshow", e => {
                if (!e.persisted) return;
                loadPrefs();
                syncCommanderUI();
                syncHubSettingsUI();
                applyVfx();
                isNavigatingMode = false;
                document.getElementById("game-container")?.classList.remove("hub-page-leaving");
                if (document.getElementById("screen-hub-loading")?.classList.contains("active")) {
                    loadSessionSeq++;
                    stopLoadingAudio();
                    isLoadingAssets = false;
                    isReadyToEnterHub = false;
                    isTransitioningHub = false;
                    document.getElementById("screen-hub-loading")?.classList.remove("is-ready", "hub-transition-out");
                    showHubScreen("screen-hub-name");
                }
            });

            const nameInput = document.getElementById("hub-player-name");
            if (nameInput && state.playerName !== "未知指揮官") {
                nameInput.value = state.playerName;
            }
            syncCommanderUI();
            if (window.location.hash === "#modes") {
                assetsPreloaded = true;
                try { sessionStorage.setItem("hub_assets_preloaded", "1"); } catch (_) {}
                showHubScreen("screen-hub-modes");
                try { history.replaceState(null, "", window.location.pathname + window.location.search); } catch (_) {}
            }

            document.getElementById("btn-hub-enter")?.addEventListener("click", enterHubModes);
            document.getElementById("btn-hub-change-name")?.addEventListener("click", () => {
                showHubScreen("screen-hub-name");
                try { history.replaceState(null, "", window.location.pathname); } catch (_) {}
                requestAnimationFrame(() => {
                    nameInput?.focus();
                    nameInput?.select();
                });
            });

            const modal = document.getElementById("modal-settings");
            const bgmSlider = document.getElementById("setting-bgm-vol");
            const sfxSlider = document.getElementById("setting-sfx-vol");
            const bgmVal = document.getElementById("setting-bgm-value");
            const sfxVal = document.getElementById("setting-sfx-value");
            const fpsSlider = document.getElementById("setting-fps-limit");
            const fpsVal = document.getElementById("setting-fps-value");
            const vfxSw = document.getElementById("setting-vfx-switch");

            function syncHubSettingsUI() {
                const bgmLvl = Math.round(state.settings.bgmVol * 10);
                const sfxLvl = Math.round(state.settings.sfxVol * 10);
                if (bgmSlider) bgmSlider.value = String(bgmLvl);
                if (sfxSlider) sfxSlider.value = String(sfxLvl);
                if (bgmVal) bgmVal.textContent = `${bgmLvl} / 10`;
                if (sfxVal) sfxVal.textContent = `${sfxLvl} / 10`;
                if (fpsSlider) fpsSlider.value = String(state.settings.targetFps);
                if (fpsVal) fpsVal.textContent = `${state.settings.targetFps} FPS`;
                if (nameInput && state.playerName !== "未知指揮官") nameInput.value = state.playerName;
            }
            syncHubSettingsUI();
            applyVfx();


            let lastHubTrigger = null;
            const trapModalTab = e => {
                if (e.key !== "Tab" || !modal) return;
                const list = Array.from(modal.querySelectorAll(FOCUSABLE_SEL));
                if (list.length === 0) return;
                const first = list[0];
                const last = list[list.length - 1];
                if (e.shiftKey && document.activeElement === first) {
                    e.preventDefault();
                    last.focus();
                } else if (!e.shiftKey && document.activeElement === last) {
                    e.preventDefault();
                    first.focus();
                }
            };
            const openHubModal = () => {
                if (!modal || !modal.hidden) return;
                lastHubTrigger = document.activeElement instanceof HTMLElement ? document.activeElement : null;
                modal.hidden = false;
                modal.addEventListener("keydown", trapModalTab);
                requestAnimationFrame(() => document.getElementById("btn-close-hub-settings")?.focus());
            };
            const closeHubModal = () => {
                if (!modal || modal.hidden) return;
                modal.hidden = true;
                modal.removeEventListener("keydown", trapModalTab);
                if (lastHubTrigger && lastHubTrigger.isConnected) requestAnimationFrame(() => lastHubTrigger.focus());
                lastHubTrigger = null;
            };
            document.getElementById("btn-open-hub-settings")?.addEventListener("click", openHubModal);
            document.getElementById("btn-close-hub-settings")?.addEventListener("click", closeHubModal);
            modal?.addEventListener("click", e => { if (e.target === modal) closeHubModal(); });
            document.addEventListener("keydown", e => {
                if (e.isComposing || e.keyCode === 229) return;
                if (e.key === "Escape") { closeHubModal(); return; }
                const targetEl = e.target instanceof Element ? e.target : null;
                if (e.key === "Enter" && targetEl && targetEl.id === "hub-player-name") {
                    e.preventDefault();
                    enterHubModes();
                    return;
                }
                if (modal && !modal.hidden) return;
                if (e.ctrlKey || e.metaKey || e.altKey) return;
                if (targetEl && (targetEl.tagName === "INPUT" || targetEl.tagName === "TEXTAREA")) return;
                if (isReadyToEnterHub && (e.key === "Enter" || e.key === " ")) {
                    e.preventDefault();
                    transitionToHubModes();
                    return;
                }
                const modesActive = document.getElementById("screen-hub-modes")?.classList.contains("active");
                if (!modesActive) return;
                if (e.key === "1") navigateToMode("src/html/RPSGame.html");
                else if (e.key === "2") navigateToMode("src/html/DiceGame.html");
            });
            document.getElementById("screen-hub-loading")?.addEventListener("click", () => {
                if (isReadyToEnterHub) transitionToHubModes();
            });
            document.querySelectorAll("a.hub-mode-card").forEach(link => {
                link.addEventListener("click", e => {
                    if (e.ctrlKey || e.metaKey || e.shiftKey || e.altKey || e.button !== 0) return;
                    const href = link.getAttribute("href");
                    if (!href) return;
                    e.preventDefault();
                    navigateToMode(href);
                });
            });

            bgmSlider?.addEventListener("input", () => {
                const lvl = Math.max(0, Math.min(10, Math.round(Number(bgmSlider.value) || 0)));
                bgmSlider.value = String(lvl);
                state.settings.bgmVol = lvl / 10;
                if (bgmVal) bgmVal.textContent = `${lvl} / 10`;
                savePrefs();
            });
            sfxSlider?.addEventListener("input", () => {
                const lvl = Math.max(0, Math.min(10, Math.round(Number(sfxSlider.value) || 0)));
                sfxSlider.value = String(lvl);
                state.settings.sfxVol = lvl / 10;
                if (sfxVal) sfxVal.textContent = `${lvl} / 10`;
                if (!loadingAudio.paused) loadingAudio.volume = Math.min(1, Math.max(0, state.settings.sfxVol * 0.8));
                savePrefs();
            });
            fpsSlider?.addEventListener("input", () => {
                const tier = normalizeFpsTier(fpsSlider.value);
                fpsSlider.value = String(tier);
                state.settings.targetFps = tier;
                if (fpsVal) fpsVal.textContent = `${tier} FPS`;
                savePrefs();
            });
            const toggleVfx = () => {
                state.settings.vfxEnabled = !state.settings.vfxEnabled;
                applyVfx();
                savePrefs();
            };
            vfxSw?.addEventListener("click", toggleVfx);
            vfxSw?.addEventListener("keydown", e => {
                if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    toggleVfx();
                }
            });
        })();
