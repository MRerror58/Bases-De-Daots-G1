(function () {
    const SCROLL_KEY = 'km_sidebar_scroll_top';
    const SECTIONS_KEY = 'km_sidebar_collapsed_sections';
    const sidebarEl = document.getElementById('sidebar');
    const navEl = document.getElementById('sidebarNav');

    function readCollapsedSections() {
        try {
            const raw = localStorage.getItem(SECTIONS_KEY);
            const arr = JSON.parse(raw || '[]');
            return Array.isArray(arr) ? arr : [];
        } catch (_) {
            return [];
        }
    }

    function writeCollapsedSections(keys) {
        try {
            localStorage.setItem(SECTIONS_KEY, JSON.stringify(keys));
        } catch (_) {
            // Storage opcional
        }
    }

    function saveSidebarScroll() {
        if (!navEl) return;
        try {
            localStorage.setItem(SCROLL_KEY, String(Math.round(navEl.scrollTop)));
        } catch (_) {
            // Storage opcional
        }
    }

    function applySectionDom(group, isCollapsed) {
        group.classList.toggle('is-section-collapsed', isCollapsed);
        const btn = group.querySelector('.nav-section-toggle');
        if (btn) {
            btn.setAttribute('aria-expanded', isCollapsed ? 'false' : 'true');
        }
        group.querySelectorAll('.nav-item').forEach((link) => {
            if (isCollapsed) {
                link.setAttribute('tabindex', '-1');
            } else {
                link.removeAttribute('tabindex');
            }
        });
    }

    // Restauracion sincrona previa al primer pintado: conserva secciones plegadas y posicion exacta del scroll
    const savedCollapsed = readCollapsedSections();
    if (sidebarEl) {
        sidebarEl.querySelectorAll('.nav-section-group').forEach((group) => {
            const key = group.getAttribute('data-section-key') || '';
            applySectionDom(group, savedCollapsed.includes(key));
        });
    }

    if (navEl) {
        let initialSavedTop = 0;
        try {
            initialSavedTop = Number(localStorage.getItem(SCROLL_KEY) || 0);
            if (Number.isFinite(initialSavedTop) && initialSavedTop > 0) {
                navEl.scrollTop = initialSavedTop;
            }
        } catch (_) {
            initialSavedTop = 0;
        }
        navEl.addEventListener('scroll', saveSidebarScroll, { passive: true });
        navEl.querySelectorAll('.nav-item').forEach((link) => {
            link.addEventListener('click', saveSidebarScroll);
        });
        document.addEventListener('DOMContentLoaded', () => {
            if (Number.isFinite(initialSavedTop) && initialSavedTop > 0 && navEl.scrollTop === 0) {
                navEl.scrollTop = initialSavedTop;
            }
        });
    }

    if (sidebarEl) {
        void sidebarEl.offsetHeight;
        requestAnimationFrame(() => {
            if (navEl) {
                try {
                    const postTop = Number(localStorage.getItem(SCROLL_KEY) || 0);
                    if (Number.isFinite(postTop) && postTop > 0) {
                        navEl.scrollTop = postTop;
                    }
                } catch (_) {
                    // Ignore
                }
            }
            sidebarEl.classList.remove('sidebar-hydrating');
        });
    }

    window.toggleSidebarSection = function (sectionKey) {
        if (!sidebarEl) return;
        const group = sidebarEl.querySelector(`.nav-section-group[data-section-key="${sectionKey}"]`);
        if (!group) return;
        const nextCollapsed = !group.classList.contains('is-section-collapsed');
        applySectionDom(group, nextCollapsed);

        const nextList = [];
        sidebarEl.querySelectorAll('.nav-section-group.is-section-collapsed').forEach((el) => {
            const k = el.getAttribute('data-section-key');
            if (k) nextList.push(k);
        });
        writeCollapsedSections(nextList);
    };
})();

function toggleSidebar() {
    const sidebar = document.getElementById('sidebar');
    const overlay = document.getElementById('sidebarOverlay');
    const trigger = document.getElementById('sidebarMenuTrigger');
    if (!sidebar) return;
    const willOpen = !sidebar.classList.contains('active');
    sidebar.classList.toggle('active', willOpen);
    if (overlay) overlay.classList.toggle('active', willOpen);
    if (trigger) trigger.setAttribute('aria-expanded', willOpen ? 'true' : 'false');
}

document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape') {
        const sidebar = document.getElementById('sidebar');
        if (sidebar && sidebar.classList.contains('active')) {
            toggleSidebar();
            document.getElementById('sidebarMenuTrigger')?.focus();
        }
    }
});
