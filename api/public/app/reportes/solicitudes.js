import { fecha } from '../layout/tabla.js';
import { formulario } from '../layout/formulario.js';

export function lista(id, titulo, columnas, filas, acciones = () => []) {
    const destino = document.getElementById(id);
    destino.replaceChildren();
    const encabezado = document.createElement('h2');
    encabezado.textContent = titulo;
    destino.append(encabezado);
    if (!filas.length) {
        destino.insertAdjacentHTML('beforeend', '<p class="state-box">Sin registros</p>');
        return;
    }
    const contenedor = document.createElement('div');
    contenedor.className = 'table-wrapper';
    const tabla = document.createElement('table');
    tabla.className = 'data-table';
    const cabecera = tabla.createTHead().insertRow();
    const cuerpo = tabla.createTBody();
    const etiquetas = Object.values(columnas);
    if (filas.some(item => acciones(item).length)) etiquetas.push('Acciones');
    for (const etiqueta of etiquetas) {
        const th = document.createElement('th');
        th.textContent = etiqueta;
        cabecera.append(th);
    }
    for (const item of filas) {
        const fila = cuerpo.insertRow();
        for (const clave of Object.keys(columnas)) {
            const valor = item[clave];
            fila.insertCell().textContent = clave.startsWith('fecha_') ? fecha(valor) : valor;
        }
        if (cabecera.cells.length > fila.cells.length) {
            const celda = fila.insertCell();
            for (const [texto, ejecutar] of acciones(item)) {
                const boton = document.createElement('button');
                boton.className = 'btn btn-sm btn-secondary';
                boton.textContent = texto;
                boton.onclick = ejecutar;
                celda.append(boton);
            }
        }
    }
    contenedor.append(tabla);
    destino.append(contenedor);
}

export function solicitudes(datos, enviar, personal) {
    const cancelar = s => formulario('¿Cancelar la solicitud de «' + s.titulo + '»?', '',
        () => enviar('/mis-solicitudes/' + s.id_solicitud, 'DELETE'), 'Cancelar solicitud');
    lista('pendientes', 'Mis solicitudes pendientes', { titulo: 'Libro', isbn: 'ISBN' },
        datos.pendientes, s => [['Cancelar', () => cancelar(s)]]);
    lista('historial', 'Mis préstamos', {
        titulo: 'Libro', fecha_prestamo: 'Préstamo', fecha_vencimiento: 'Vencimiento',
        fecha_devolucion: 'Devolución', estado: 'Estado',
    }, datos.mios);
    if (personal) {
        lista('solicitudes', 'Solicitudes pendientes', { lector: 'Lector', documento: 'Documento', titulo: 'Libro' },
            datos.solicitudes, s => [
                ['Aprobar', () => formulario(`¿Prestar «${s.titulo}» a ${s.lector}?`, '',
                    () => enviar('/prestamos', 'POST', s), 'Registrar préstamo')],
                ['Rechazar', () => formulario(`¿Rechazar la solicitud de ${s.lector} para «${s.titulo}»?`, '',
                    () => enviar('/solicitudes/' + s.id_solicitud, 'DELETE'), 'Rechazar')],
            ]);
    }
}
