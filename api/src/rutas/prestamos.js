// Recurso /prestamos: el mostrador (bibliotecario) y el historial del lector.
//
// Los préstamos NO se escriben con INSERT ni UPDATE desde aquí: el rol
// g1_bibliotecario no tiene esos permisos sobre prestamo. Se llaman los
// procedimientos del Hito 4, que validan las reglas y son la única puerta a
// la tabla. Un RAISE EXCEPTION llega como 422 con su mensaje (errores.js).
import { enTransaccion } from '../db.js';
import { Router } from 'express';
import { requiere } from '../auth.js';

export const rutasPrestamos = Router();

export const consulta = `
  SELECT p.id_prestamo, l.documento, l.nombres || ' ' || l.apellidos AS lector,
         b.isbn, b.titulo, p.id_ejemplar, p.fecha_prestamo, p.fecha_vencimiento,
         p.fecha_devolucion, p.estado
  FROM   prestamo_estado p
  JOIN   lector   l ON l.id_lector   = p.id_lector
  JOIN   ejemplar e ON e.id_ejemplar = p.id_ejemplar
  JOIN   libro    b ON b.isbn        = e.isbn`;

const estados = ['activo', 'vencido', 'devuelto'];

/**
 * @openapi
 * /prestamos:
 *   get:
 *     tags: [Préstamos]
 *     summary: Listar préstamos
 *     description: Solo bibliotecario. Filtros opcionales por estado y por lector.
 *     parameters:
 *       - in: query
 *         name: estado
 *         schema: { type: string, enum: [activo, vencido, devuelto] }
 *       - in: query
 *         name: abiertos
 *         schema: { type: boolean }
 *         description: Si es true, solo los que no se han devuelto (activos y vencidos)
 *       - in: query
 *         name: documento
 *         schema: { type: string }
 *     responses:
 *       200:
 *         description: Lista de préstamos
 *         content:
 *           application/json:
 *             schema:
 *               type: array
 *               items: { $ref: '#/components/schemas/Prestamo' }
 *       400: { $ref: '#/components/responses/Invalido' }
 *       403: { $ref: '#/components/responses/Prohibido' }
 */
rutasPrestamos.get('/prestamos', requiere('bibliotecario'), async (req, res) => {
  const estado = req.query.estado ?? null;
  if (estado !== null && !estados.includes(estado)) {
    return res.status(400).json({ error: `estado debe ser uno de: ${estados.join(', ')}` });
  }
  const { rows } = await req.db.query(
    `${consulta}
     WHERE ($1::text IS NULL OR p.estado = $1)
       AND (NOT $2 OR p.fecha_devolucion IS NULL)
       AND ($3::text IS NULL OR l.documento = $3)
     ORDER BY p.id_prestamo`,
    [estado, req.query.abiertos === 'true', req.query.documento ?? null]);
  res.json(rows);
});

/**
 * @openapi
 * /prestamos/{id}:
 *   get:
 *     tags: [Préstamos]
 *     summary: Consultar un préstamo
 *     parameters:
 *       - $ref: '#/components/parameters/Id'
 *     responses:
 *       200:
 *         description: El préstamo
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/Prestamo' }
 *       400: { $ref: '#/components/responses/Invalido' }
 *       404: { $ref: '#/components/responses/NoEncontrado' }
 */
rutasPrestamos.get('/prestamos/:id', requiere('bibliotecario'), async (req, res) => {
  const { rows } = await req.db.query(`${consulta} WHERE p.id_prestamo = $1`, [req.params.id]);
  if (rows.length === 0) {
    return res.status(404).json({ error: 'No existe un préstamo con ese id' });
  }
  res.json(rows[0]);
});

/**
 * @openapi
 * /prestamos:
 *   post:
 *     tags: [Préstamos]
 *     summary: Registrar un préstamo
 *     description: >
 *       Solo bibliotecario. Llama a registrar_prestamo(documento, isbn,
 *       bibliotecario de la sesión), que elige un ejemplar libre. Responde 422
 *       si se viola una regla: lector inexistente, inactivo o en mora, máximo
 *       de 3 préstamos, libro inactivo o sin ejemplares, o el lector ya tiene
 *       abierto ese libro (trigger prestamo_un_libro_abierto).
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [documento, isbn]
 *             properties:
 *               documento: { type: string, example: '1000000006' }
 *               isbn: { type: string, example: '9780000000007' }
 *     responses:
 *       201:
 *         description: Préstamo registrado
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/Prestamo' }
 *       400: { $ref: '#/components/responses/Invalido' }
 *       403: { $ref: '#/components/responses/Prohibido' }
 *       422: { $ref: '#/components/responses/ReglaNegocio' }
 */
