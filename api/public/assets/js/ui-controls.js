/**
 * KUMO - Controles de UI animados y navegacion suave:
 *  - Menus desplegables KumoSelect (accesibles, sincronizados con <select>)
 *  - Scroll suave con inercia en rueda/touchpad para pagina y contenedores internos
 *  - Scroll animado suave para anclas internas
 *  - Entrada progresiva de elementos (.reveal-item)
 */

(function () {
    'use strict';

    const selectRegistry = new Map();
    let selectUid = 0;

    function getChevronSVG() {
        return '<svg class="kumo-select-chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="6 9 12 15 18 9"></polyline></svg>';
    }

    function closeAllSelects(exceptWrapper = null) {
        selectRegistry.forEach((ctrl) => {
            if (ctrl.wrapper !== exceptWrapper && ctrl.wrapper.classList.contains('is-open')) {
                ctrl.close();
            }
        });
    }

    function patchSelectValueDescriptor(selectEl, onProgrammaticSet) {
        if (selectEl.dataset.kumoValuePatched) return;
        const protoDesc = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value');
        if (!protoDesc || !protoDesc.get || !protoDesc.set) return;

        Object.defineProperty(selectEl, 'value', {
            configurable: true,
            get() {
                return protoDesc.get.call(this);
            },
            set(nextVal) {
                protoDesc.set.call(this, nextVal);
                onProgrammaticSet();
            },
        });
        selectEl.dataset.kumoValuePatched = '1';
    }

    function enhanceSelect(selectEl) {
        if (!(selectEl instanceof HTMLSelectElement)) return null;
        if (selectEl.dataset.nativeSelect === 'true' || selectEl.multiple) return null;
        if (selectEl.dataset.kumoEnhanced === '1') {
            const existing = selectRegistry.get(selectEl);
            if (existing) existing.sync();
            return existing || null;
        }

        const uid = ++selectUid;
        const wrapper = document.createElement('div');
        wrapper.className = 'kumo-select';

        const trigger = document.createElement('button');
        trigger.type = 'button';
        trigger.className = 'kumo-select-trigger';
        trigger.setAttribute('aria-haspopup', 'listbox');
        trigger.setAttribute('aria-expanded', 'false');
        const menuId = 'kumo-select-menu-' + uid;
        trigger.setAttribute('aria-controls', menuId);

        const valueSpan = document.createElement('span');
        valueSpan.className = 'kumo-select-value';
        trigger.appendChild(valueSpan);
        trigger.insertAdjacentHTML('beforeend', getChevronSVG());

        const menu = document.createElement('div');
        menu.className = 'kumo-select-menu';
        menu.id = menuId;
        menu.setAttribute('role', 'listbox');

        selectEl.parentNode.insertBefore(wrapper, selectEl);
        wrapper.appendChild(selectEl);
        wrapper.appendChild(trigger);
        wrapper.appendChild(menu);

        selectEl.dataset.kumoEnhanced = '1';
        selectEl.classList.add('kumo-select-native');
        selectEl.setAttribute('tabindex', '-1');
        selectEl.setAttribute('aria-hidden', 'true');

        if (selectEl.id) {
            const assocLabel = document.querySelector(`label[for="${CSS.escape(selectEl.id)}"]`);
            if (assocLabel) {
                if (!assocLabel.id) assocLabel.id = 'kumo-label-' + uid;
                trigger.setAttribute('aria-labelledby', assocLabel.id + ' ' + (trigger.id = 'kumo-trigger-' + uid));
            }
        }

        let highlightedIdx = -1;

        function rebuildOptions() {
            menu.innerHTML = '';
            const options = Array.from(selectEl.options);
            options.forEach((opt, idx) => {
                const item = document.createElement('button');
                item.type = 'button';
                item.className = 'kumo-select-option';
                item.setAttribute('role', 'option');
                item.dataset.value = opt.value;
                item.dataset.index = String(idx);
                item.textContent = opt.textContent;
                item.disabled = opt.disabled;
                if (opt.selected) {
                    item.classList.add('is-selected');
                    item.setAttribute('aria-selected', 'true');
                } else {
                    item.setAttribute('aria-selected', 'false');
                }
                item.addEventListener('click', (e) => {
                    e.stopPropagation();
                    if (opt.disabled) return;
                    chooseIndex(idx);
                    close(true);
                });
                menu.appendChild(item);
            });
            sync();
        }

        function sync() {
            const selectedOpt = selectEl.selectedOptions[0] || selectEl.options[0];
            valueSpan.textContent = selectedOpt ? selectedOpt.textContent : 'Seleccionar';
            trigger.disabled = selectEl.disabled;
            wrapper.classList.toggle('is-disabled', selectEl.disabled);

            const optionBtns = menu.querySelectorAll('.kumo-select-option');
            optionBtns.forEach((btn, idx) => {
                const isSelected = selectEl.selectedIndex === idx;
                btn.classList.toggle('is-selected', isSelected);
                btn.setAttribute('aria-selected', isSelected ? 'true' : 'false');
            });
        }

        function chooseIndex(idx) {
            const opt = selectEl.options[idx];
            if (!opt || opt.disabled) return;
            const changed = selectEl.selectedIndex !== idx;
            selectEl.selectedIndex = idx;
            sync();
            if (changed) {
                selectEl.dispatchEvent(new Event('change', { bubbles: true }));
                selectEl.dispatchEvent(new Event('input', { bubbles: true }));
            }
        }

        function updateHighlight(nextIdx) {
            const optionBtns = Array.from(menu.querySelectorAll('.kumo-select-option:not(:disabled)'));
            if (optionBtns.length === 0) return;
            highlightedIdx = Math.max(0, Math.min(optionBtns.length - 1, nextIdx));
            optionBtns.forEach((btn, idx) => {
                btn.classList.toggle('is-highlighted', idx === highlightedIdx);
            });
            const activeBtn = optionBtns[highlightedIdx];
            if (activeBtn) {
                activeBtn.scrollIntoView({ block: 'nearest' });
            }
        }

        function open() {
            if (selectEl.disabled) return;
            closeAllSelects(wrapper);

            const rect = trigger.getBoundingClientRect();
            const spaceBelow = window.innerHeight - rect.bottom;
            const spaceAbove = rect.top;
            wrapper.classList.toggle('drop-up', spaceBelow < 220 && spaceAbove > spaceBelow);

            wrapper.classList.add('is-open');
            trigger.setAttribute('aria-expanded', 'true');

            const selectedBtn = menu.querySelector('.kumo-select-option.is-selected');
            const enabledBtns = Array.from(menu.querySelectorAll('.kumo-select-option:not(:disabled)'));
            highlightedIdx = selectedBtn ? enabledBtns.indexOf(selectedBtn) : 0;
            updateHighlight(Math.max(0, highlightedIdx));
        }

        function close(focusTrigger = false) {
            wrapper.classList.remove('is-open');
            trigger.setAttribute('aria-expanded', 'false');
            menu.querySelectorAll('.kumo-select-option.is-highlighted').forEach((el) => {
                el.classList.remove('is-highlighted');
            });
            if (focusTrigger) {
                trigger.focus();
            }
        }

        trigger.addEventListener('click', (e) => {
            e.stopPropagation();
            if (wrapper.classList.contains('is-open')) {
                close();
            } else {
                open();
            }
        });

        trigger.addEventListener('keydown', (e) => {
            const isOpen = wrapper.classList.contains('is-open');
            const enabledBtns = Array.from(menu.querySelectorAll('.kumo-select-option:not(:disabled)'));

            if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                e.preventDefault();
                if (!isOpen) {
                    open();
                    return;
                }
                const delta = e.key === 'ArrowDown' ? 1 : -1;
                updateHighlight((highlightedIdx + delta + enabledBtns.length) % Math.max(1, enabledBtns.length));
                return;
            }

            if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                if (!isOpen) {
                    open();
                } else if (enabledBtns[highlightedIdx]) {
                    chooseIndex(Number(enabledBtns[highlightedIdx].dataset.index));
                    close(true);
                }
                return;
            }

            if (e.key === 'Escape' && isOpen) {
                e.preventDefault();
                close(true);
            }
        });

        selectEl.addEventListener('change', sync);
        const form = selectEl.closest('form');
        if (form) {
            form.addEventListener('reset', () => setTimeout(sync, 0));
        }

        patchSelectValueDescriptor(selectEl, sync);

        const mo = new MutationObserver(() => rebuildOptions());
        mo.observe(selectEl, { childList: true, subtree: true, attributes: true, attributeFilter: ['disabled'] });

        const controller = { wrapper, selectEl, sync, rebuildOptions, open, close };
        selectRegistry.set(selectEl, controller);
        rebuildOptions();
        return controller;
    }

    function enhanceAll(root = document) {
        if (!root || typeof root.querySelectorAll !== 'function') return;
        root.querySelectorAll('select.form-control').forEach((sel) => enhanceSelect(sel));
    }

    /* ============================================================
       Scroll suave global con inercia (rueda del mouse y anclas)
       ============================================================ */
    const scrollerStates = new WeakMap();

    function normalizeWheelDelta(e) {
        let dy = e.deltaY;
        if (e.deltaMode === 1) {
            dy *= 38;
        } else if (e.deltaMode === 2) {
            dy *= window.innerHeight * 0.85;
        }
        return dy;
    }

    function canElementScroll(el, deltaY) {
        if (!el || el === document.documentElement || el === document.body) return false;
        const style = window.getComputedStyle(el);
        const overflowY = style.overflowY;
        if (overflowY !== 'auto' && overflowY !== 'scroll' && overflowY !== 'overlay') return false;
        if (el.scrollHeight <= el.clientHeight + 1) return false;
        const maxTop = el.scrollHeight - el.clientHeight;
        if (deltaY > 0 && el.scrollTop < maxTop - 1) return true;
        if (deltaY < 0 && el.scrollTop > 1) return true;
        return false;
    }

    function findWheelScrollTarget(startNode, deltaY) {
        let node = startNode instanceof Element ? startNode : null;
        while (node && node !== document.documentElement && node !== document.body) {
            if (canElementScroll(node, deltaY)) {
                return node;
            }
            node = node.parentElement;
        }
        return document.scrollingElement || document.documentElement;
    }

    function getOrCreateScrollState(el) {
        let st = scrollerStates.get(el);
        if (!st) {
            st = {
                el,
                current: el.scrollTop,
                target: el.scrollTop,
                rafId: null,
                isWriting: false,
                lerp: 0.14,
            };
            const listenerTarget = (el === document.scrollingElement || el === document.documentElement || el === document.body)
                ? window
                : el;
            listenerTarget.addEventListener('scroll', () => {
                if (!st.isWriting && !st.rafId) {
                    st.current = el.scrollTop;
                    st.target = el.scrollTop;
                }
            }, { passive: true });
            scrollerStates.set(el, st);
        }
        return st;
    }

    function stepSmoothScroll(st) {
        const maxTop = Math.max(0, st.el.scrollHeight - st.el.clientHeight);
        st.target = Math.max(0, Math.min(maxTop, st.target));

        const diff = st.target - st.current;
        if (Math.abs(diff) < 0.45) {
            st.isWriting = true;
            st.el.scrollTop = st.target;
            st.current = st.el.scrollTop;
            st.isWriting = false;
            st.rafId = null;
            return;
        }

        st.current += diff * st.lerp;
        st.isWriting = true;
        st.el.scrollTop = st.current;
        st.isWriting = false;
        st.rafId = requestAnimationFrame(() => stepSmoothScroll(st));
    }

    function smoothScrollWindowTo(targetY, durationMs = 620) {
        const root = document.scrollingElement || document.documentElement;
        const st = getOrCreateScrollState(root);
        if (st.rafId) {
            cancelAnimationFrame(st.rafId);
            st.rafId = null;
        }
        const startY = root.scrollTop;
        const maxTop = Math.max(0, root.scrollHeight - root.clientHeight);
        const destY = Math.max(0, Math.min(maxTop, targetY));
        const dist = destY - startY;
        const startAt = performance.now();

        function animateAnchor(now) {
            const t = Math.min(1, (now - startAt) / durationMs);
            const eased = t < 0.5
                ? 4 * t * t * t
                : 1 - Math.pow(-2 * t + 2, 3) / 2;
            const nextPos = startY + dist * eased;
            st.isWriting = true;
            root.scrollTop = nextPos;
            st.current = root.scrollTop;
            st.target = root.scrollTop;
            st.isWriting = false;

            if (t < 1) {
                st.rafId = requestAnimationFrame(animateAnchor);
            } else {
                st.rafId = null;
            }
        }
        st.rafId = requestAnimationFrame(animateAnchor);
    }

    function initMomentumScroll() {
        window.addEventListener('wheel', (e) => {
            if (e.ctrlKey || e.defaultPrevented) return;
            if (document.documentElement.getAttribute('data-motion') === 'reduced') return;

            const dy = normalizeWheelDelta(e);
            if (Math.abs(dy) < 0.5 && Math.abs(e.deltaX) > 0) return;
            if (Math.abs(dy) < 0.1) return;

            const targetEl = findWheelScrollTarget(e.target, dy);
            const maxTop = Math.max(0, targetEl.scrollHeight - targetEl.clientHeight);
            if (maxTop <= 1) return;

            e.preventDefault();
            const st = getOrCreateScrollState(targetEl);
            if (!st.rafId) {
                st.current = targetEl.scrollTop;
                st.target = targetEl.scrollTop;
            }

            st.lerp = Math.abs(dy) < 22 ? 0.24 : 0.135;
            st.target = Math.max(0, Math.min(maxTop, st.target + dy * 1.15));

            if (!st.rafId) {
                st.rafId = requestAnimationFrame(() => stepSmoothScroll(st));
            }
        }, { passive: false });
    }

    function initSmoothAnchors() {
        document.addEventListener('click', (e) => {
            const link = e.target && e.target.closest ? e.target.closest('a[href^="#"]') : null;
            if (!link) return;
            const hash = link.getAttribute('href');
            if (!hash || hash === '#') return;

            const target = document.getElementById(hash.slice(1));
            if (!target) return;

            e.preventDefault();
            const header = document.querySelector('.landing-header, .app-header');
            const offset = header ? header.getBoundingClientRect().height + 12 : 16;
            const root = document.scrollingElement || document.documentElement;
            const targetTop = Math.max(0, root.scrollTop + target.getBoundingClientRect().top - offset);

            smoothScrollWindowTo(targetTop, 640);

            if (history.replaceState) {
                history.replaceState(null, '', hash);
            }
        });
    }

    function initRevealObserver() {
        const targets = document.querySelectorAll('.reveal-item');
        if (targets.length === 0) return;

        if (!('IntersectionObserver' in window) || document.documentElement.getAttribute('data-motion') === 'reduced') {
            targets.forEach((el) => el.classList.add('is-visible'));
            return;
        }

        const observer = new IntersectionObserver(
            (entries) => {
                entries.forEach((entry) => {
                    if (entry.isIntersecting) {
                        entry.target.classList.add('is-visible');
                        observer.unobserve(entry.target);
                    }
                });
            },
            { threshold: 0.08, rootMargin: '0px 0px -24px 0px' }
        );

        targets.forEach((el) => observer.observe(el));
    }

    document.addEventListener('click', (e) => {
        if (!e.target.closest || !e.target.closest('.kumo-select')) {
            closeAllSelects();
        }
    });

    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') {
            let hadOpen = false;
            selectRegistry.forEach((ctrl) => {
                if (ctrl.wrapper.classList.contains('is-open')) {
                    hadOpen = true;
                }
            });
            if (hadOpen) {
                e.preventDefault();
                e.stopImmediatePropagation();
                closeAllSelects();
            }
        }
    }, true);

    window.KumoSelect = {
        enhanceAll,
        enhance: enhanceSelect,
        refresh(root = document) {
            enhanceAll(root);
            selectRegistry.forEach((ctrl) => ctrl.sync());
        },
        sync(selectEl) {
            const ctrl = selectRegistry.get(selectEl);
            if (ctrl) ctrl.sync();
        },
    };

    window.kumoSmoothScrollTo = smoothScrollWindowTo;

    document.addEventListener('DOMContentLoaded', () => {
        enhanceAll(document);
        initMomentumScroll();
        initSmoothAnchors();
        initRevealObserver();
    });
})();
