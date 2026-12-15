// Consultas paginadas para la interfaz. Las rutas REST originales conservan su formato.
import { Router } from 'express';
import { requiere } from '../auth.js';
import { consulta as prestamos } from './prestamos.js';
import { columnas as camposLector } from './lectores.js';
import { consultaSolicitudes, excluirPropia } from './solicitudes.js';

export const rutasTablas = Router();
const personal = requiere('bibliotecario');
const lector = requiere('lector', 'administrador');
const auditor = requiere('auditor');

rutasTablas.get('/resumen', lector, async (req, res) => {
  const esLector = req.sesion.perfil === 'lector';
  const origen = esLector ? 'mis_prestamos($1)' : 'prestamo_estado';
  const { rows } = await req.db.query(`
    SELECT * FROM
      (SELECT count(*) AS titulos, coalesce(sum(disponibles),0) AS disponibles,
              coalesce(sum(ejemplares),0) AS copias FROM catalogo) libros,
      (SELECT count(*) FILTER (WHERE fecha_devolucion IS NULL) AS abiertos,
              count(*) FILTER (WHERE estado = 'vencido') AS vencidos FROM ${origen}) historial`,
    esLector ? [req.sesion.id_usuario] : []);
  res.json({ ...rows[0], id: req.sesion.id_usuario });
});

// Solo se solicitan al abrir el formulario de préstamo.
rutasTablas.get('/opciones-prestamo', personal, async (req, res) => {
  const [lectores, libros] = await Promise.all([
    req.db.query(`SELECT documento, nombres, apellidos FROM lector
                  WHERE activo AND id_usuario IS DISTINCT FROM $1::integer ORDER BY nombres, apellidos`, excluirPropia(req)),
    req.db.query('SELECT isbn, titulo FROM catalogo WHERE disponibles > 0 ORDER BY titulo'),
  ]);
  res.json({ lectores: lectores.rows, libros: libros.rows });
});

const libros = {
  orden: 'titulo, isbn', texto: 'titulo, autores, categoria, isbn',
  filtros: ['disponibles > 0', 'disponibles = 0'],
};
const cuentas = {
  orden: 'id_usuario', texto: 'nombre_usuario',
  filtros: ['lector', 'bibliotecario', 'administrador', 'auditor'].map(rol => `rol = '${rol}'`),
};
const ordenPrestamos = 'fecha_prestamo DESC, id_prestamo DESC';

// Todos los identificadores, condiciones y órdenes proceden de esta lista fija.
// Los valores del usuario y de la sesión se envían aparte como parámetros SQL.
function tabla(id, permiso, { sql, orden, texto, filtros = [], parametros = () => [] }) {
  rutasTablas.get('/tablas/' + id, permiso, async (req, res) => {
    const pagina = Number(req.query.pagina ?? 1);
    const limite = Number(req.query.limite ?? 6);
    const filtro = Number(req.query.filtro ?? 0);
    if (!Number.isInteger(pagina) || pagina < 1 || pagina > 2147483647 ||
        !Number.isInteger(limite) || limite < 6 || limite > 20 ||
        !Number.isInteger(filtro) || filtro < 0 || filtro > filtros.length) {
      return res.status(400).json({ error: 'Página, cantidad o filtro no válidos.' });
    }
    const valores = parametros(req);
    const condiciones = filtro ? [filtros[filtro - 1]] : [];
    if (texto && typeof req.query.q === 'string' && req.query.q.trim()) {
      const q = req.query.q.trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
      const n = valores.push(q);
      condiciones.push(`strpos(translate(lower(concat_ws(' ', ${texto})), 'áéíóúüñ', 'aeiouun'), $${n}) > 0`);
    }
    const porPagina = '$' + valores.push(limite) + '::int';
    const destino = '$' + valores.push(pagina) + '::int';
    // Una sola consulta para contar y devolver exclusivamente la página pedida.
    // Si se eliminó la última fila, se retrocede hasta la última página disponible.
    const { rows } = await req.db.query(`
      WITH filtrados AS (
        SELECT * FROM (${sql}) origen
        ${condiciones.length ? 'WHERE ' + condiciones.join(' AND ') : ''}
      ), totales AS (
        SELECT count(*) AS total,
               least(${destino}, greatest(1, (count(*) + ${porPagina} - 1) / ${porPagina})) AS pagina
        FROM filtrados
      )
      SELECT total, pagina, coalesce((
        SELECT json_agg(fila) FROM (
          SELECT * FROM filtrados ORDER BY ${orden}
          LIMIT ${porPagina} OFFSET (totales.pagina - 1) * ${porPagina}
        ) fila
      ), '[]'::json) AS filas FROM totales`, valores);
    res.json(rows[0]);
  });
}

