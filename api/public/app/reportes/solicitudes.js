import { fecha, tabla } from '../layout/tabla.js';
import { formulario } from '../layout/formulario.js';

function lista(id, titulo, columnas, acciones) {
    return tabla({
        id, titulo, acciones,
        columnas: [...Object.values(columnas), ...(acciones ? ['Acciones'] : [])],
        fila: item => Object.keys(columnas).map(clave => {
            const valor = item[clave];
            return `<td>${clave.startsWith('fecha_') ? fecha(valor) : escapeHTML(valor)}</td>`;
        }).join(''),
    });
}

export function reportes() {
    const persona = { documento: 'Documento', nombres: 'Nombres', apellidos: 'Apellidos' };
    const tablas = [
        lista('top-libros', 'Libros más prestados', {
            isbn: 'ISBN', titulo: 'Título', autores: 'Autores', prestamos: 'Préstamos',
        }),
        lista('lectores-que-mas-leen', 'Lectores que más leen', { ...persona, devueltos: 'Devueltos' }),
        lista('morosos', 'Lectores en mora', persona),
        lista('avisos-mora', 'Avisos de mora', {
            id_prestamo: 'Préstamo', lector: 'Lector', correo: 'Correo', telefono: 'Teléfono',
            titulo: 'Libro', fecha_vencimiento: 'Vencimiento', dias_mora: 'Días de mora',
        }),
    ];
    return () => Promise.all(tablas.map(cargar => cargar()));
}

function aprobar(enviar, { id_solicitud, titulo, documento, isbn, lector }) {
    const pregunta = lector ? `¿Prestar «${titulo}» a ${lector}?` : `¿Registrar «${titulo}» como préstamo a tu nombre?`;
    return ['Aprobar', () => formulario(pregunta, '',
        () => enviar('/prestamos', 'POST', { id_solicitud, documento, isbn }), 'Registrar préstamo')];
}

export function gestionarSolicitudes(enviar) {
    return tabla({
        id: 'solicitudes', titulo: 'Solicitudes pendientes',
        columnas: ['Fecha', 'Libro', 'Lector', 'Acciones'],
        buscar: 'Buscar por libro, ISBN, lector o documento',
        fila: s => `<td>${fecha(s.solicitada)}</td>
            <td><strong>${escapeHTML(s.titulo)}</strong><small>ISBN ${escapeHTML(s.isbn)}</small></td>
            <td>${escapeHTML(s.lector)}<small>${escapeHTML(s.documento)}</small></td>`,
        acciones: s => [
            aprobar(enviar, s),
            ['Rechazar', () => formulario(`¿Rechazar la solicitud de ${s.lector} para «${s.titulo}»?`, '',
                () => enviar('/solicitudes/' + s.id_solicitud, 'DELETE'), 'Rechazar')],
        ],
    });
}

export function solicitudes(enviar, datos) {
    const cancelar = s => formulario('¿Cancelar la solicitud de «' + s.titulo + '»?', '',
        () => enviar('/mis-solicitudes/' + s.id_solicitud, 'DELETE'), 'Cancelar solicitud');
    const pendientes = lista('pendientes', 'Mis solicitudes pendientes', { titulo: 'Libro', isbn: 'ISBN' }, s => {
        const acciones = [['Cancelar', () => cancelar(s)]];
        if (datos.personal && datos.ficha) {
            acciones.unshift(aprobar(enviar, { ...s, documento: datos.ficha.documento }));
        }
        return acciones;
    });
    const historial = lista('historial', 'Mis préstamos', {
        titulo: 'Libro', fecha_prestamo: 'Préstamo', fecha_vencimiento: 'Vencimiento',
        fecha_devolucion: 'Devolución', estado: 'Estado',
    });
    return () => Promise.all([pendientes(), historial()]);
}
