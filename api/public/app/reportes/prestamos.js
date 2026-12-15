import { tabla, ficha, fecha } from '../layout/tabla.js';

const estados = {
    activo: ['Activo', 'ok'],
    vencido: ['Vencido', 'danger'],
    devuelto: ['Devuelto', 'warning'],
};

function estado(prestamo) {
    const [nombre, clase] = estados[prestamo.estado];
    return `<span class="status-pill status-${clase}">${nombre}</span>`;
}

export function historial(tipo, clave) {
    const propio = tipo === 'propio';
    return {
        id: 'historial-' + tipo, clave, titulo: 'Historial de préstamos',
        columnas: [tipo === 'libro' ? 'Lector' : 'Libro', propio ? 'Vencimiento' : 'Ejemplar', 'Préstamo', 'Estado'],
        fila: p => `<td>${escapeHTML(tipo === 'libro' ? p.lector : p.titulo)}</td>
            <td>${propio ? fecha(p.fecha_vencimiento) : p.id_ejemplar}</td>
            <td>${fecha(p.fecha_prestamo)}</td><td>${estado(p)}</td>`,
    };
}

export const mostrarPrestamos = (acciones, crear) => tabla({
    acciones, crear,
    id: 'prestamos',
    titulo: 'Préstamos',
    columnas: ['Libro', 'Lector', 'Ejemplar', 'Préstamo', 'Vencimiento', 'Estado', 'Detalle'],
    buscar: 'Buscar por libro, lector, documento o ISBN',
    opciones: ['Todos los estados', 'Abiertos', 'Activos', 'Vencidos', 'Devueltos'],
    fila: p => `<td><strong>${escapeHTML(p.titulo)}</strong></td>
        <td>${escapeHTML(p.lector)}</td><td>${p.id_ejemplar}</td>
        <td>${fecha(p.fecha_prestamo)}</td><td>${fecha(p.fecha_vencimiento)}</td><td>${estado(p)}</td>`,
    detalle: p => ({
        nombre: `Préstamo n.º ${p.id_prestamo}`,
        contenido: estado(p) + ficha({
            Libro: p.titulo, ISBN: p.isbn, Ejemplar: p.id_ejemplar,
            Lector: p.lector, Documento: p.documento,
            Préstamo: fecha(p.fecha_prestamo), Vencimiento: fecha(p.fecha_vencimiento),
            Devolución: fecha(p.fecha_devolucion),
        }),
    }),
});
