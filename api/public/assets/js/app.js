import { mostrarLibros } from '../../app/inventarios/libros.js';
import { mostrarLectores } from '../../app/general/lectores.js';
import { mostrarPrestamos } from '../../app/reportes/prestamos.js';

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

function mostrarPanel(visible) {
    acceso.hidden = visible;
    for (const id of ['navegacion', 'acciones', 'consultas', 'resumen', 'salir', 'actualizar', 'landingMenuBtn']) {
        document.getElementById(id).hidden = !visible;
    }
}

function olvidarSesion() {
    token = null;
    sessionStorage.removeItem('biblioteca.token');
    mostrarPanel(false);
    if (document.getElementById('landingMobileDrawer').classList.contains('open')) toggleLandingMenu();
    window.scrollTo(0, 0);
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

async function cargar() {
    const [libros, lectores, prestamos] = await Promise.all([
        solicitar('/libros'), solicitar('/lectores'), solicitar('/prestamos'),
    ]);
    prestamos.sort((a, b) => b.fecha_prestamo.localeCompare(a.fecha_prestamo) || b.id_prestamo - a.id_prestamo);
    mostrarLibros(conHistorial(libros, prestamos, 'isbn'));
    mostrarLectores(conHistorial(lectores, prestamos, 'documento'));
    mostrarPrestamos(prestamos);

    const disponibles = libros.reduce((total, libro) => total + libro.disponibles, 0);
    const ejemplares = libros.reduce((total, libro) => total + libro.ejemplares, 0);
    document.getElementById('titulos').textContent = libros.length;
    document.getElementById('copias').textContent = `${disponibles} de ${ejemplares}`;
    document.getElementById('abiertos').textContent = prestamos.filter(p => !p.fecha_devolucion).length;
    document.getElementById('vencidos').textContent = prestamos.filter(p => p.estado === 'vencido').length;
}

async function iniciar(credenciales) {
    errorAcceso.hidden = true;
    acceso.querySelector('button').disabled = true;
    try {
        if (credenciales) {
            const sesion = await solicitar('/login', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(credenciales),
            });
            token = sesion.token;
            if (sesion.perfil !== 'bibliotecario') {
                await solicitar('/logout', { method: 'POST' });
                throw new Error('Usa una cuenta de bibliotecario para consultar las tres secciones.');
            }
        }
        await cargar();
        sessionStorage.setItem('biblioteca.token', token);
        acceso.reset();
        mostrarPanel(true);
        const destino = document.getElementById(location.hash.slice(1));
        if (destino) destino.scrollIntoView();
        else if (credenciales) window.scrollTo(0, 0);
    } catch (error) {
        olvidarSesion();
        errorAcceso.textContent = error.message;
        errorAcceso.hidden = false;
    } finally {
        acceso.querySelector('button').disabled = false;
    }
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

if (token) iniciar();
