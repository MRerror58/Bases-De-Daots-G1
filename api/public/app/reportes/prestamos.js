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

export function historial(prestamos, porLibro) {
    if (!prestamos.length) return '<p>Sin préstamos registrados.</p>';
    return `<h4>Historial de préstamos</h4>
        <div class="table-wrapper">
            <table class="data-table">
                <thead><tr><th>${porLibro ? 'Lector' : 'Libro'}</th><th>Ejemplar</th><th>Préstamo</th><th>Estado</th></tr></thead>
                <tbody>${prestamos.map(p => `<tr>
                    <td>${escapeHTML(porLibro ? p.lector : p.titulo)}</td>
                    <td>${p.id_ejemplar}</td><td>${fecha(p.fecha_prestamo)}</td><td>${estado(p)}</td>
                </tr>`).join('')}</tbody>
            </table>
        </div>`;
}

export const mostrarPrestamos = (acciones, crear) => tabla({
    acciones, crear,
    id: 'prestamos',
    titulo: 'Préstamos',
    columnas: ['Libro', 'Lector', 'Ejemplar', 'Préstamo', 'Vencimiento', 'Estado', 'Detalle'],
    buscar: 'Buscar por libro, lector, documento o ISBN',
    opciones: ['Todos los estados', 'Abiertos', 'Activos', 'Vencidos', 'Devueltos'],
    coincide(p, indice) {
        if (indice === 0) return true;
        if (indice === 1) return !p.fecha_devolucion;
        return p.estado === ['activo', 'vencido', 'devuelto'][indice - 2];
    },
    texto: p => [p.titulo, p.isbn, p.lector, p.documento].join(' '),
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
