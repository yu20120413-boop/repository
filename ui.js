"use strict";

globalThis.UIManager = (() => {
    const STANCE_LABELS = ["均衡姿態", "強攻姿態", "穩守姿態", "量子干擾"];
    const FOCUSABLE_SEL = 'button:not([disabled]), a[href], input:not([disabled]), [tabindex]:not([tabindex="-1"])';
    const modalReturnFocus = new WeakMap();
    const modalKeyHandlers = new WeakMap();

    function escapeHtml(str) {
        if (typeof str !== "string") return "";
        return str.replace(/[&<>"']/g, ch => ({
            "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
        }[ch]));
    }

    function openModal(modalId) {
        const el = document.getElementById(modalId);
        if (!el || !el.hidden) return;
        if (document.activeElement instanceof HTMLElement) {
            modalReturnFocus.set(el, document.activeElement);
        }
        if (!el.hasAttribute("tabindex")) {
            el.setAttribute("tabindex", "-1");
        }
        el.hidden = false;

        const focusables = Array.from(el.querySelectorAll(FOCUSABLE_SEL));
        requestAnimationFrame(() => {
            if (el.hidden) return;
            if (focusables.length > 0 && focusables[0].isConnected) {
                focusables[0].focus();
            } else {
                el.focus();
            }
        });

        const prevHandler = modalKeyHandlers.get(el);
        if (prevHandler) {
            el.removeEventListener("keydown", prevHandler);
        }

        const trapHandler = e => {
            if (e.key !== "Tab") return;
            const list = Array.from(el.querySelectorAll(FOCUSABLE_SEL));
            if (list.length === 0) {
                e.preventDefault();
                el.focus();
                return;
            }
            const first = list[0];
            const last = list[list.length - 1];
            const active = document.activeElement;
            if (!el.contains(active)) {
                e.preventDefault();
                (e.shiftKey ? last : first).focus();
                return;
            }
            if (e.shiftKey && active === first) {
                e.preventDefault();
                last.focus();
            } else if (!e.shiftKey && active === last) {
                e.preventDefault();
                first.focus();
            }
        };
        modalKeyHandlers.set(el, trapHandler);
        el.addEventListener("keydown", trapHandler);
    }

    function closeModal(modalId) {
        const el = document.getElementById(modalId);
        if (!el || el.hidden) return;
        el.hidden = true;
        const trapHandler = modalKeyHandlers.get(el);
        if (trapHandler) {
            el.removeEventListener("keydown", trapHandler);
            modalKeyHandlers.delete(el);
        }
        const prev = modalReturnFocus.get(el);
        modalReturnFocus.delete(el);
        if (prev && prev.isConnected) {
            requestAnimationFrame(() => {
                if (el.hidden && prev.isConnected) {
                    prev.focus();
                }
            });
        }
    }

    function updateAiTelemetry({ aiTier, decision, reset = false, modeLabel = null, isOnline = false } = {}) {
        const modeEl = document.getElementById("hud-ai-mode");
        const stanceEl = document.getElementById("hud-ai-stance");
        const actionEl = document.getElementById("hud-ai-action");
        const pvpMode = Boolean(isOnline) || (typeof modeLabel === "string" && modeLabel.includes("線上"));

        if (modeEl) {
            modeEl.textContent = modeLabel || (aiTier === 1 ? "神經網路高階 AI (WASM)" : "戰術分析低階 AI (WASM)");
        }
        if (pvpMode) {
            if (stanceEl) stanceEl.textContent = "即時同步";
            if (actionEl) actionEl.textContent = reset ? "等待出拳" : "同步完成";
            return;
        }
        if (reset) {
            if (stanceEl) stanceEl.textContent = "待命中";
            if (actionEl) actionEl.textContent = "分析中...";
        } else if (decision && typeof decision === "object") {
            if (stanceEl) {
                const idx = decision.stance;
                stanceEl.textContent = (Number.isInteger(idx) && idx >= 0 && idx < STANCE_LABELS.length)
                    ? STANCE_LABELS[idx]
                    : "均衡姿態";
            }
            if (actionEl) {
                const actName = decision.action === 4 ? "姿態切換" : "戰術出拳";
                if (Number.isFinite(decision.confidence)) {
                    const pct = Math.max(0, Math.min(100, Math.round(decision.confidence * 100)));
                    actionEl.textContent = `${actName} (${pct}%)`;
                } else {
                    actionEl.textContent = actName;
                }
            }
        }
    }

    return {
        escapeHtml,
        openModal,
        closeModal,
        updateAiTelemetry
    };
})();
