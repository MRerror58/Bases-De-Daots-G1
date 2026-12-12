import { tablaLibros } from '../../app/inventarios/libros.js';
import { gestion } from '../../app/general/gestion.js';
import { lista, solicitudes } from '../../app/reportes/solicitudes.js';
import { formulario } from '../../app/layout/formulario.js';

const acceso = document.getElementById('acceso');
const errorAcceso = acceso.querySelector('[role="alert"]');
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

function conHistorial(registros, prestamos, clave) {
    const grupos = new Map();
    for (const prestamo of prestamos) {
        const valor = prestamo[clave];
        if (!grupos.has(valor)) grupos.set(valor, []);
        grupos.get(valor).push(prestamo);
    }
    return registros.map(item => ({ ...item, prestamos: grupos.get(item[clave]) ?? [] }));
}

acceso.addEventListener('submit', evento => {
    evento.preventDefault();
    iniciar(Object.fromEntries(new FormData(acceso)));
});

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
const panel = gestion(enviar, datos);
const catalogo = tablaLibros('catalogo', libro => {
    const pendiente = datos.pendientes.some(s => s.isbn === libro.isbn);
    const abierto = datos.mios.some(p => p.isbn === libro.isbn && !p.fecha_devolucion);
    if (pendiente || abierto) return [[pendiente ? 'Pendiente' : 'En préstamo', () => navegar('mios')]];
    if (!libro.disponibles) return [];
    if (datos.personal && !datos.ficha) return [];
    return [['Pedir libro', () => formulario('¿Solicitar «' + libro.titulo + '»?',
        '<p class="form-full">El personal confirmará el préstamo al entregar el ejemplar.</p>',
        () => enviar('/mis-solicitudes', 'POST', { isbn: libro.isbn }), 'Enviar solicitud')]];
});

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

function navegar(id) {
    const enlaces = [...document.querySelectorAll('.nav-section-group:not([hidden]) .nav-item')];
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
}

elemento('sidebar').addEventListener('click', evento => {
    const enlace = evento.target.closest('a');
    if (!enlace) return;
    evento.preventDefault();
    evento.stopPropagation();
    navegar(enlace.hash.slice(1));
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

async function cargar() {
    if (datos.perfil === 'auditor') {
        const reportes = await solicitar('/reportes');
        for (const id of reportes) {
            const filas = await solicitar('/reportes/' + id);
            const columnas = Object.fromEntries(Object.keys(filas[0] ?? {}).map(k => [k, k.replaceAll('_', ' ')]));
            lista(id, id.replaceAll('-', ' '), columnas, filas);
        }
        return;
    }
    const rutas = { libros: '/libros', mios: '/mis-prestamos', pendientes: '/mis-solicitudes' };
    if (datos.personal) Object.assign(rutas, {
        lectores: '/lectores', prestamos: '/prestamos', solicitudes: '/solicitudes', ficha: '/mi-ficha',
    });
    if (datos.perfil === 'administrador') rutas.cuentas = '/cuentas';
    const respuestas = await Promise.all(Object.entries(rutas).map(async ([clave, ruta]) => [clave, await solicitar(ruta)]));
    Object.assign(datos, Object.fromEntries(respuestas));
    catalogo(datos.libros.map(l => ({ ...l, prestamos: datos.mios.filter(p => p.isbn === l.isbn) })));
    const disponibles = datos.libros.reduce((total, libro) => total + libro.disponibles, 0);
    const copias = datos.libros.reduce((total, libro) => total + libro.ejemplares, 0);
    const historial = datos.personal ? datos.prestamos : datos.mios;
    elemento('titulos').textContent = datos.libros.length;
    elemento('copias').textContent = `${disponibles} de ${copias}`;
    elemento('abiertos').textContent = historial.filter(p => !p.fecha_devolucion).length;
    elemento('vencidos').textContent = historial.filter(p => p.estado === 'vencido').length;
    elemento('resumen').querySelector('strong').textContent = datos.personal ? 'Estado de la biblioteca' : 'Catálogo y mis préstamos';
    elemento('acciones').innerHTML = '<button class="btn btn-primary">Mis préstamos</button>';
    elemento('acciones').firstElementChild.onclick = () => navegar('mios');
    if (datos.personal && !datos.ficha) {
        const boton = document.createElement('button');
        boton.className = 'btn btn-accent';
        boton.textContent = 'Crear mi ficha de lector';
        boton.onclick = () => panel.lector({}, datos.usuario);
        elemento('acciones').append(boton);
    }
    solicitudes(datos, enviar, datos.personal);
    if (datos.personal) {
        datos.prestamos.sort((a, b) => b.fecha_prestamo.localeCompare(a.fecha_prestamo) || b.id_prestamo - a.id_prestamo);
        panel.inventario(conHistorial(datos.libros, datos.prestamos, 'isbn'));
        panel.lectores(conHistorial(datos.lectores, datos.prestamos, 'documento'));
        panel.prestamos(datos.prestamos);
    }
    if (datos.perfil === 'administrador') {
        datos.id = datos.cuentas.find(c => c.nombre_usuario === datos.usuario)?.id_usuario;
        panel.cuentas(datos.cuentas);
    }
}

async function iniciar(credenciales) {
    errorAcceso.hidden = true;
    acceso.querySelector('button').disabled = true;
    try {
        const sesion = credenciales ? await solicitar('/login', {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(credenciales),
        }) : await solicitar('/sesion');
        token = sesion.token ?? token;
        datos.perfil = sesion.perfil;
        datos.usuario = sesion.usuario;
        datos.personal = ['administrador', 'bibliotecario'].includes(datos.perfil);
        await cargar();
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
        navegar(location.hash.slice(1));
    } catch (error) {
        olvidarSesion();
        errorAcceso.textContent = error.message;
        errorAcceso.hidden = false;
    } finally {
        acceso.querySelector('button').disabled = false;
    }
}

if (token) iniciar();

