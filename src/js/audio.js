"use strict";

globalThis.AudioManager = (() => {
    const SCRIPT_BASE = (document.currentScript && document.currentScript.src) || window.location.href;
    const SOUND_DIR = new URL("../../effect/sound/", SCRIPT_BASE).href;
    const FADE_DURATION_MS = 500;
    const MAX_CONCURRENT_CLONES = 4;
    const CLONE_FALLBACK_TIMEOUT_MS = 5000;

    let sfxMasterVolume = 1.0;
    let bgmMasterVolume = 1.0;
    let isMuted = false;

    const BGM_KEYS = Object.freeze(["lobby", "battle", "dice_battle"]);

    const AUDIO_VOL = Object.freeze(Object.assign(Object.create(null), {
        lobby: 0.22,
        battle: 0.22,
        dice_battle: 0.24,
        attack: 0.6,
        overloaded: 0.8,
        energy: 0.7,
        quantum: 0.7,
        tie: 0.5,
        win: 0.85,
        lose: 0.8,
        click: 0.6,
        countdown: 0.6,
        start: 0.7
    }));

    const SOUND_FILES = Object.freeze(Object.assign(Object.create(null), {
        click: "click.ogg",
        win: "win.ogg",
        lose: "lose.ogg",
        attack: "attack.ogg",
        overloaded: "overloaded.ogg",
        energy: "energy.ogg",
        quantum: "quantum.ogg",
        tie: "tie.ogg",
        countdown: "countdown.ogg",
        start: "start.ogg",
        lobby: "lobby.ogg",
        battle: "battle.ogg",
        dice_battle: "dice_battle.ogg"
    }));

    const sounds = Object.create(null);
    const activeCloneCounts = Object.create(null);
    const sfxRawBuffers = Object.create(null);
    const sfxDecodedBuffers = Object.create(null);
    const sfxDecodingKeys = new Set();

    function getOrCreateAudio(key) {
        if (!Object.hasOwn(SOUND_FILES, key)) return null;
        if (sounds[key]) return sounds[key];
        const isBgm = BGM_KEYS.includes(key);
        const audio = new Audio(`${SOUND_DIR}${SOUND_FILES[key]}`);
        if (isBgm) audio.loop = true;
        audio.preload = isBgm ? "none" : "auto";
        sounds[key] = audio;
        activeCloneCounts[key] = activeCloneCounts[key] || 0;
        return audio;
    }

    let audioCtx = null;
    let currentBGMKey = null;
    let bgmFadeRafId = null;

    function ensureAudioContext() {
        if (audioCtx && audioCtx.state === "closed") {
            audioCtx = null;
        }
        if (!audioCtx) {
            const Ctx = window.AudioContext || window.webkitAudioContext;
            if (Ctx) {
                try {
                    audioCtx = new Ctx();
                } catch (_) {
                    audioCtx = null;
                }
            }
        }
        if (audioCtx && (audioCtx.state === "suspended" || audioCtx.state === "interrupted")) {
            if (typeof audioCtx.resume === "function") {
                Promise.resolve(audioCtx.resume()).catch(() => {});
            }
        }
        return audioCtx;
    }

    function decodeAudioBufferCompat(ctx, arrayBuf) {
        return new Promise((resolve, reject) => {
            try {
                let settled = false;
                const onOk = decoded => {
                    if (!settled) { settled = true; resolve(decoded); }
                };
                const onErr = err => {
                    if (!settled) { settled = true; reject(err); }
                };
                const maybePromise = ctx.decodeAudioData(arrayBuf, onOk, onErr);
                if (maybePromise && typeof maybePromise.then === "function") {
                    maybePromise.then(onOk, onErr);
                }
            } catch (err) {
                reject(err);
            }
        });
    }

    function prefetchSfxBuffers() {
        if (typeof fetch !== "function" || window.location.protocol === "file:") return;
        Object.keys(SOUND_FILES).forEach(key => {
            if (BGM_KEYS.includes(key)) return;
            fetch(`${SOUND_DIR}${SOUND_FILES[key]}`)
                .then(res => (res.ok ? res.arrayBuffer() : null))
                .then(buf => {
                    if (!buf) return;
                    sfxRawBuffers[key] = buf;
                    if (audioCtx && audioCtx.state === "running") {
                        decodeSfxKey(key);
                    }
                })
                .catch(() => {});
        });
    }

    function decodeSfxKey(key) {
        if (!Object.hasOwn(SOUND_FILES, key) || sfxDecodedBuffers[key] || sfxDecodingKeys.has(key) || !sfxRawBuffers[key]) return;
        const ctx = ensureAudioContext();
        if (!ctx) return;
        sfxDecodingKeys.add(key);
        const copy = sfxRawBuffers[key].slice(0);
        decodeAudioBufferCompat(ctx, copy)
            .then(decoded => {
                sfxDecodedBuffers[key] = decoded;
                delete sfxRawBuffers[key];
                sfxDecodingKeys.delete(key);
            })
            .catch(() => {
                sfxDecodingKeys.delete(key);
                getOrCreateAudio(key);
            });
    }

    function removeUnlockListeners() {
        document.removeEventListener("pointerdown", unlockAndDecodeAllSfx);
        document.removeEventListener("keydown", unlockAndDecodeAllSfx);
    }

    function unlockAndDecodeAllSfx() {
        const ctx = ensureAudioContext();
        if (!ctx) return;
        const decodePending = () => Object.keys(sfxRawBuffers).forEach(decodeSfxKey);
        if (ctx.state === "running") {
            removeUnlockListeners();
            decodePending();
        } else if (typeof ctx.resume === "function") {
            Promise.resolve(ctx.resume()).then(() => {
                if (ctx.state === "running") {
                    removeUnlockListeners();
                    decodePending();
                }
            }).catch(() => {});
        }
    }

    prefetchSfxBuffers();
    document.addEventListener("pointerdown", unlockAndDecodeAllSfx);
    document.addEventListener("keydown", unlockAndDecodeAllSfx);

    function getEffectiveSfxVol(type) {
        if (isMuted) return 0;
        const base = Object.hasOwn(AUDIO_VOL, type) ? AUDIO_VOL[type] : 0.7;
        return Math.min(1, Math.max(0, base * sfxMasterVolume));
    }

    function getEffectiveBgmVol(type) {
        if (isMuted) return 0;
        const base = Object.hasOwn(AUDIO_VOL, type) ? AUDIO_VOL[type] : 0.22;
        return Math.min(1, Math.max(0, base * bgmMasterVolume));
    }

    function setVolumes({ bgm, sfx, muted } = {}) {
        if (Number.isFinite(bgm)) bgmMasterVolume = Math.min(1, Math.max(0, bgm));
        if (Number.isFinite(sfx)) sfxMasterVolume = Math.min(1, Math.max(0, sfx));
        if (typeof muted === "boolean") isMuted = muted;
        if (currentBGMKey && sounds[currentBGMKey]) {
            sounds[currentBGMKey].volume = getEffectiveBgmVol(currentBGMKey);
        }
    }

    function stopAllBGM() {
        if (bgmFadeRafId !== null) {
            cancelAnimationFrame(bgmFadeRafId);
            bgmFadeRafId = null;
        }
        BGM_KEYS.forEach(key => {
            if (sounds[key]) {
                sounds[key].pause();
                sounds[key].currentTime = 0;
                sounds[key].volume = 0;
            }
        });
        currentBGMKey = null;
    }

    function suspendContext() {
        if (audioCtx && audioCtx.state === "running" && typeof audioCtx.suspend === "function") {
            Promise.resolve(audioCtx.suspend()).catch(() => {});
        }
    }

    function playDecodedBuffer(type) {
        const buffer = Object.hasOwn(sfxDecodedBuffers, type) ? sfxDecodedBuffers[type] : null;
        if (!buffer) return false;
        const ctx = ensureAudioContext();
        if (!ctx || ctx.state !== "running") return false;
        try {
            const src = ctx.createBufferSource();
            const gain = ctx.createGain();
            src.buffer = buffer;
            gain.gain.value = getEffectiveSfxVol(type);
            src.connect(gain);
            gain.connect(ctx.destination);
            src.onended = () => {
                src.disconnect();
                gain.disconnect();
            };
            src.start(0);
            return true;
        } catch (_) {
            return false;
        }
    }

    function playSynthFallback(type) {
        if (isMuted || sfxMasterVolume <= 0) return;
        try {
            const ctx = ensureAudioContext();
            if (!ctx || ctx.state !== "running") return;
            const now = ctx.currentTime;
            const createTone = (oscType, startFreq, endFreq, startTime, duration, peakGain) => {
                const osc = ctx.createOscillator();
                const gain = ctx.createGain();
                osc.type = oscType;
                osc.connect(gain);
                gain.connect(ctx.destination);
                osc.frequency.setValueAtTime(startFreq, startTime);
                if (endFreq && endFreq !== startFreq) {
                    osc.frequency.exponentialRampToValueAtTime(endFreq, startTime + duration);
                }
                const scaledGain = Math.max(0.002, peakGain * sfxMasterVolume);
                gain.gain.setValueAtTime(scaledGain, startTime);
                gain.gain.exponentialRampToValueAtTime(0.001, startTime + duration);
                osc.onended = () => { osc.disconnect(); gain.disconnect(); };
                osc.start(startTime);
                osc.stop(startTime + duration);
            };
            if (type === "click") createTone("sine", 780, 1280, now, 0.06, 0.12);
            else if (type === "countdown") createTone("triangle", 520, 520, now, 0.14, 0.16);
            else if (type === "start") createTone("sawtooth", 523.25, 1046.5, now, 0.32, 0.2);
            else if (type === "attack") createTone("sawtooth", 300, 58, now, 0.22, 0.26);
            else if (type === "overloaded") createTone("sawtooth", 600, 100, now, 0.35, 0.3);
            else if (type === "energy") createTone("square", 540, 920, now, 0.18, 0.18);
            else if (type === "quantum") createTone("sine", 420, 1260, now, 0.3, 0.2);
            else if (type === "tie") createTone("sine", 400, 400, now, 0.15, 0.1);
            else if (type === "win") {
                [523.25, 659.25, 783.99, 1046.5].forEach((freq, idx) =>
                    createTone("triangle", freq, freq, now + idx * 0.09, 0.25, 0.16)
                );
            } else if (type === "lose") {
                [392, 349.23, 311.13, 261.63].forEach((freq, idx) =>
                    createTone("sawtooth", freq, freq, now + idx * 0.12, 0.28, 0.15)
                );
            } else if (type === "dice_roll") {
                [520, 680, 590, 760].forEach((freq, idx) =>
                    createTone("triangle", freq, freq * 0.72, now + idx * 0.055, 0.06, 0.16)
                );
            } else if (type === "dice_double") {
                [587.33, 739.99, 880, 1174.66].forEach((freq, idx) =>
                    createTone("triangle", freq, freq * 1.02, now + idx * 0.06, 0.26, 0.18)
                );
            } else if (type === "dice_skill") {
                createTone("sine", 480, 1180, now, 0.24, 0.18);
                createTone("triangle", 720, 1440, now + 0.05, 0.2, 0.12);
            } else if (type === "dice_chance") {
                [523.25, 659.25, 783.99].forEach((freq, idx) =>
                    createTone("sine", freq, freq * 1.05, now + idx * 0.07, 0.18, 0.16)
                );
            } else if (type === "dice_fate") {
                [466.16, 369.99, 277.18].forEach((freq, idx) =>
                    createTone("sawtooth", freq, freq * 0.9, now + idx * 0.08, 0.2, 0.14)
                );
            } else if (type === "dice_block") {
                createTone("square", 660, 440, now, 0.14, 0.15);
                createTone("sine", 880, 1320, now + 0.06, 0.16, 0.15);
            }
        } catch (_) {}
    }

    function playSound(type) {
        if (isMuted || sfxMasterVolume <= 0) return;

        if (playDecodedBuffer(type)) return;
        if (Object.hasOwn(sfxRawBuffers, type)) decodeSfxKey(type);

        const track = Object.hasOwn(SOUND_FILES, type) ? getOrCreateAudio(type) : null;
        if (track) {
            try {
                const canClone = !track.paused && !track.loop && track.readyState >= 2 && (activeCloneCounts[type] || 0) < MAX_CONCURRENT_CLONES;
                const player = canClone ? track.cloneNode() : track;
                let releaseClone = null;
                if (canClone) {
                    activeCloneCounts[type] = (activeCloneCounts[type] || 0) + 1;
                    let released = false;
                    let safetyTimer = null;
                    releaseClone = () => {
                        if (released) return;
                        released = true;
                        if (safetyTimer !== null) {
                            clearTimeout(safetyTimer);
                            safetyTimer = null;
                        }
                        activeCloneCounts[type] = Math.max(0, (activeCloneCounts[type] || 1) - 1);
                        player.onended = null;
                        player.onerror = null;
                    };
                    player.onended = releaseClone;
                    player.onerror = releaseClone;
                    const durMs = Number.isFinite(player.duration) && player.duration > 0
                        ? Math.min(CLONE_FALLBACK_TIMEOUT_MS, Math.ceil(player.duration * 1000) + 500)
                        : CLONE_FALLBACK_TIMEOUT_MS;
                    safetyTimer = setTimeout(releaseClone, durMs);
                } else if (track.readyState >= 2) {
                    track.currentTime = 0;
                }
                player.volume = getEffectiveSfxVol(type);
                Promise.resolve(player.play()).catch(() => {
                    if (releaseClone) releaseClone();
                    playSynthFallback(type);
                });
            } catch (_) {
                playSynthFallback(type);
            }
        } else {
            playSynthFallback(type);
        }
    }

    function switchBGM(target) {
        if (!BGM_KEYS.includes(target)) return Promise.resolve(false);
        const nextTrack = getOrCreateAudio(target);
        if (!nextTrack) return Promise.resolve(false);

        if (currentBGMKey === target && !nextTrack.paused && bgmFadeRafId === null) {
            nextTrack.volume = getEffectiveBgmVol(target);
            return Promise.resolve(true);
        }
        if (bgmFadeRafId !== null) {
            cancelAnimationFrame(bgmFadeRafId);
            bgmFadeRafId = null;
        }

        const prevKey = currentBGMKey;
        const prevTrack = prevKey && sounds[prevKey] ? sounds[prevKey] : null;
        const prevStartVol = prevTrack ? prevTrack.volume : 0;

        BGM_KEYS.forEach(key => {
            if (sounds[key] && sounds[key] !== prevTrack && sounds[key] !== nextTrack) {
                sounds[key].pause();
                sounds[key].currentTime = 0;
                sounds[key].volume = 0;
            }
        });

        currentBGMKey = target;
        const nextStartVol = nextTrack.paused ? 0 : nextTrack.volume;
        nextTrack.volume = nextStartVol;
        let playAborted = false;

        const playResult = Promise.resolve(nextTrack.play()).then(
            () => {
                if (currentBGMKey !== target) {
                    nextTrack.pause();
                    nextTrack.currentTime = 0;
                    nextTrack.volume = 0;
                    return false;
                }
                return true;
            },
            () => {
                playAborted = true;
                if (bgmFadeRafId !== null) {
                    cancelAnimationFrame(bgmFadeRafId);
                    bgmFadeRafId = null;
                }
                if (currentBGMKey === target) {
                    if (prevTrack && prevTrack !== nextTrack && !prevTrack.paused && prevKey) {
                        currentBGMKey = prevKey;
                        prevTrack.volume = getEffectiveBgmVol(prevKey);
                    } else {
                        if (prevTrack && prevTrack !== nextTrack) {
                            prevTrack.pause();
                            prevTrack.currentTime = 0;
                            prevTrack.volume = 0;
                        }
                        currentBGMKey = null;
                    }
                }
                return false;
            }
        );

        if (document.hidden) {
            if (prevTrack && prevTrack !== nextTrack) {
                prevTrack.pause();
                prevTrack.currentTime = 0;
                prevTrack.volume = 0;
            }
            nextTrack.volume = getEffectiveBgmVol(target);
            return playResult;
        }

        const startTime = performance.now();
        function stepFade(now) {
            if (playAborted || currentBGMKey !== target) {
                bgmFadeRafId = null;
                return;
            }
            const liveTargetVol = getEffectiveBgmVol(target);
            const progress = document.hidden ? 1 : Math.min(1, (now - startTime) / FADE_DURATION_MS);
            if (prevTrack && prevTrack !== nextTrack) {
                prevTrack.volume = Math.max(0, prevStartVol * (1 - progress));
            }
            nextTrack.volume = Math.min(liveTargetVol, Math.max(0, nextStartVol + (liveTargetVol - nextStartVol) * progress));
            if (progress < 1) {
                bgmFadeRafId = requestAnimationFrame(stepFade);
            } else {
                if (prevTrack && prevTrack !== nextTrack) {
                    prevTrack.pause();
                    prevTrack.currentTime = 0;
                    prevTrack.volume = 0;
                }
                nextTrack.volume = liveTargetVol;
                bgmFadeRafId = null;
            }
        }
        bgmFadeRafId = requestAnimationFrame(stepFade);
        return playResult;
    }

    return { playSound, switchBGM, stopAllBGM, setVolumes, suspendContext };
})();
