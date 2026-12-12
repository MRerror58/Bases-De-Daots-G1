/**
 * KUMO - Motor modular AsciiWake fluido
 *
 * Comportamiento:
 *  - Fondo plano uniforme de un solo caracter simple por seccion/elemento (data-ascii-bg)
 *  - Sin figuras autonomas ni lineas diagonales moviendose solas
 *  - Reacciona unicamente al cursor (estela suave a 60fps con rAF) y a ondas radiales por click
 *  - Configurable por <section> o cualquier contenedor con data-ascii-* o KumoAsciiWake.attach()
 */

(function () {
    'use strict';

    const PULSE_SPEED_PX_SEC = 340;
    const PULSE_MAX_LIFE_SEC = 1.25;
    const instances = new WeakMap();
    const activeRegistry = new Set();

    function toGlyphList(raw, fallback) {
        const str = typeof raw === 'string' && raw.length > 0 ? raw : fallback;
        return Array.from(str);
    }

    function readThemeColors() {
        const isDark = document.documentElement.getAttribute('data-theme') === 'dark';
        if (isDark) {
            return {
                bgRgb: '143, 163, 183',
                midRgb: '94, 194, 230',
                activeRgb: '245, 158, 11',
                waveRgb: '125, 211, 252',
                baseAlpha: 0.20,
            };
        }
        return {
            bgRgb: '60, 78, 96',
            midRgb: '22, 78, 104',
            activeRgb: '180, 83, 9',
            waveRgb: '22, 78, 104',
            baseAlpha: 0.16,
        };
    }

    const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

    function attach(hostEl, userOpts = {}) {
        if (!hostEl || !(hostEl instanceof HTMLElement)) return null;
        if (instances.has(hostEl)) return instances.get(hostEl);

        const ds = hostEl.dataset || {};
        const bgGlyphRaw = userOpts.bgChar ?? userOpts.bgChars ?? ds.asciiBg ?? '·';
        const bgGlyph = Array.from(String(bgGlyphRaw).trim() || '·')[0] || '·';

        const opts = {
            bgChar: bgGlyph,
            wakeChars: toGlyphList(userOpts.wakeChars ?? userOpts.midChars ?? ds.asciiMid, ':+*'),
            activeChars: toGlyphList(userOpts.activeChars ?? ds.asciiActive, '#@'),
            waveChars: toGlyphList(userOpts.waveChars ?? ds.asciiWave, '~^*+O'),
            bgColor: userOpts.bgColor || ds.asciiBgColor || '',
            midColor: userOpts.midColor || ds.asciiMidColor || '',
            activeColor: userOpts.activeColor || ds.asciiActiveColor || '',
            waveColor: userOpts.waveColor || ds.asciiWaveColor || '',
            cellSize: Math.max(12, Math.min(28, Number(userOpts.cellSize ?? ds.asciiCell ?? 16))),
            radius: Math.max(80, Math.min(260, Number(userOpts.radius ?? ds.asciiRadius ?? 150))),
        };

        const computed = window.getComputedStyle(hostEl);
        if (computed.position === 'static') {
            hostEl.style.position = 'relative';
        }
        hostEl.classList.add('ascii-wake-host');

        const canvas = document.createElement('canvas');
        canvas.className = 'ascii-wake-canvas';
        canvas.setAttribute('aria-hidden', 'true');
        hostEl.prepend(canvas);

        const ctx = canvas.getContext('2d');
        if (!ctx) return null;

        const state = {
            hostEl,
            canvas,
            ctx,
            opts,
            width: 0,
            height: 0,
            cols: 0,
            rows: 0,
            pointer: { x: 0, y: 0, active: false, glow: 0 },
            smoothPointer: { x: 0, y: 0 },
            pulses: [],
            rafId: 0,
            visible: true,
            destroyed: false,
        };

        function resize() {
            const rect = hostEl.getBoundingClientRect();
            const w = Math.max(1, Math.floor(rect.width));
            const h = Math.max(1, Math.floor(rect.height));
            const dpr = Math.min(window.devicePixelRatio || 1, 1.5);

            state.width = w;
            state.height = h;
            state.cols = Math.max(2, Math.ceil(w / opts.cellSize) + 1);
            state.rows = Math.max(2, Math.ceil(h / opts.cellSize) + 1);

            if (!state.pointer.active) {
                state.pointer.x = w * 0.5;
                state.pointer.y = h * 0.5;
                state.smoothPointer.x = state.pointer.x;
                state.smoothPointer.y = state.pointer.y;
            }

            canvas.width = Math.floor(w * dpr);
            canvas.height = Math.floor(h * dpr);
            ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
            scheduleFrame();
        }

        function render(nowMs) {
            state.rafId = 0;
            if (state.destroyed || state.width <= 1 || state.height <= 1) return;

            const seconds = nowMs * 0.001;
            const targetGlow = state.pointer.active ? 1 : 0;
            state.pointer.glow += (targetGlow - state.pointer.glow) * 0.12;
            state.smoothPointer.x += (state.pointer.x - state.smoothPointer.x) * 0.14;
            state.smoothPointer.y += (state.pointer.y - state.smoothPointer.y) * 0.14;

            const colors = readThemeColors();
            const cell = opts.cellSize;
            const radius = opts.radius;
            const ramp = [...opts.wakeChars, ...opts.activeChars];

            ctx.clearRect(0, 0, state.width, state.height);
            ctx.font = `600 ${Math.max(11, cell - 3)}px "Consolas", "Cascadia Mono", monospace`;
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';

            for (let row = 0; row < state.rows; row += 1) {
                const y = (row + 0.5) * cell;
                for (let col = 0; col < state.cols; col += 1) {
                    const x = (col + 0.5) * cell;

                    let cursorEnergy = 0;
                    if (state.pointer.glow > 0.01) {
                        const dist = Math.hypot(x - state.smoothPointer.x, y - state.smoothPointer.y);
                        if (dist < radius) {
                            const norm = 1 - dist / radius;
                            cursorEnergy = clamp(norm * norm * 1.15 * state.pointer.glow, 0, 1);
                        }
                    }

                    let waveEnergy = 0;
                    for (let p = 0; p < state.pulses.length; p += 1) {
                        const pulse = state.pulses[p];
                        const distP = Math.hypot(x - pulse.x, y - pulse.y);
                        const ringDist = Math.abs(distP - pulse.radius);
                        if (ringDist < 38) {
                            const strength = (1 - ringDist / 38) * pulse.strength;
                            if (strength > waveEnergy) waveEnergy = strength;
                        }
                    }

                    let glyph = opts.bgChar;
                    let fillStyle = opts.bgColor || `rgba(${colors.bgRgb}, ${colors.baseAlpha})`;

                    if (waveEnergy > 0.08) {
                        const wIdx = clamp(Math.floor(waveEnergy * opts.waveChars.length), 0, opts.waveChars.length - 1);
                        glyph = opts.waveChars[wIdx];
                        fillStyle = opts.waveColor || `rgba(${colors.waveRgb}, ${clamp(0.32 + waveEnergy * 0.65, 0.25, 0.96)})`;
                    } else if (cursorEnergy > 0.06) {
                        const rIdx = clamp(Math.floor(cursorEnergy * ramp.length), 0, ramp.length - 1);
                        glyph = ramp[rIdx];
                        if (cursorEnergy >= 0.62) {
                            fillStyle = opts.activeColor || `rgba(${colors.activeRgb}, ${clamp(0.42 + cursorEnergy * 0.52, 0.35, 0.94)})`;
                        } else {
                            fillStyle = opts.midColor || `rgba(${colors.midRgb}, ${clamp(0.28 + cursorEnergy * 0.60, 0.24, 0.85)})`;
                        }
                    }

                    ctx.fillStyle = fillStyle;
                    ctx.fillText(glyph, x, y);
                }
            }

            // Avanza ondas activas generadas por click
            for (let i = state.pulses.length - 1; i >= 0; i -= 1) {
                const pulse = state.pulses[i];
                const age = (nowMs - pulse.started) / 1000;
                pulse.radius = age * PULSE_SPEED_PX_SEC;
                pulse.strength = Math.max(0, 0.95 - (age / PULSE_MAX_LIFE_SEC) * 0.95);
                if (age >= PULSE_MAX_LIFE_SEC) {
                    state.pulses.splice(i, 1);
                }
            }

            const stillMovingPointer =
                Math.abs(state.pointer.x - state.smoothPointer.x) > 0.4 ||
                Math.abs(state.pointer.y - state.smoothPointer.y) > 0.4 ||
                Math.abs(targetGlow - state.pointer.glow) > 0.015;

            if (!document.hidden && state.visible && (stillMovingPointer || state.pulses.length > 0)) {
                scheduleFrame();
            }
        }

        function scheduleFrame() {
            if (state.destroyed || state.rafId) return;
            state.rafId = window.requestAnimationFrame(render);
        }

        function onPointerMove(e) {
            const rect = hostEl.getBoundingClientRect();
            state.pointer.x = e.clientX - rect.left;
            state.pointer.y = e.clientY - rect.top;
            state.pointer.active = true;
            scheduleFrame();
        }

        function onPointerLeave() {
            state.pointer.active = false;
            scheduleFrame();
        }

        function onPointerDown(e) {
            const rect = hostEl.getBoundingClientRect();
            const cx = e.clientX - rect.left;
            const cy = e.clientY - rect.top;
            state.pulses.push({
                x: cx,
                y: cy,
                radius: 0,
                strength: 0.95,
                started: performance.now(),
            });
            scheduleFrame();
        }

        hostEl.addEventListener('pointermove', onPointerMove, { passive: true });
        hostEl.addEventListener('mousemove', onPointerMove, { passive: true });
        hostEl.addEventListener('pointerleave', onPointerLeave, { passive: true });
        hostEl.addEventListener('pointerdown', onPointerDown, { passive: true });

        let ro = null;
        if ('ResizeObserver' in window) {
            ro = new ResizeObserver(resize);
            ro.observe(hostEl);
        } else {
            window.addEventListener('resize', resize);
        }

        let io = null;
        if ('IntersectionObserver' in window) {
            io = new IntersectionObserver(
                (entries) => {
                    entries.forEach((entry) => {
                        state.visible = entry.isIntersecting;
                        if (state.visible) scheduleFrame();
                    });
                },
                { threshold: 0.01 }
            );
            io.observe(hostEl);
        }

        const api = {
            hostEl,
            updateOptions(nextOpts = {}) {
                if (nextOpts.bgChar !== undefined || nextOpts.bgChars !== undefined) {
                    const nextRaw = String(nextOpts.bgChar ?? nextOpts.bgChars ?? '·').trim() || '·';
                    opts.bgChar = Array.from(nextRaw)[0] || '·';
                }
                if (nextOpts.wakeChars !== undefined || nextOpts.midChars !== undefined) {
                    opts.wakeChars = toGlyphList(nextOpts.wakeChars ?? nextOpts.midChars, ':+*');
                }
                if (nextOpts.activeChars !== undefined) {
                    opts.activeChars = toGlyphList(nextOpts.activeChars, '#@');
                }
                if (nextOpts.waveChars !== undefined) {
                    opts.waveChars = toGlyphList(nextOpts.waveChars, '~^*+O');
                }
                if (nextOpts.bgColor !== undefined) opts.bgColor = nextOpts.bgColor;
                if (nextOpts.midColor !== undefined) opts.midColor = nextOpts.midColor;
                if (nextOpts.activeColor !== undefined) opts.activeColor = nextOpts.activeColor;
                if (nextOpts.waveColor !== undefined) opts.waveColor = nextOpts.waveColor;
                scheduleFrame();
            },
            triggerWave(x, y) {
                const wx = typeof x === 'number' ? x : state.width * 0.5;
                const wy = typeof y === 'number' ? y : state.height * 0.5;
                state.pulses.push({
                    x: wx,
                    y: wy,
                    radius: 0,
                    strength: 0.95,
                    started: performance.now(),
                });
                scheduleFrame();
            },
            redraw() {
                scheduleFrame();
            },
            destroy() {
                state.destroyed = true;
                if (state.rafId) cancelAnimationFrame(state.rafId);
                hostEl.removeEventListener('pointermove', onPointerMove);
                hostEl.removeEventListener('mousemove', onPointerMove);
                hostEl.removeEventListener('pointerleave', onPointerLeave);
                hostEl.removeEventListener('pointerdown', onPointerDown);
                if (ro) ro.disconnect();
                if (io) io.disconnect();
                if (canvas.parentElement) canvas.remove();
                instances.delete(hostEl);
                activeRegistry.delete(api);
            },
        };

        instances.set(hostEl, api);
        activeRegistry.add(api);
        resize();
        return api;
    }

    function initAll(root = document) {
        if (!root || typeof root.querySelectorAll !== 'function') return;
        root.querySelectorAll('[data-ascii-wake]').forEach((el) => attach(el));
    }

    const themeObserver = new MutationObserver(() => {
        activeRegistry.forEach((inst) => inst.redraw());
    });

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', () => {
            initAll(document);
            themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
        });
    } else {
        initAll(document);
        themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    }

    window.KumoAsciiWake = {
        attach,
        initAll,
        get(el) {
            return instances.get(el) || null;
        },
    };
})();
