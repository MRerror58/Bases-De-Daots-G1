import { tabla, ficha, fecha } from '../layout/tabla.js';
import { historial } from '../reportes/prestamos.js';

function restricciones(lector) {
    const motivos = [];
    if (!lector.activo) motivos.push('Inactivo');
    if (lector.en_mora) motivos.push('En mora');
    if (lector.prestamos_abiertos >= 3) motivos.push('Límite alcanzado');
    return motivos;
}

export const mostrarLectores = (acciones, crear) => tabla({
    acciones, crear,
    id: 'lectores',
    titulo: 'Lectores',
    columnas: ['Lector', 'Documento', 'Registro', 'Préstamos abiertos', 'Estado', 'Detalle'],
    buscar: 'Buscar por nombre o documento',
    opciones: ['Todos los lectores', 'Habilitados', 'En mora', 'Con 3 préstamos', 'Inactivos'],
    coincide(lector, indice) {
        return [true, !restricciones(lector).length, lector.en_mora,
            lector.prestamos_abiertos >= 3, !lector.activo][indice];
    },
    texto: lector => [lector.nombres, lector.apellidos, lector.documento].join(' '),
    fila(lector) {
        const motivos = restricciones(lector);
        return `<td><strong>${escapeHTML(lector.nombres)} ${escapeHTML(lector.apellidos)}</strong></td>
            <td>${escapeHTML(lector.documento)}</td><td>${fecha(lector.fecha_registro)}</td>
            <td>${lector.prestamos_abiertos} de 3</td>
            <td><span class="status-pill status-${motivos.length ? 'danger' : 'ok'}">${motivos.join(' · ') || 'Habilitado'}</span></td>`;
    },
    detalle: lector => ({
        nombre: `${lector.nombres} ${lector.apellidos}`,
        contenido: ficha({
            Documento: lector.documento, Correo: lector.correo, Teléfono: lector.telefono,
            Registro: fecha(lector.fecha_registro), 'Préstamos abiertos': lector.prestamos_abiertos,
            Restricciones: restricciones(lector).join(' · ') || 'Ninguna',
        }) + historial(lector.prestamos, false),
    }),
});
