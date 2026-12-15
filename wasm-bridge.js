"use strict";

globalThis.WasmBridge = (() => {
    const DEFAULT_WASM_PATH = (() => {
        try {
            const scriptSrc = typeof document !== "undefined" && document.currentScript ? document.currentScript.src : "";
            if (scriptSrc) {
                return new URL("../../wasm/game.wasm", scriptSrc).href;
            }
        } catch (_) {}
        return "./wasm/game.wasm";
    })();

    const REQUIRED_EXPORTS = [
        "memory",
        "engine_init",
        "engine_reset_battle",
        "ai_decide",
        "ai_get_last_probs",
        "ai_feedback",
        "combat_resolve_round",
        "physics_resize",
        "physics_step",
        "physics_spawn_explosion",
        "physics_get_particles",
        "physics_get_particle_count"
    ];

    const PARTICLE_STRIDE = 8;
    const DEFAULT_MAX_PARTICLES = 256;
    const FETCH_TIMEOUT_MS = 10000;
    let maxParticles = DEFAULT_MAX_PARTICLES;

    let exportsObj = null;
    let ready = false;
    let loadPromise = null;
    let pendingInit = null;
    const pendingFeedbacks = [];

    let cachedBuffer = null;
    let cachedParticleBuf = null;
    let cachedDecisionIntView = null;
    let cachedDecisionIntPtr = 0;
    let cachedDecisionProbView = null;
    let cachedDecisionProbPtr = 0;
    let cachedCombatView = null;
    let cachedCombatPtr = 0;
    const particleViewObj = { count: 0, stride: PARTICLE_STRIDE, data: null };

    function isInvalidNumericInput(v) {
        return v === null || v === undefined || v === "" || typeof v === "boolean";
    }

    function finiteFloat(v, fallback) {
        if (isInvalidNumericInput(v)) return fallback;
        const n = Number(v);
        return Number.isFinite(n) ? n : fallback;
    }

    function finiteInt(v, fallback) {
        if (isInvalidNumericInput(v)) return fallback;
        const n = Number(v);
        if (!Number.isFinite(n)) return fallback;
        const t = Math.trunc(n);
        if (t > 2147483647) return 2147483647;
        if (t < -2147483648) return -2147483648;
        return t | 0;
    }

    function clampf(v, lo, hi) {
        if (!Number.isFinite(v)) return lo;
        return v < lo ? lo : (v > hi ? hi : v);
    }

    function clampi(v, lo, hi) {
        return v < lo ? lo : (v > hi ? hi : v);
    }

    function normalizeParams(params) {
        return params && typeof params === "object" ? params : {};
    }

    // Pure-JS fallback state matching C++ StandardAI and CombatEngine
    const AI_NUM_MOVES = 3;
    const AI_HISTORY_CAP = 32;
    const fallbackAI = {
        history: new Int32Array(AI_HISTORY_CAP),
        historyHead: 0,
        historyCount: 0,
        transitions: [
            [0, 0, 0],
            [0, 0, 0],
            [0, 0, 0]
        ],
        rngState: 0x9E3779B9 >>> 0
    };
    let fallbackCombatRng = 0x13579BDF >>> 0;

    function xorshift32(state, defaultSeed) {
        let x = (state >>> 0) || (defaultSeed >>> 0);
        x = (x ^ ((x << 13) >>> 0)) >>> 0;
        x = (x ^ (x >>> 17)) >>> 0;
        x = (x ^ ((x << 5) >>> 0)) >>> 0;
        return x >>> 0;
    }

    function fallbackNextAIFloat() {
        fallbackAI.rngState = xorshift32(fallbackAI.rngState, 0x12345678);
        return (fallbackAI.rngState & 0x00FFFFFF) / 16777216.0;
    }

    function fallbackNextCombatPercent() {
        fallbackCombatRng = xorshift32(fallbackCombatRng, 0x13579BDF);
        return ((fallbackCombatRng & 0x00FFFFFF) / 16777216.0) * 100.0;
    }

    function resetFallbackState(seed, isBattleReset = false) {
        const s = finiteInt(seed, 0) >>> 0;
        fallbackAI.history.fill(0);
        fallbackAI.historyHead = 0;
        fallbackAI.historyCount = 0;
        for (let i = 0; i < AI_NUM_MOVES; ++i) {
            fallbackAI.transitions[i][0] = 0;
            fallbackAI.transitions[i][1] = 0;
            fallbackAI.transitions[i][2] = 0;
        }
        const aiMask = isBattleReset ? 0x5555 : 0x1111;
        const combatMask = isBattleReset ? 0x7777 : 0x4444;
        fallbackAI.rngState = ((s ^ aiMask) >>> 0) || 0x9E3779B9;
        fallbackCombatRng = ((s ^ combatMask) >>> 0) || 0x13579BDF;
    }

    function recordFallbackPlayerMove(move) {
        if (move < 0 || move >= AI_NUM_MOVES) return;
        if (fallbackAI.historyCount > 0) {
            const prevIdx = (fallbackAI.historyHead + AI_HISTORY_CAP - 1) % AI_HISTORY_CAP;
            const prev = fallbackAI.history[prevIdx];
            fallbackAI.transitions[prev][move]++;
        }
        fallbackAI.history[fallbackAI.historyHead] = move;
        fallbackAI.historyHead = (fallbackAI.historyHead + 1) % AI_HISTORY_CAP;
        if (fallbackAI.historyCount < AI_HISTORY_CAP) {
            fallbackAI.historyCount++;
        }
    }

    function fallbackDecideAI(rawParams) {
        const params = normalizeParams(rawParams);
        const stance = clampi(finiteInt(params.currentStance, 0), 0, 3);
        const scores = [
            1.0 + fallbackNextAIFloat() * 0.25,
            1.0 + fallbackNextAIFloat() * 0.25,
            1.0 + fallbackNextAIFloat() * 0.25
        ];

        const windowLen = fallbackAI.historyCount < 5 ? fallbackAI.historyCount : 5;
        for (let i = 0; i < windowLen; ++i) {
            const idx = (fallbackAI.historyHead + AI_HISTORY_CAP - 1 - i) % AI_HISTORY_CAP;
            const m = fallbackAI.history[idx];
            if (m >= 0 && m < AI_NUM_MOVES) {
                scores[m] += 1.0 + 0.15 * (windowLen - i);
            }
        }
        if (fallbackAI.historyCount > 0) {
            const lastIdx = (fallbackAI.historyHead + AI_HISTORY_CAP - 1) % AI_HISTORY_CAP;
            const last = fallbackAI.history[lastIdx];
            if (last >= 0 && last < AI_NUM_MOVES) {
                for (let m = 0; m < AI_NUM_MOVES; ++m) {
                    scores[m] += fallbackAI.transitions[last][m] * 0.6;
                }
            }
        }

        let predictedPlayer = 0;
        let maxScore = scores[0];
        let totalScore = scores[0];
        for (let m = 1; m < AI_NUM_MOVES; ++m) {
            totalScore += scores[m];
            if (scores[m] > maxScore) {
                maxScore = scores[m];
                predictedPlayer = m;
            }
        }

        const move = (predictedPlayer + 1) % AI_NUM_MOVES;
        const confidence = clampf(maxScore / (totalScore > 1e-5 ? totalScore : 1.0), 0.34, 0.92);
        const moveProbs = [0, 0, 0];
        for (let m = 0; m < AI_NUM_MOVES; ++m) {
            const counterIdx = (m + 1) % AI_NUM_MOVES;
            moveProbs[counterIdx] = scores[m] / (totalScore > 1e-5 ? totalScore : 3.0);
        }

        return {
            move,
            action: 0,
            stance,
            confidence,
            moveProbs,
            actionProbs: [1.0, 0.0, 0.0, 0.0, 0.0]
        };
    }

    function fallbackResolveCombat(rawParams) {
        const params = normalizeParams(rawParams);
        const EFFECT_NONE = 0;
        const EFFECT_ATTACK = 1;
        const EFFECT_OVERLOADED = 2;
        const EFFECT_ENERGY = 3;
        const EFFECT_QUANTUM_P1 = 4;
        const EFFECT_QUANTUM_P2 = 5;
        const EFFECT_QUANTUM_CLASH = 6;
        const EFFECT_DODGED = 7;
        const EFFECT_SKILL_BURST = 8;

        const p1Move = finiteInt(params.p1Move, -1);
        const p2Move = finiteInt(params.p2Move, -1);
        const r = {
            isTie: false,
            p1Win: false,
            p2Win: false,
            p1Delta: 0,
            p2Delta: 0,
            p1HpDamage: 0,
            p2HpDamage: 0,
            roundBlocked: false,
            effectCode: EFFECT_NONE,
            dmgVal: 0
        };

        if (p1Move < 0 || p1Move > 2 || p2Move < 0 || p2Move > 2) {
            r.isTie = true;
            return r;
        }

        const p1Action = clampi(finiteInt(params.p1Action, 0), 0, 4);
        const p2Action = clampi(finiteInt(params.p2Action, 0), 0, 4);
        const aiStance = clampi(finiteInt(params.aiStance, 0), 0, 3);
        const p1OverloadedRate = clampi(finiteInt(params.p1Overloaded, 0), 0, 100);
        const p1EnergyRate = clampi(finiteInt(params.p1Energy, 0), 0, 100);
        const p1QuantumRate = clampi(finiteInt(params.p1Quantum, 0), 0, 100);
        const p2OverloadedRate = clampi(finiteInt(params.p2Overloaded, 0), 0, 100);
        const p2EnergyRate = clampi(finiteInt(params.p2Energy, 0), 0, 100);
        const p2QuantumRate = clampi(finiteInt(params.p2Quantum, 0), 0, 100);
        const safeP1Combo = clampi(finiteInt(params.p1Combo, 0), 0, 50);
        const safeP2Combo = clampi(finiteInt(params.p2Combo, 0), 0, 50);

        r.isTie = p1Move === p2Move;
        r.p1Win = (p1Move === 0 && p2Move === 2) || (p1Move === 1 && p2Move === 0) || (p1Move === 2 && p2Move === 1);
        r.p2Win = !r.isTie && !r.p1Win;

        let effP2Overloaded = p2OverloadedRate + (aiStance === 1 ? 12 : 0);
        let effP2Energy = p2EnergyRate + (aiStance === 2 ? 12 : 0);
        let effP2Quantum = p2QuantumRate + (aiStance === 3 ? 12 : 0);

        const effP1Overloaded = clampi(p1OverloadedRate + (p1Action === 3 ? 30 : 0), 0, 100);
        const effP1Energy = clampi(p1EnergyRate + (p1Action === 1 ? 25 : 0), 0, 100);
        const effP1Quantum = clampi(p1QuantumRate + (p1Action === 3 ? 25 : 0), 0, 100);

        if (p2Action === 1) effP2Energy += 25;
        if (p2Action === 3) {
            effP2Overloaded += 30;
            effP2Quantum += 25;
        }
        effP2Overloaded = clampi(effP2Overloaded, 0, 100);
        effP2Energy = clampi(effP2Energy, 0, 100);
        effP2Quantum = clampi(effP2Quantum, 0, 100);

        if (r.isTie) {
            const p1Quantum = fallbackNextCombatPercent() < effP1Quantum;
            const p2Quantum = fallbackNextCombatPercent() < effP2Quantum;
            if (p1Quantum && !p2Quantum) {
                r.p1Delta = 1;
                r.p2HpDamage = 14 + safeP1Combo * 2;
                r.effectCode = EFFECT_QUANTUM_P1;
                r.dmgVal = 1;
            } else if (p2Quantum && !p1Quantum) {
                r.p2Delta = 1;
                r.p1HpDamage = 14 + safeP2Combo * 2;
                r.effectCode = EFFECT_QUANTUM_P2;
                r.dmgVal = 1;
            } else if (p1Quantum && p2Quantum) {
                r.effectCode = EFFECT_QUANTUM_CLASH;
            } else {
                r.effectCode = EFFECT_NONE;
            }
        } else if (r.p1Win) {
            if (p2Action === 2 && fallbackNextCombatPercent() < 55.0) {
                r.roundBlocked = true;
                r.effectCode = EFFECT_DODGED;
                return r;
            }

            const isOverloaded = p1Action !== 1 && fallbackNextCombatPercent() < effP1Overloaded;
            const isEnergy = fallbackNextCombatPercent() < effP2Energy;
            const skillBonus = p1Action === 3 ? 1 : 0;
            const finalDmg = (isOverloaded ? 2 : 1) + skillBonus - (isEnergy ? 1 : 0);
            if (finalDmg > 0) {
                r.p1Delta = finalDmg;
                r.dmgVal = finalDmg;
                let hpDmg = finalDmg * 15 + safeP1Combo * 3;
                if (p1Action === 1) hpDmg = Math.trunc((hpDmg * 70) / 100);
                else if (p1Action === 2) hpDmg = Math.trunc((hpDmg * 80) / 100);
                if (p2Action === 1) hpDmg = Math.trunc((hpDmg * 65) / 100);
                r.p2HpDamage = hpDmg;
                r.effectCode = isOverloaded ? EFFECT_OVERLOADED : (skillBonus > 0 ? EFFECT_SKILL_BURST : EFFECT_ATTACK);
            } else {
                r.roundBlocked = true;
                r.effectCode = EFFECT_ENERGY;
            }
        } else {
            if (p1Action === 2 && fallbackNextCombatPercent() < 55.0) {
                r.roundBlocked = true;
                r.effectCode = EFFECT_DODGED;
                return r;
            }

            const isOverloaded = p2Action !== 1 && fallbackNextCombatPercent() < effP2Overloaded;
            const isEnergy = fallbackNextCombatPercent() < effP1Energy;
            const skillBonus = p2Action === 3 ? 1 : 0;
            const finalDmg = (isOverloaded ? 2 : 1) + skillBonus - (isEnergy ? 1 : 0);
            if (finalDmg > 0) {
                r.p2Delta = finalDmg;
                r.dmgVal = finalDmg;
                let hpDmg = finalDmg * 15 + safeP2Combo * 3;
                if (p2Action === 1) hpDmg = Math.trunc((hpDmg * 70) / 100);
                else if (p2Action === 2) hpDmg = Math.trunc((hpDmg * 80) / 100);
                if (p1Action === 1) hpDmg = Math.trunc((hpDmg * 65) / 100);
                r.p1HpDamage = hpDmg;
                r.effectCode = isOverloaded ? EFFECT_OVERLOADED : (skillBonus > 0 ? EFFECT_SKILL_BURST : EFFECT_ATTACK);
            } else {
                r.roundBlocked = true;
                r.effectCode = EFFECT_ENERGY;
            }
        }

        return r;
    }

    function createView(Ctor, rawPtr, len) {
        if (!exportsObj || !exportsObj.memory) return null;
        const buf = exportsObj.memory.buffer;
        if (!buf || buf.byteLength === 0) return null;
        const ptr = rawPtr >>> 0;
        if (ptr === 0 || (ptr & 3) !== 0) return null;
        const byteLen = len * Ctor.BYTES_PER_ELEMENT;
        if (ptr + byteLen > buf.byteLength) return null;
        return new Ctor(buf, ptr, len);
    }

    function clearCachedViews() {
        cachedBuffer = null;
        cachedParticleBuf = null;
        cachedDecisionIntView = null;
        cachedDecisionIntPtr = 0;
        cachedDecisionProbView = null;
        cachedDecisionProbPtr = 0;
        cachedCombatView = null;
        cachedCombatPtr = 0;
        particleViewObj.count = 0;
        particleViewObj.data = null;
    }

    function ensureViews() {
        if (!exportsObj || !exportsObj.memory) {
            clearCachedViews();
            return;
        }
        const buf = exportsObj.memory.buffer;
        if (!buf || buf.byteLength === 0) {
            clearCachedViews();
            return;
        }
        if (buf === cachedBuffer) return;
        cachedBuffer = buf;
        const particlePtr = exportsObj.physics_get_particles();
        cachedParticleBuf = createView(Float32Array, particlePtr, maxParticles * PARTICLE_STRIDE);
        particleViewObj.data = cachedParticleBuf;
        cachedDecisionIntView = null;
        cachedDecisionProbView = null;
        cachedCombatView = null;
    }

    async function load(customPath) {
        if (ready && exportsObj) return true;
        if (loadPromise) return loadPromise;

        const targetPath = typeof customPath === "string" && customPath.trim() ? customPath.trim() : DEFAULT_WASM_PATH;
        loadPromise = (async () => {
            const controller = typeof AbortController === "function" ? new AbortController() : null;
            const timeoutId = controller ? setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS) : null;
            try {
                const res = await fetch(targetPath, controller ? { signal: controller.signal } : undefined);
                if (!res.ok) throw new Error(`HTTP ${res.status}`);
                const contentType = res.headers ? (res.headers.get("Content-Type") || "") : "";
                let instance;
                if (typeof WebAssembly.instantiateStreaming === "function" && contentType.toLowerCase().includes("application/wasm")) {
                    try {
                        const result = await WebAssembly.instantiateStreaming(res.clone(), {});
                        instance = result.instance;
                    } catch (_) {
                        const buf = await res.arrayBuffer();
                        const result = await WebAssembly.instantiate(buf, {});
                        instance = result.instance;
                    }
                } else {
                    const buf = await res.arrayBuffer();
                    const result = await WebAssembly.instantiate(buf, {});
                    instance = result.instance;
                }

                for (let i = 0; i < REQUIRED_EXPORTS.length; ++i) {
                    const key = REQUIRED_EXPORTS[i];
                    if (!(key in instance.exports)) {
                        throw new Error(`Missing required WASM export: ${key}`);
                    }
                }

                exportsObj = instance.exports;
                if (typeof exportsObj._initialize === "function") {
                    exportsObj._initialize();
                }
                if (typeof exportsObj.physics_get_max_particles === "function") {
                    const reported = exportsObj.physics_get_max_particles() | 0;
                    maxParticles = reported > 0 ? reported : DEFAULT_MAX_PARTICLES;
                } else {
                    maxParticles = DEFAULT_MAX_PARTICLES;
                }

                clearCachedViews();
                if (pendingInit) {
                    exportsObj.engine_init(pendingInit.width, pendingInit.height, pendingInit.seed);
                    pendingInit = null;
                } else {
                    exportsObj.engine_init(960.0, 540.0, 0);
                }

                while (pendingFeedbacks.length > 0) {
                    const fb = pendingFeedbacks.shift();
                    exportsObj.ai_feedback(fb.aiTier, fb.move, fb.action, fb.reward);
                }

                ensureViews();
                ready = true;
                return true;
            } catch (err) {
                console.error("[WasmBridge] 無法載入 game.wasm，將使用 JS 後備引擎：", err);
                exportsObj = null;
                clearCachedViews();
                ready = false;
                loadPromise = null;
                return false;
            } finally {
                if (timeoutId !== null) clearTimeout(timeoutId);
            }
        })();
        return loadPromise;
    }

    function initEngine(width, height, seed) {
        resetFallbackState(seed, false);
        const safeW = finiteFloat(width, 960.0);
        const safeH = finiteFloat(height, 540.0);
        const safeSeed = finiteInt(seed, 0) >>> 0;
        if (!ready || !exportsObj) {
            pendingInit = { width: safeW, height: safeH, seed: safeSeed };
            pendingFeedbacks.length = 0;
            return;
        }
        try {
            exportsObj.engine_init(safeW, safeH, safeSeed);
            ensureViews();
        } catch (err) {
            console.error("[WasmBridge] engine_init 失敗：", err);
        }
    }

    function resetBattle(seed) {
        resetFallbackState(seed, true);
        if (!ready || !exportsObj) {
            pendingFeedbacks.length = 0;
            return;
        }
        const safeSeed = finiteInt(seed, 0) >>> 0;
        try {
            exportsObj.engine_reset_battle(safeSeed);
        } catch (err) {
            console.error("[WasmBridge] engine_reset_battle 失敗：", err);
        }
    }

    function decideAI(rawParams = {}) {
        const params = normalizeParams(rawParams);
        if (!ready || !exportsObj) {
            return fallbackDecideAI(params);
        }
        try {
            const moves = Array.isArray(params.lastMoves) ? params.lastMoves : [];
            const ptr = exportsObj.ai_decide(
                params.aiTier ? 1 : 0,
                finiteInt(moves[0], -1),
                finiteInt(moves[1], -1),
                finiteInt(moves[2], -1),
                finiteFloat(params.attackFreq, 0.5),
                finiteFloat(params.defenseFreq, 0.2),
                finiteFloat(params.hpGap, 0.0),
                finiteFloat(params.playerCombo, 0.0),
                finiteFloat(params.aiCombo, 0.0),
                finiteFloat(params.battleRhythm, 0.5),
                finiteFloat(params.roundProgress, 0.0),
                finiteFloat(params.aiEnergy, 0.0),
                finiteInt(params.currentStance, 0)
            );
            ensureViews();
            const uPtr = ptr >>> 0;
            if (!cachedDecisionIntView || cachedDecisionIntPtr !== uPtr || cachedDecisionIntView.buffer !== exportsObj.memory.buffer) {
                cachedDecisionIntView = createView(Int32Array, uPtr, 4);
                cachedDecisionIntPtr = uPtr;
            }
            const probPtr = exportsObj.ai_get_last_probs() >>> 0;
            if (!cachedDecisionProbView || cachedDecisionProbPtr !== probPtr || cachedDecisionProbView.buffer !== exportsObj.memory.buffer) {
                cachedDecisionProbView = createView(Float32Array, probPtr, 8);
                cachedDecisionProbPtr = probPtr;
            }

            if (!cachedDecisionIntView || !cachedDecisionProbView) {
                return fallbackDecideAI(params);
            }

            const view = cachedDecisionIntView;
            const probView = cachedDecisionProbView;

            return {
                move: view[0],
                action: view[1],
                stance: view[2],
                confidence: view[3] / 1000,
                moveProbs: [probView[0], probView[1], probView[2]],
                actionProbs: [probView[3], probView[4], probView[5], probView[6], probView[7]]
            };
        } catch (err) {
            console.error("[WasmBridge] ai_decide 異常，降級至 JS 引擎：", err);
            return fallbackDecideAI(params);
        }
    }

    function feedbackAI(aiTier, playerMove, playerAction, aiReward) {
        const safeMove = finiteInt(playerMove, -1);
        recordFallbackPlayerMove(safeMove);
        const safeAction = finiteInt(playerAction, 0);
        const safeReward = finiteFloat(aiReward, 0.0);
        const tierInt = aiTier ? 1 : 0;
        if (!ready || !exportsObj) {
            if (pendingFeedbacks.length < 64) {
                pendingFeedbacks.push({ aiTier: tierInt, move: safeMove, action: safeAction, reward: safeReward });
            }
            return;
        }
        try {
            exportsObj.ai_feedback(tierInt, safeMove, safeAction, safeReward);
        } catch (err) {
            console.error("[WasmBridge] ai_feedback 異常：", err);
        }
    }

    function resolveCombat(rawParams = {}) {
        const params = normalizeParams(rawParams);
        if (!ready || !exportsObj) {
            return fallbackResolveCombat(params);
        }
        try {
            const ptr = exportsObj.combat_resolve_round(
                finiteInt(params.p1Move, -1),
                finiteInt(params.p2Move, -1),
                finiteInt(params.p1Action, 0),
                finiteInt(params.p2Action, 0),
                finiteInt(params.p1Overloaded, 0),
                finiteInt(params.p1Energy, 0),
                finiteInt(params.p1Quantum, 0),
                finiteInt(params.p2Overloaded, 0),
                finiteInt(params.p2Energy, 0),
                finiteInt(params.p2Quantum, 0),
                finiteInt(params.p1Combo, 0),
                finiteInt(params.p2Combo, 0),
                finiteInt(params.aiStance, 0)
            );
            ensureViews();
            const uPtr = ptr >>> 0;
            if (!cachedCombatView || cachedCombatPtr !== uPtr || cachedCombatView.buffer !== exportsObj.memory.buffer) {
                cachedCombatView = createView(Int32Array, uPtr, 10);
                cachedCombatPtr = uPtr;
            }
            if (!cachedCombatView) {
                return fallbackResolveCombat(params);
            }
            const r = cachedCombatView;
            return {
                isTie: r[0] === 1,
                p1Win: r[1] === 1,
                p2Win: r[2] === 1,
                p1Delta: r[3],
                p2Delta: r[4],
                p1HpDamage: r[5],
                p2HpDamage: r[6],
                roundBlocked: r[7] === 1,
                effectCode: r[8],
                dmgVal: r[9]
            };
        } catch (err) {
            console.error("[WasmBridge] combat_resolve_round 異常，降級至 JS 引擎：", err);
            return fallbackResolveCombat(params);
        }
    }

    function resizePhysics(w, h) {
        if (!ready || !exportsObj) return;
        const nw = finiteFloat(w, NaN);
        const nh = finiteFloat(h, NaN);
        if (!Number.isFinite(nw) || !Number.isFinite(nh)) return;
        try {
            exportsObj.physics_resize(nw, nh);
        } catch (err) {
            console.error("[WasmBridge] physics_resize 異常：", err);
        }
    }

    function stepPhysics(dt) {
        if (!ready || !exportsObj) return;
        const ndt = finiteFloat(dt, NaN);
        if (!Number.isFinite(ndt)) return;
        try {
            exportsObj.physics_step(ndt);
        } catch (err) {
            console.error("[WasmBridge] physics_step 異常：", err);
        }
    }

    function spawnExplosion(x, y, count, colorType) {
        if (!ready || !exportsObj) return;
        const nx = finiteFloat(x, NaN);
        const ny = finiteFloat(y, NaN);
        if (!Number.isFinite(nx) || !Number.isFinite(ny)) return;
        try {
            exportsObj.physics_spawn_explosion(nx, ny, finiteInt(count, 0), finiteInt(colorType, 0));
        } catch (err) {
            console.error("[WasmBridge] physics_spawn_explosion 異常：", err);
        }
    }

    function getParticlesView() {
        if (!ready || !exportsObj) return null;
        try {
            const rawCount = exportsObj.physics_get_particle_count() | 0;
            if (rawCount <= 0) return null;
            const safeCount = rawCount > maxParticles ? maxParticles : rawCount;
            ensureViews();
            if (!particleViewObj.data || !particleViewObj.data.buffer || particleViewObj.data.buffer.byteLength === 0) {
                return null;
            }
            particleViewObj.count = safeCount;
            return particleViewObj;
        } catch (err) {
            console.error("[WasmBridge] getParticlesView 異常：", err);
            return null;
        }
    }

    return {
        load,
        isReady: () => ready,
        initEngine,
        resetBattle,
        decideAI,
        feedbackAI,
        resolveCombat,
        resizePhysics,
        stepPhysics,
        spawnExplosion,
        getParticlesView
    };
})();
