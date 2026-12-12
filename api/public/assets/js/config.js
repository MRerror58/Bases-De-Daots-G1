/**
 * KUMO - Utilidades globales: tema, sidebar colapsable, modales, toasts apilables y escape HTML.
 */

function getAppRootUrl() {
    if (typeof window !== 'undefined' && window.__APP_ROOT__) {
        return window.__APP_ROOT__;
    }
    return document.documentElement?.getAttribute('data-app-root') || './';
}

function initTheme() {
    let saved = null;
    try {
        saved = localStorage.getItem('km_theme');
    } catch (_) {
        saved = null;
    }
    const theme = saved === 'dark' ? 'dark' : 'light';
    setTheme(theme);
}

function toggleTheme() {
    const current = document.documentElement.getAttribute('data-theme') || 'light';
    setTheme(current === 'dark' ? 'light' : 'dark');
}

function setTheme(theme) {
    const normalized = theme === 'dark' ? 'dark' : 'light';
    document.documentElement.setAttribute('data-theme', normalized);
    try {
        localStorage.setItem('km_theme', normalized);
    } catch (_) {
        // Sin persistencia si el navegador bloquea storage
    }
    updateThemeUI(normalized);
}

function updateThemeUI(theme) {
    const btn = document.getElementById('themeToggle');
    const label = document.getElementById('themeToggleLabel');
    if (btn) {
        const nextText = theme === 'dark' ? 'Modo claro' : 'Modo oscuro';
        btn.setAttribute('aria-label', 'Cambiar a ' + nextText.toLowerCase());
        btn.setAttribute('title', nextText);
        btn.setAttribute('aria-pressed', theme === 'dark' ? 'true' : 'false');
    }
    if (label) {
        label.textContent = theme === 'dark' ? 'Claro' : 'Oscuro';
    }
}

/* ============================================================
   Sidebar colapsable persistente (Panel y Tienda)
   ============================================================ */
function initSidebarCollapseState() {
    let collapsed = false;
    try {
        collapsed = localStorage.getItem('km_sidebar_collapsed') === '1';
    } catch (_) {
        collapsed = false;
    }
    document.documentElement.setAttribute('data-sidebar-collapsed', collapsed ? '1' : '0');
}

function applySidebarCollapsedDOM(collapsed) {
    const flag = collapsed ? '1' : '0';
    document.documentElement.setAttribute('data-sidebar-collapsed', flag);
    if (document.body) {
        document.body.classList.toggle('sidebar-collapsed', collapsed);
    }
    const collapseBtn = document.getElementById('sidebarCollapseBtn');
    if (collapseBtn) {
        collapseBtn.setAttribute('aria-expanded', collapsed ? 'false' : 'true');
        collapseBtn.setAttribute('title', collapsed ? 'Expandir barra lateral' : 'Encoger barra lateral');
        collapseBtn.setAttribute('aria-label', collapsed ? 'Expandir barra lateral' : 'Encoger barra lateral');
    }
}

function setSidebarCollapsed(collapsed) {
    const next = Boolean(collapsed);
    try {
        localStorage.setItem('km_sidebar_collapsed', next ? '1' : '0');
    } catch (_) {
        // Storage opcional
    }
    applySidebarCollapsedDOM(next);
}

function toggleSidebarCollapse() {
    const isCollapsed = document.documentElement.getAttribute('data-sidebar-collapsed') === '1';
    setSidebarCollapsed(!isCollapsed);
}

/* ============================================================
   Modales accesibles con trampa de foco
   ============================================================ */
const __modalFocusState = new Map();

function getModalFocusableElements(modal) {
    return Array.from(
        modal.querySelectorAll(
            'a[href], button:not([disabled]), textarea:not([disabled]), input:not([type="hidden"]):not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])'
        )
    ).filter((el) => el.offsetParent !== null);
}

function openModal(id) {
    const overlay = document.getElementById(id);
    if (!overlay) return;

    const trigger = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    overlay.classList.add('active');
    overlay.setAttribute('aria-hidden', 'false');

    const focusables = getModalFocusableElements(overlay);
    if (focusables.length > 0) {
        focusables[0].focus();
    }

    function onKeyDown(e) {
        if (e.key === 'Escape') {
            e.preventDefault();
            closeModal(id);
            return;
        }
        if (e.key !== 'Tab') return;
        const items = getModalFocusableElements(overlay);
        if (items.length === 0) return;
        const first = items[0];
        const last = items[items.length - 1];
        if (e.shiftKey && document.activeElement === first) {
            e.preventDefault();
            last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
            e.preventDefault();
            first.focus();
        }
    }

    const existing = __modalFocusState.get(id);
    if (existing && existing.onKeyDown) {
        overlay.removeEventListener('keydown', existing.onKeyDown);
    }
    overlay.addEventListener('keydown', onKeyDown);
    __modalFocusState.set(id, { trigger, onKeyDown });
}

