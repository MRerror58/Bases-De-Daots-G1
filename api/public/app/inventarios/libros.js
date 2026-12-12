import { tabla, ficha } from '../layout/tabla.js';
import { historial } from '../reportes/prestamos.js';

const libros = {
    titulo: 'Catálogo de libros',
    columnas: ['Título', 'Autores', 'Categoría', 'Año', 'Disponibles', 'Detalle'],
    buscar: 'Buscar por título, autor, categoría o ISBN',
    opciones: ['Todos los libros', 'Con ejemplares libres', 'Sin disponibilidad'],
    coincide: (libro, indice) => indice === 0 || (indice === 1 ? libro.disponibles > 0 : libro.disponibles === 0),
    texto: libro => [libro.titulo, libro.autores, libro.categoria, libro.isbn].join(' '),
    fila: libro => `<td><strong>${escapeHTML(libro.titulo)}</strong><small>ISBN ${escapeHTML(libro.isbn)}</small></td>
        <td>${escapeHTML(libro.autores)}</td><td>${escapeHTML(libro.categoria)}</td>
        <td>${libro.anio_publicacion ?? '—'}</td>
        <td><span class="status-pill status-${libro.disponibles ? 'ok' : 'warning'}">${libro.disponibles} de ${libro.ejemplares}</span></td>`,
    detalle: libro => ({
        nombre: libro.titulo,
        contenido: ficha({
            ISBN: libro.isbn, Autores: libro.autores, Categoría: libro.categoria,
            Editorial: libro.editorial, Publicación: libro.anio_publicacion,
            Ejemplares: libro.ejemplares, Disponibles: libro.disponibles,
            Prestados: libro.ejemplares - libro.disponibles,
        }) + historial(libro.prestamos, libro.prestamos[0]?.lector != null),
    }),
};

export function tablaLibros(id, acciones, crear) {
    return tabla({ ...libros, id, acciones, crear });
}
