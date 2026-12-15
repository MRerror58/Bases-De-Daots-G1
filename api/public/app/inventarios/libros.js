import { tabla, ficha } from '../layout/tabla.js';
import { historial } from '../reportes/prestamos.js';

const libros = {
    titulo: 'Catálogo de libros',
    columnas: ['Título', 'Autores', 'Categoría', 'Año', 'Disponibles', 'Detalle'],
    buscar: 'Buscar por título, autor, categoría o ISBN',
    opciones: ['Todos los libros', 'Con ejemplares libres', 'Sin disponibilidad'],
    fila: libro => `<td><strong>${escapeHTML(libro.titulo)}</strong><small>ISBN ${escapeHTML(libro.isbn)}</small></td>
        <td>${escapeHTML(libro.autores)}</td><td>${escapeHTML(libro.categoria)}</td>
        <td>${libro.anio_publicacion ?? '—'}</td>
        <td><span class="status-pill status-${libro.activo === false ? 'danger' : libro.disponibles ? 'ok' : 'warning'}">${libro.activo === false ? 'Inactivo' : libro.disponibles + ' de ' + libro.ejemplares}</span></td>`,
    detalle: libro => ({
        nombre: libro.titulo,
        contenido: ficha({
            ISBN: libro.isbn, Autores: libro.autores, Categoría: libro.categoria,
            Editorial: libro.editorial, Publicación: libro.anio_publicacion,
            Ejemplares: libro.ejemplares, Disponibles: libro.disponibles,
            Prestados: libro.ejemplares - libro.disponibles,
            Estado: libro.activo === false ? 'Inactivo' : 'Activo',
        }),
    }),
};

export function tablaLibros(id, acciones, crear) {
    const auditor = id === 'auditoria-libros';
    const consulta = auditor || id === 'libros';
    return tabla({
        ...libros, id, acciones, crear,
        titulo: consulta ? 'Libros' : libros.titulo,
        opciones: auditor ? [...libros.opciones, 'Inactivos'] : libros.opciones,
        detalle(libro) {
            const info = libros.detalle(libro);
            if (!consulta) info.historial = historial(id === 'catalogo' ? 'propio' : 'libro', libro.isbn);
            return info;
        },
    });
}