function closeModal(id) {
    const overlay = document.getElementById(id);
    if (!overlay) return;
    overlay.classList.remove('active');
    overlay.setAttribute('aria-hidden', 'true');

    const state = __modalFocusState.get(id);
    if (state) {
        if (state.onKeyDown) {
            overlay.removeEventListener('keydown', state.onKeyDown);
        }
        if (state.trigger && typeof state.trigger.focus === 'function') {
            state.trigger.focus();
        }
        __modalFocusState.delete(id);
    }
}

document.addEventListener('click', (e) => {
    if (e.target && e.target.classList && e.target.classList.contains('modal-overlay')) {
        closeModal(e.target.id);
    }
});

document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
        const activeModals = document.querySelectorAll('.modal-overlay.active');
        if (activeModals.length > 0) {
            const topModal = activeModals[activeModals.length - 1];
            closeModal(topModal.id);
        }
    }
});

/* ============================================================
   Toasts apilables: se acumulan, expanden en hover y esperan 3s al salir
   ============================================================ */
const __toastDeck = {
    items: [],
    expanded: false,
    pointerInside: false,
    container: null,
    seq: 0,
};

function ensureToastContainer() {
    let container = document.getElementById('toast-container');
    if (container && __toastDeck.container === container) {
        return container;
    }

    if (!container) {
        container = document.createElement('div');
        container.id = 'toast-container';
        container.setAttribute('aria-label', 'Notificaciones');
        document.body.appendChild(container);
    }

    if (!container.dataset.stackBound) {
        container.dataset.stackBound = '1';
        container.addEventListener('mouseenter', () => {
            __toastDeck.pointerInside = true;
            expandToastDeck();
        });
        container.addEventListener('mouseleave', () => {
            __toastDeck.pointerInside = false;
            collapseToastDeckAndSchedule(3000);
        });
        container.addEventListener('focusin', () => {
            expandToastDeck();
        });
        container.addEventListener('focusout', () => {
            setTimeout(() => {
                if (!container.contains(document.activeElement) && !__toastDeck.pointerInside) {
                    collapseToastDeckAndSchedule(3000);
                }
            }, 30);
        });
    }

    __toastDeck.container = container;
    return container;
}

function clearToastTimer(item) {
    if (item && item.timerId) {
        clearTimeout(item.timerId);
        item.timerId = null;
    }
}

function scheduleToastDismiss(item, delayMs) {
    clearToastTimer(item);
    if (__toastDeck.expanded || __toastDeck.pointerInside) {
        return;
    }
    item.timerId = setTimeout(() => {
        dismissToastById(item.id);
    }, Math.max(300, Number(delayMs) || 3000));
}

function expandToastDeck() {
    __toastDeck.expanded = true;
    __toastDeck.items.forEach(clearToastTimer);
    layoutToastDeck();
}

function collapseToastDeckAndSchedule(delayAfterLeave = 3000) {
    __toastDeck.expanded = false;
    layoutToastDeck();
    __toastDeck.items.forEach((item, idx) => {
        scheduleToastDismiss(item, delayAfterLeave + idx * 80);
    });
}

function dismissToastById(id) {
    const idx = __toastDeck.items.findIndex((entry) => entry.id === id);
    if (idx === -1) return;

    const [item] = __toastDeck.items.splice(idx, 1);
    clearToastTimer(item);
    item.el.classList.add('toast-leaving');
    layoutToastDeck();

    setTimeout(() => {
        if (item.el.parentElement) {
            item.el.remove();
        }
        if (__toastDeck.items.length === 0 && __toastDeck.container) {
            __toastDeck.expanded = false;
            __toastDeck.container.classList.remove('is-expanded');
            __toastDeck.container.style.height = '0px';
        }
    }, 220);
}

