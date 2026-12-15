import { campo, formulario, selector } from '../layout/formulario.js';
import { tabla, ficha, fecha } from '../layout/tabla.js';
import { tablaLibros } from '../inventarios/libros.js';
import { mostrarLectores } from './lectores.js';
import { mostrarPrestamos } from '../reportes/prestamos.js';

const roles = ['lector', 'bibliotecario', 'administrador', 'auditor'];
const cantidad = 'required min="1" max="50"';
const documento = 'required pattern="[0-9]{6,15}" title="De 6 a 15 dígitos"';

export function camposLector(lector = {}) {
    return campo('documento', 'Documento', lector.documento, lector.documento ? 'readonly' : documento)
        + campo('nombres', 'Nombres', lector.nombres)
        + campo('apellidos', 'Apellidos', lector.apellidos)
        + campo('correo', 'Correo', lector.correo, 'required', 'email')
        + campo('telefono', 'Teléfono', lector.telefono, 'pattern="[0-9]{7,15}"')
        + campo('direccion', 'Dirección', lector.direccion, '');
}

export function usuariosAuditoria() {
    return tabla({
        id: 'auditoria-usuarios', titulo: 'Usuarios',
        columnas: ['Usuario', 'Nombre completo', 'Perfil', 'Estado', 'Detalle'],
        buscar: 'Buscar usuario, nombre, documento o correo', opciones: ['Todos los perfiles', ...roles],
        fila: c => `<td><strong>${escapeHTML(c.nombre_usuario)}</strong></td>
            <td>${c.id_lector ? escapeHTML(c.nombres + ' ' + c.apellidos) : 'Sin ficha de lector'}</td>
            <td>${escapeHTML(c.rol)}</td><td>${c.activo ? 'Activo' : 'Inactivo'}</td>`,
        detalle: c => ({
            nombre: c.nombre_usuario,
            contenido: ficha({
                'ID de cuenta': c.id_usuario, Usuario: c.nombre_usuario, Perfil: c.rol,
                Cuenta: c.activo ? 'Activa' : 'Inactiva', Creación: c.fecha_creacion.replace('T', ' ').slice(0, 19),
            }) + (c.id_lector ? '<h4>Ficha de lector</h4>' + ficha({
                'ID de lector': c.id_lector, Documento: c.documento, Nombres: c.nombres,
                Apellidos: c.apellidos, Correo: c.correo, Teléfono: c.telefono,
                Dirección: c.direccion, Registro: fecha(c.fecha_registro),
                Ficha: c.lector_activo ? 'Activa' : 'Inactiva',
            }) : '<p>Esta cuenta no tiene ficha de lector.</p>'),
        }),
    });
}