const propia = req => [req.sesion.id_usuario];
tabla('catalogo', lector, {
  ...libros, parametros: propia,
  sql: `SELECT c.*, s.isbn IS NOT NULL AS pendiente, p.isbn IS NOT NULL AS abierto
        FROM catalogo c
        LEFT JOIN mis_solicitudes($1) s ON s.isbn = c.isbn
        LEFT JOIN mis_prestamos($1) p ON p.isbn = c.isbn AND p.fecha_devolucion IS NULL`,
});
tabla('libros', personal, { ...libros, sql: 'SELECT * FROM catalogo' });
tabla('inventario', personal, { ...libros, sql: 'SELECT * FROM catalogo' });
tabla('lectores', personal, {
  sql: `SELECT ${camposLector} FROM lector l`, orden: 'apellidos, nombres, documento',
  texto: 'nombres, apellidos, documento, correo',
  filtros: ['activo AND NOT en_mora AND prestamos_abiertos < 3', 'en_mora', 'prestamos_abiertos >= 3', 'NOT activo'],
});
tabla('cuentas', requiere('administrador'), {
  ...cuentas, sql: 'SELECT id_usuario, nombre_usuario, rol, activo, fecha_creacion FROM usuario',
});
tabla('prestamos', personal, {
  sql: prestamos, orden: ordenPrestamos, texto: 'titulo, isbn, lector, documento',
  filtros: ['fecha_devolucion IS NULL', "estado = 'activo'", "estado = 'vencido'", "estado = 'devuelto'"],
});
tabla('solicitudes', personal, {
  sql: consultaSolicitudes, parametros: excluirPropia, orden: 'solicitada, id_solicitud',
  texto: 'titulo, isbn, lector, documento',
});
tabla('pendientes', lector, {
  sql: 'SELECT * FROM mis_solicitudes($1)', parametros: propia, orden: 'solicitada, id_solicitud',
});
tabla('historial', lector, {
  sql: 'SELECT * FROM mis_prestamos($1)', parametros: propia, orden: ordenPrestamos,
});
tabla('historial-propio', lector, {
  sql: 'SELECT * FROM mis_prestamos($1) WHERE isbn = $2', orden: ordenPrestamos,
  parametros: req => [req.sesion.id_usuario, req.query.clave],
});
tabla('historial-libro', personal, {
  sql: prestamos + ' WHERE b.isbn = $1', orden: ordenPrestamos, parametros: req => [req.query.clave],
});
tabla('historial-lector', personal, {
  sql: prestamos + ' WHERE l.documento = $1', orden: ordenPrestamos, parametros: req => [req.query.clave],
});

tabla('auditoria-libros', auditor, {
  ...libros, sql: 'SELECT * FROM auditoria_libros',
  filtros: ['activo AND disponibles > 0', 'activo AND disponibles = 0', 'NOT activo'],
});
tabla('auditoria-usuarios', auditor, {
  ...cuentas, sql: 'SELECT * FROM auditoria_usuarios', texto: 'nombre_usuario, nombres, apellidos, documento, correo',
});
tabla('top-libros', auditor, { sql: 'SELECT * FROM top_libros', orden: 'prestamos DESC, titulo, isbn' });
tabla('lectores-que-mas-leen', auditor, { sql: 'SELECT * FROM lectores_que_mas_leen', orden: 'apellidos, nombres, documento' });
tabla('morosos', auditor, { sql: 'SELECT * FROM morosos', orden: 'apellidos, nombres, documento' });
tabla('avisos-mora', auditor, { sql: 'SELECT * FROM avisos_mora', orden: 'dias_mora DESC, lector, id_prestamo' });
