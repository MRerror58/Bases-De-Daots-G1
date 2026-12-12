/**
 * KUMO - Interacciones de Portada Publica
 */

function toggleLandingMenu() {
    const drawer = document.getElementById('landingMobileDrawer');
    const btn = document.getElementById('landingMenuBtn');
    if (!drawer) return;
    const isOpen = drawer.classList.toggle('open');
    drawer.inert = !isOpen;
    if (btn) btn.setAttribute('aria-expanded', isOpen ? 'true' : 'false');
}

document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
        const drawer = document.getElementById('landingMobileDrawer');
        if (drawer && drawer.classList.contains('open')) {
            toggleLandingMenu();
            const btn = document.getElementById('landingMenuBtn');
            if (btn) {
                btn.focus();
            }
        }
    }
});

const menuMovil = document.getElementById('landingMobileDrawer');
for (const enlace of document.querySelectorAll('#navegacion a')) {
    menuMovil.append(enlace.cloneNode(true));
}
menuMovil.addEventListener('click', evento => {
    if (evento.target.closest('a')) toggleLandingMenu();
});
