import { tablaLibros } from '../../app/inventarios/libros.js';
import { camposLector, gestion, usuariosAuditoria } from '../../app/general/gestion.js';
import { configurarTablas } from '../../app/layout/tabla.js';
import { reportes, solicitudes, gestionarSolicitudes } from '../../app/reportes/solicitudes.js';
import { formulario } from '../../app/layout/formulario.js';

const acceso = document.getElementById('acceso');
const errorAcceso = acceso.querySelector('[role="alert"]');
const botonesAcceso = acceso.querySelectorAll('button');
const actualizar = document.getElementById('actualizar');
const salir = document.getElementById('salir');
let token = sessionStorage.getItem('biblioteca.token');

async function solicitar(ruta, opciones = {}) {
    const headers = new Headers(opciones.headers);
    if (token) headers.set('Authorization', 'Bearer ' + token);
    const respuesta = await fetch(ruta, { ...opciones, headers });
    if (respuesta.status === 204) return;
    const datos = await respuesta.json();
    if (!respuesta.ok) {
        if (respuesta.status === 401) olvidarSesion();
        throw new Error(datos.error || 'No se pudo consultar la biblioteca.');
    }
    return datos;
}

acceso.addEventListener('submit', evento => {
    evento.preventDefault();
    iniciar(Object.fromEntries(new FormData(acceso)));
});

// Cuentas de ejemplo de datos-api.sql y lectores_semilla.csv para la presentación local.
if (['localhost', '127.0.0.1', '[::1]'].includes(location.hostname)) {
    const demo = acceso.querySelector('.acceso-demo');
    demo.hidden = false;
    for (const boton of demo.querySelectorAll('[data-cuenta]')) {
        const usuario = boton.dataset.cuenta;
        const contrasena = usuario === '1000000003' ? usuario : 'biblioteca2026';
        boton.addEventListener('click', () => iniciar({ usuario, contrasena }));
    }
}

actualizar.onclick = async () => {
    actualizar.disabled = true;
    salir.disabled = true;
    try {
        await cargar();
        showToast('Datos actualizados');
    } catch (error) {
        showToast(error.message, 'error');
    } finally {
        actualizar.disabled = false;
        salir.disabled = false;
    }
};

salir.onclick = async () => {
    actualizar.disabled = true;
    salir.disabled = true;
    try {
        await solicitar('/logout', { method: 'POST' });
    } catch (error) {
        showToast(error.message, 'error');
    } finally {
        olvidarSesion();
        location.replace(location.pathname);
    }
};
const datos = {};
const elemento = id => document.getElementById(id);
configurarTablas(solicitar);
const panel = gestion(enviar, datos, solicitar);
const catalogo = tablaLibros('catalogo', libro => {
    if (libro.pendiente || libro.abierto) return [[libro.pendiente ? 'Pendiente' : 'En préstamo', verPrestamos]];
    if (!libro.disponibles) return [];
    return [['Pedir libro', () => {
        const crearFicha = datos.personal && !datos.ficha;
        const aviso = datos.personal
            ? 'Puedes aprobar tu solicitud en «Mis préstamos» cuando retires el ejemplar.'
            : 'El personal confirmará el préstamo al entregar el ejemplar.';
        const campos = crearFicha
            ? '<p class="form-full">Completa tu ficha de lector por única vez para solicitar este libro.</p>' + camposLector()
            : '';
        formulario('¿Solicitar «' + libro.titulo + '»?', campos + '<p class="form-full">' + aviso + '</p>',
            ficha => enviar('/mis-solicitudes', 'POST', { isbn: libro.isbn, ficha: crearFicha ? ficha : undefined }),
            crearFicha ? 'Crear ficha y solicitar' : 'Enviar solicitud');
    }]];
});

const secciones = {
    libros: tablaLibros('libros'),
    catalogo, mios: solicitudes(enviar, datos), inventario: panel.inventario,
    solicitudes: gestionarSolicitudes(enviar),
    lectores: panel.lectores, prestamos: panel.prestamos, cuentas: panel.cuentas,
    reportes: reportes(), 'auditoria-libros': tablaLibros('auditoria-libros'),
    'auditoria-usuarios': usuariosAuditoria(),
};
let seccionActual;

function mostrarPanel(visible) {
    acceso.hidden = visible;
    for (const id of ['sidebar', 'sidebarMenuTrigger', 'consultas', 'salir', 'actualizar']) {
        elemento(id).hidden = !visible;
    }
    elemento('inicio').hidden = false;
    elemento('resumen').hidden = !visible;
    elemento('acciones').hidden = !visible;
    elemento('reglas').hidden = visible;
    elemento('contexto').textContent = 'Biblioteca';
}

function olvidarSesion() {
    token = null;
    sessionStorage.removeItem('biblioteca.token');
    if (elemento('sidebar').classList.contains('active')) toggleSidebar();
    closeModal('detalle');
    mostrarPanel(false);
    window.scrollTo(0, 0);
}