export function gestion(enviar, datos, solicitar) {
    function confirmar(titulo, ruta, metodo, cuerpo, accion) {
        formulario(titulo, '', () => enviar(ruta, metodo, cuerpo), accion);
    }

    function libro(actual = {}) {
        const editar = Boolean(actual.isbn);
        const campos = campo('isbn', 'ISBN', actual.isbn, editar ? 'readonly' : 'required pattern="[0-9]{13}" title="13 dígitos"')
            + campo('titulo', 'Título', actual.titulo)
            + campo('autores', 'Autores separados por punto y coma', actual.autores)
            + campo('categoria', 'Categoría', actual.categoria)
            + campo('editorial', 'Editorial', actual.editorial, '')
            + campo('anio_publicacion', 'Año', actual.anio_publicacion, 'required min="1450" max="2100"', 'number')
            + (editar ? '' : campo('ejemplares', 'Ejemplares', 1, cantidad, 'number'));
        formulario(editar ? 'Editar libro' : 'Nuevo libro', campos, valores => {
            valores.autores = valores.autores.split(';').map(nombre => nombre.trim());
            valores.anio_publicacion = valores.anio_publicacion || null;
            if (!editar) valores.ejemplares = Number(valores.ejemplares);
            return enviar(editar ? '/libros/' + actual.isbn : '/libros', editar ? 'PUT' : 'POST', valores);
        });
    }

    function lector(actual = {}, usuario = '') {
        const editar = Boolean(actual.documento);
        const cuenta = editar ? '' : campo('usuario', 'Usuario de la cuenta', usuario, usuario ? 'readonly' : 'required');
        formulario(editar ? 'Editar lector' : 'Crear ficha de lector', cuenta + camposLector(actual), valores => {
            valores.telefono ||= null;
            return enviar(editar ? '/lectores/' + actual.documento : '/lectores', editar ? 'PUT' : 'POST', valores);
        });
    }

    function cuenta(actual = {}) {
        const editar = Boolean(actual.id_usuario);
        const campos = campo('usuario', 'Usuario', actual.nombre_usuario)
            + selector('rol', 'Perfil', roles.map(rol => [rol, rol]), actual.rol)
            + campo('contrasena', editar ? 'Nueva contraseña (opcional)' : 'Contraseña', '',
                `minlength="8" autocomplete="new-password" ${editar ? '' : 'required'}`, 'password')
            + (editar ? '' : `<fieldset class="form-grid form-full"><legend>Ficha de lector</legend>${camposLector()}</fieldset>`);
        formulario(editar ? 'Editar usuario' : 'Crear usuario', campos, valores => {
            const { usuario, rol, contrasena, ...ficha } = valores;
            const cambios = { usuario, rol };
            if (contrasena) cambios.contrasena = contrasena;
            if (!editar && rol === 'lector') cambios.lector = ficha;
            return enviar(editar ? '/cuentas/' + actual.id_usuario : '/cuentas', editar ? 'PATCH' : 'POST', cambios);
        });
        if (!editar) {
            const perfil = document.getElementById('opcion-rol');
            const ficha = perfil.form.querySelector('fieldset');
            perfil.onchange = () => {
                ficha.hidden = perfil.value !== 'lector';
                ficha.disabled = ficha.hidden;
            };
        }
    }

    async function prestar() {
        let opciones;
        try {
            opciones = await solicitar('/opciones-prestamo');
        } catch (error) {
            return showToast(error.message, 'error');
        }
        const lectores = opciones.lectores.map(l => [l.documento, `${l.nombres} ${l.apellidos} · ${l.documento}`]);
        const libros = opciones.libros.map(l => [l.isbn, `${l.titulo} · ${l.isbn}`]);
        formulario('Registrar préstamo', selector('documento', 'Lector', [['', 'Elige un lector'], ...lectores])
            + selector('isbn', 'Libro', [['', 'Elige un libro'], ...libros]),
            valores => enviar('/prestamos', 'POST', valores), 'Prestar');
    }

    const inventario = tablaLibros('inventario', l => [
        ['Editar', () => libro(l)],
        ['Añadir copias', () => formulario(l.titulo, campo('cantidad', 'Copias nuevas', 1, cantidad, 'number'),
            v => enviar(`/libros/${l.isbn}/ejemplares`, 'POST', { cantidad: Number(v.cantidad) }))],
        ['Eliminar', () => confirmar('¿Dar de baja «' + l.titulo + '»?', '/libros/' + l.isbn, 'DELETE', null, 'Eliminar')],
    ], ['Nuevo libro', () => libro()]);

    const lectores = mostrarLectores(l => [
        ['Editar', () => lector(l)],
        l.activo
            ? ['Eliminar', () => confirmar('¿Dar de baja a ' + l.nombres + '?', '/lectores/' + l.documento, 'DELETE', null, 'Eliminar')]
            : ['Reactivar', () => confirmar('¿Reactivar a ' + l.nombres + '?', '/lectores/' + l.documento, 'PUT', { ...l, activo: true }, 'Reactivar')],
    ], ['Nuevo lector', () => lector()]);

    const prestamos = mostrarPrestamos(p => p.fecha_devolucion ? [] : [
        ['Devolver', () => confirmar(`¿Recibir «${p.titulo}» de ${p.lector}?`,
            `/prestamos/${p.id_prestamo}/devolucion`, 'POST', null, 'Confirmar devolución')],
    ], ['Nuevo préstamo', prestar]);

    const cuentas = tabla({
        id: 'cuentas', titulo: 'Usuarios', columnas: ['Usuario', 'Perfil', 'Estado', 'Acciones'],
        buscar: 'Buscar usuario', opciones: ['Todos los perfiles', ...roles],
        fila: c => `<td>${escapeHTML(c.nombre_usuario)}</td><td>${c.rol}</td><td>${c.activo ? 'Activo' : 'Inactivo'}</td>`,
        crear: ['Crear usuario', () => cuenta()],
        acciones: c => {
            const botones = [['Editar', () => cuenta(c)]];
            if (c.nombre_usuario !== datos.usuario) {
                const accion = c.activo ? 'Eliminar' : 'Reactivar';
                botones.push([accion, () => confirmar(`¿${accion} el acceso de ${c.nombre_usuario}?`,
                    '/cuentas/' + c.id_usuario, 'PATCH', { activo: !c.activo }, accion)]);
            }
            return botones;
        },
    });
    return { inventario, lectores, prestamos, cuentas, lector };
}