function layoutToastDeck() {
    const container = __toastDeck.container;
    if (!container) return;

    const items = __toastDeck.items;
    if (items.length === 0) {
        container.classList.remove('is-expanded');
        container.style.height = '0px';
        return;
    }

    items.forEach((entry, index) => {
        if (!entry.naturalHeight || entry.naturalHeight < 40) {
            entry.el.style.maxHeight = 'none';
            entry.naturalHeight = Math.max(54, entry.el.offsetHeight);
        }
        if (entry.badgeEl) {
            if (!__toastDeck.expanded && index === 0 && items.length > 1) {
                entry.badgeEl.textContent = '+' + (items.length - 1);
                entry.badgeEl.classList.remove('hidden');
            } else {
                entry.badgeEl.textContent = '';
                entry.badgeEl.classList.add('hidden');
            }
        }
    });

    if (__toastDeck.expanded) {
        container.classList.add('is-expanded');
        let y = 0;
        items.forEach((entry, index) => {
            entry.el.style.zIndex = String(200 - index);
            entry.el.style.maxHeight = (entry.naturalHeight + 48) + 'px';
            entry.el.style.opacity = '1';
            entry.el.style.pointerEvents = 'auto';
            entry.el.style.transform = 'translate3d(0, ' + y + 'px, 0) scale(1)';
            y += entry.naturalHeight + 10;
        });
        container.style.height = Math.max(0, y - 10) + 'px';
        return;
    }

    container.classList.remove('is-expanded');
    const frontH = items[0].naturalHeight;
    const peekStep = 9;
    const visibleBacks = Math.min(2, items.length - 1);

    items.forEach((entry, index) => {
        entry.el.style.zIndex = String(200 - index);
        if (index === 0) {
            entry.el.style.maxHeight = (frontH + 48) + 'px';
            entry.el.style.opacity = '1';
            entry.el.style.pointerEvents = 'auto';
            entry.el.style.transform = 'translate3d(0, 0, 0) scale(1)';
        } else if (index <= 2) {
            let y = index * peekStep;
            if (entry.naturalHeight <= frontH) {
                y = (frontH + index * peekStep) - entry.naturalHeight;
                entry.el.style.maxHeight = (entry.naturalHeight + 48) + 'px';
            } else {
                entry.el.style.maxHeight = frontH + 'px';
            }
            const scale = index === 1 ? 0.96 : 0.92;
            entry.el.style.opacity = index === 1 ? '0.92' : '0.80';
            entry.el.style.pointerEvents = 'auto';
            entry.el.style.transform = 'translate3d(0, ' + y + 'px, 0) scale(' + scale + ')';
        } else {
            entry.el.style.maxHeight = frontH + 'px';
            entry.el.style.opacity = '0';
            entry.el.style.pointerEvents = 'none';
            entry.el.style.transform = 'translate3d(0, ' + (visibleBacks * peekStep) + 'px, 0) scale(0.88)';
        }
    });

    container.style.height = (frontH + visibleBacks * peekStep) + 'px';
}

function showToast(message, type = 'success', duration = 4000) {
    const container = ensureToastContainer();
    const safeType = ['success', 'error', 'warning'].includes(type) ? type : 'success';
    const toastId = ++__toastDeck.seq;

    const toast = document.createElement('div');
    toast.className = `toast-popup toast-${safeType} toast-entering`;
    toast.setAttribute('role', safeType === 'error' || safeType === 'warning' ? 'alert' : 'status');
    toast.setAttribute('aria-live', safeType === 'error' || safeType === 'warning' ? 'assertive' : 'polite');

    const body = document.createElement('div');
    body.className = 'toast-body';

    const badge = document.createElement('span');
    badge.className = 'toast-stack-count hidden';

    const textSpan = document.createElement('span');
    textSpan.textContent = String(message ?? '');

    body.appendChild(badge);
    body.appendChild(textSpan);

    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'toast-close';
    closeBtn.setAttribute('aria-label', 'Cerrar notificacion');
    closeBtn.textContent = '×';
    closeBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        dismissToastById(toastId);
    });

    toast.appendChild(body);
    toast.appendChild(closeBtn);
    container.prepend(toast);

    const naturalHeight = Math.max(54, toast.offsetHeight);
    const entry = {
        id: toastId,
        el: toast,
        badgeEl: badge,
        naturalHeight,
        timerId: null,
        duration: Number(duration) || 4000,
    };

    __toastDeck.items.unshift(entry);
    layoutToastDeck();

    requestAnimationFrame(() => {
        toast.classList.remove('toast-entering');
    });

    if (!__toastDeck.expanded && !__toastDeck.pointerInside) {
        scheduleToastDismiss(entry, entry.duration);
    }

    return toast;
}

function escapeHTML(str) {
    if (str === null || str === undefined) return '';
    const div = document.createElement('div');
    div.textContent = String(str);
    return div.innerHTML
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

initTheme();
initSidebarCollapseState();

document.addEventListener('DOMContentLoaded', () => {
    const activeTheme = document.documentElement.getAttribute('data-theme') || 'light';
    updateThemeUI(activeTheme);

    const collapsed = document.documentElement.getAttribute('data-sidebar-collapsed') === '1';
    applySidebarCollapsedDOM(collapsed);

    const collapseBtn = document.getElementById('sidebarCollapseBtn');
    if (collapseBtn) {
        collapseBtn.addEventListener('click', toggleSidebarCollapse);
    }
});

document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || document.querySelector('.modal-overlay.active')) return;
    const menu = document.querySelector('[data-header-menu][open]');
    if (menu) {
        menu.open = false;
        menu.querySelector('summary')?.focus();
    }
});
document.addEventListener('click', (event) => {
    const menu = document.querySelector('[data-header-menu][open]');
    if (menu && !menu.contains(event.target)) menu.open = false;
});