async function navegar(id) {
    const enlaces = [...document.querySelectorAll('.nav-section-group:not([hidden]) .nav-item:not([hidden])')];
    const activo = enlaces.find(a => a.hash === '#' + id) ?? enlaces[0];
    if (!activo) return;
    for (const enlace of enlaces) enlace.classList.toggle('active', enlace === activo);
    for (const seccion of document.querySelectorAll('#consultas > section, #reglas')) {
        seccion.hidden = '#' + seccion.id !== activo.hash;
    }
    elemento('inicio').hidden = activo.hash !== '#catalogo';
    elemento('contexto').textContent = activo.title;
    if (elemento('sidebar').classList.contains('active')) toggleSidebar();
    history.replaceState(null, '', activo.hash);
    window.scrollTo(0, 0);
    seccionActual = activo.hash.slice(1);
    await secciones[seccionActual]?.();
}

elemento('sidebar').addEventListener('click', evento => {
    const enlace = evento.target.closest('a');
    if (!enlace) return;
    evento.preventDefault();
    evento.stopPropagation();
    navegar(enlace.hash.slice(1)).catch(error => showToast(error.message, 'error'));
});

async function enviar(ruta, method, cuerpo) {
    const resultado = await solicitar(ruta, {
        method, headers: { 'Content-Type': 'application/json' },
        body: cuerpo ? JSON.stringify(cuerpo) : undefined,
    });
    if (ruta.startsWith('/cuentas/') && resultado.id_usuario === datos.id) {
        olvidarSesion();
        showToast('Cuenta actualizada. Vuelve a ingresar.');
        return;
    }
    showToast(ruta === '/mis-solicitudes' ? 'Solicitud enviada' : 'Cambios guardados');
    try {
        await cargar();
    } catch (error) {
        showToast('Actualiza la vista. ' + error.message, 'error');
    }
}

function verPrestamos() {
    navegar('mios').catch(error => showToast(error.message, 'error'));
}

async function cargar() {
    await resumen();
    await secciones[seccionActual]?.();
}

async function resumen() {
    if (datos.perfil === 'auditor' || datos.perfil === 'bibliotecario') return;
    const [totales, ficha] = await Promise.all([
        solicitar('/resumen'), datos.personal ? solicitar('/mi-ficha') : null,
    ]);
    datos.id = totales.id;
    datos.ficha = ficha;
    elemento('titulos').textContent = totales.titulos;
    elemento('copias').textContent = totales.disponibles + ' de ' + totales.copias;
    elemento('abiertos').textContent = totales.abiertos;
    elemento('vencidos').textContent = totales.vencidos;
    elemento('resumen').querySelector('strong').textContent = datos.personal ? 'Estado de la biblioteca' : 'Catálogo y mis préstamos';
    elemento('acciones').innerHTML = '<button class="btn btn-primary">Mis préstamos</button>';
    elemento('acciones').firstElementChild.onclick = verPrestamos;
    if (datos.personal && !datos.ficha) {
        const boton = document.createElement('button');
        boton.className = 'btn btn-accent';
        boton.textContent = 'Crear mi ficha de lector';
        boton.onclick = () => panel.lector({}, datos.usuario);
        elemento('acciones').append(boton);
    }
}

async function iniciar(credenciales) {
    errorAcceso.hidden = true;
    for (const boton of botonesAcceso) boton.disabled = true;
    try {
        const sesion = credenciales ? await solicitar('/login', {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(credenciales),
        }) : await solicitar('/sesion');
        token = sesion.token ?? token;
        datos.perfil = sesion.perfil;
        datos.usuario = sesion.usuario;
        datos.personal = ['administrador', 'bibliotecario'].includes(datos.perfil);
        const bibliotecario = datos.perfil === 'bibliotecario';
        const menu = elemento('sidebar');
        menu.querySelector('[href="#catalogo"]').hidden = bibliotecario;
        menu.querySelector('[href="#mios"]').hidden = bibliotecario;
        menu.querySelector('[href="#libros"]').hidden = !bibliotecario;
        const inventario = menu.querySelector('[href="#inventario"]');
        inventario.title = bibliotecario ? 'Inventario' : 'Libros';
        inventario.querySelector('.nav-label').textContent = inventario.title;
        await resumen();
        sessionStorage.setItem('biblioteca.token', token);
        acceso.reset();
        const grupos = {
            personal: datos.perfil !== 'auditor', gestion: datos.personal,
            admin: datos.perfil === 'administrador', auditor: datos.perfil === 'auditor',
        };
        for (const grupo of document.querySelectorAll('[data-section-key]')) {
            grupo.hidden = !grupos[grupo.dataset.sectionKey];
        }
        document.querySelector('.user-avatar').textContent = datos.usuario[0].toUpperCase();
        document.querySelector('.user-name').textContent = datos.usuario;
        document.querySelector('.user-role').textContent = datos.perfil;
        mostrarPanel(true);
        await navegar(location.hash.slice(1));
    } catch (error) {
        olvidarSesion();
        errorAcceso.textContent = error.message;
        errorAcceso.hidden = false;
    } finally {
        for (const boton of botonesAcceso) boton.disabled = false;
    }
}

if (token) iniciar();