rutasPrestamos.post('/prestamos', requiere('bibliotecario'), async (req, res) => {
  const { documento, isbn } = req.body ?? {};
  if (typeof documento !== 'string' || typeof isbn !== 'string') {
    return res.status(400).json({ error: 'Se requieren documento e isbn' });
  }
  const prestamo = await enTransaccion(req.db, async cliente => {
    const { rows: [lector] } = await cliente.query(
      'SELECT id_usuario FROM lector WHERE documento = $1 FOR UPDATE', [documento]);
    if (req.sesion.perfil === 'bibliotecario' && lector?.id_usuario === req.sesion.id_usuario) {
      return { propioDenegado: true };
    }
    await cliente.query('SELECT isbn FROM libro WHERE isbn = $1 FOR UPDATE', [isbn]);
    const solicitud = req.body.id_solicitud;
    const eliminadas = await cliente.query(
      `DELETE FROM solicitud WHERE id_usuario = $1 AND isbn = $2
       AND ($3::integer IS NULL OR id_solicitud = $3)`, [lector?.id_usuario, isbn, solicitud]);
    if (solicitud != null && !eliminadas.rowCount) return null;
    await cliente.query('CALL registrar_prestamo($1, $2, $3)', [documento, isbn, req.sesion.id_usuario]);
    const { rows } = await cliente.query(
      `${consulta} WHERE l.documento = $1 AND b.isbn = $2 AND p.fecha_devolucion IS NULL`,
      [documento, isbn]);
    return rows[0];
  });
  if (prestamo?.propioDenegado) return res.status(403).json({ error: 'No puedes registrar préstamos a tu nombre.' });
  if (!prestamo) return res.status(409).json({ error: 'La solicitud ya no está pendiente' });
  res.status(201).location(`/prestamos/${prestamo.id_prestamo}`).json(prestamo);
});

/**
 * @openapi
 * /prestamos/{id}/devolucion:
 *   post:
 *     tags: [Préstamos]
 *     summary: Registrar la devolución de un préstamo
 *     description: >
 *       Solo bibliotecario. Llama a registrar_devolucion(id, bibliotecario de
 *       la sesión). Es una acción sobre el préstamo, no un PUT ni un DELETE:
 *       el préstamo se conserva como historial. Repetirla da 422.
 *     parameters:
 *       - $ref: '#/components/parameters/Id'
 *     responses:
 *       200:
 *         description: Préstamo devuelto
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/Prestamo' }
 *       400: { $ref: '#/components/responses/Invalido' }
 *       403: { $ref: '#/components/responses/Prohibido' }
 *       422: { $ref: '#/components/responses/ReglaNegocio' }
 */
rutasPrestamos.post('/prestamos/:id/devolucion', requiere('bibliotecario'), async (req, res) => {
  await req.db.query('CALL registrar_devolucion($1, $2)', [req.params.id, req.sesion.id_usuario]);
  const { rows } = await req.db.query(`${consulta} WHERE p.id_prestamo = $1`, [req.params.id]);
  res.json(rows[0]);
});

/**
 * @openapi
 * /mis-prestamos:
 *   get:
 *     tags: [Préstamos]
 *     summary: Historial del lector que inició sesión
 *     description: >
 *       Solo lector. Usa la función mis_prestamos con la cuenta de la sesión,
 *       nunca con un dato de la URL: un lector no puede ver el historial de otro.
 *     responses:
 *       200:
 *         description: Préstamos del lector, del más reciente al más antiguo
 *         content:
 *           application/json:
 *             schema:
 *               type: array
 *               items: { $ref: '#/components/schemas/Prestamo' }
 *       401: { $ref: '#/components/responses/NoAutenticado' }
 *       403: { $ref: '#/components/responses/Prohibido' }
 */
rutasPrestamos.get('/mis-prestamos', requiere('lector', 'administrador'), async (req, res) => {
  const { rows } = await req.db.query('SELECT * FROM mis_prestamos($1)', [req.sesion.id_usuario]);
  res.json(rows);
});
