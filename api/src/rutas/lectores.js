// Recurso /lectores: gestión de lectores (bibliotecario).
//
// Un lector tiene una cuenta (usuario) de perfil lector. La cuenta la crea el
// administrador (POST /cuentas); el bibliotecario registra los datos del
// lector y los asocia a esa cuenta por su nombre de usuario.
import { Router } from 'express';
import { requiere } from '../auth.js';

export const rutasLectores = Router();

export const columnas = `l.documento, l.nombres, l.apellidos, l.correo, l.telefono, l.direccion,
                  l.fecha_registro, l.activo,
                  en_mora(l.id_lector) AS en_mora,
                  prestamos_abiertos(l.id_lector) AS prestamos_abiertos`;

/**
 * @openapi
 * /lectores:
 *   get:
 *     tags: [Lectores]
 *     summary: Listar lectores, con mora y préstamos abiertos
 *     description: Solo bibliotecario.
 *     parameters:
 *       - in: query
 *         name: q
 *         schema: { type: string }
 *         description: Texto a buscar en el documento, los nombres, los apellidos o el correo
 *         example: gomez
 *     responses:
 *       200:
 *         description: Lista de lectores
 *         content:
 *           application/json:
 *             schema:
 *               type: array
 *               items: { $ref: '#/components/schemas/Lector' }
 *       401: { $ref: '#/components/responses/NoAutenticado' }
 *       403: { $ref: '#/components/responses/Prohibido' }
 */
rutasLectores.get('/lectores', requiere('bibliotecario'), async (req, res) => {
  const q = typeof req.query.q === 'string' ? req.query.q : '';
  const { rows } = await req.db.query(
    `SELECT ${columnas} FROM lector l
     WHERE  l.documento LIKE '%' || $1 || '%'
        OR  l.nombres   ILIKE '%' || $1 || '%'
        OR  l.apellidos ILIKE '%' || $1 || '%'
        OR  l.correo    ILIKE '%' || $1 || '%'
     ORDER BY l.apellidos, l.nombres`,
    [q]);
  res.json(rows);
});

/**
 * @openapi
 * /lectores/{documento}:
 *   get:
 *     tags: [Lectores]
 *     summary: Consultar un lector
 *     parameters:
 *       - $ref: '#/components/parameters/Documento'
 *     responses:
 *       200:
 *         description: El lector
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/Lector' }
 *       403: { $ref: '#/components/responses/Prohibido' }
 *       404: { $ref: '#/components/responses/NoEncontrado' }
 */
rutasLectores.get('/lectores/:documento', requiere('bibliotecario'), async (req, res) => {
  const { rows } = await req.db.query(
    `SELECT ${columnas} FROM lector l WHERE l.documento = $1`, [req.params.documento]);
  if (rows.length === 0) {
    return res.status(404).json({ error: 'No existe un lector con ese documento' });
  }
  res.json(rows[0]);
});

/**
 * @openapi
 * /lectores:
 *   post:
 *     tags: [Lectores]
 *     summary: Registrar un lector
 *     description: >
 *       Solo bibliotecario. La cuenta (usuario) debe existir, ser de perfil
 *       lector y no tener ya un lector asociado.
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema: { $ref: '#/components/schemas/LectorNuevo' }
 *     responses:
 *       201:
 *         description: Lector creado
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/Lector' }
 *       400: { $ref: '#/components/responses/Invalido' }
 *       409: { $ref: '#/components/responses/Conflicto' }
 *       422: { $ref: '#/components/responses/ReglaNegocio' }
 */
rutasLectores.post('/lectores', requiere('bibliotecario'), async (req, res) => {
  const { usuario, documento, nombres, apellidos, correo, telefono, direccion } = req.body ?? {};
  if (typeof usuario !== 'string') {
    return res.status(400).json({ error: 'usuario (la cuenta del lector) es obligatorio' });
  }
  const { rows: cuentas } = await req.db.query(
    "SELECT id_usuario FROM usuario WHERE nombre_usuario = $1 AND rol IN ('lector','bibliotecario','administrador')", [usuario]);
  if (cuentas.length === 0) {
    return res.status(422).json({ error: `La cuenta ${usuario} no admite una ficha de lector` });
  }
  const { rows } = await req.db.query(
    `INSERT INTO lector (id_usuario, documento, nombres, apellidos, correo, telefono, direccion)
     VALUES ($1, $2, $3, $4, $5, $6, $7)
     RETURNING documento`,
    [cuentas[0].id_usuario, documento, nombres, apellidos, correo, telefono ?? null, direccion ?? null]);
  const { rows: [lector] } = await req.db.query(
    `SELECT ${columnas} FROM lector l WHERE l.documento = $1`, [rows[0].documento]);
  res.status(201).location(`/lectores/${lector.documento}`).json(lector);
});

/**
 * @openapi
 * /lectores/{documento}:
 *   put:
 *     tags: [Lectores]
 *     summary: Modificar los datos de un lector
 *     description: El documento y la cuenta no cambian. Solo bibliotecario.
 *     parameters:
 *       - $ref: '#/components/parameters/Documento'
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema: { $ref: '#/components/schemas/LectorCambio' }
 *     responses:
 *       200: { description: Lector modificado }
 *       400: { $ref: '#/components/responses/Invalido' }
 *       404: { $ref: '#/components/responses/NoEncontrado' }
 *       409: { $ref: '#/components/responses/Conflicto' }
 */
rutasLectores.put('/lectores/:documento', requiere('bibliotecario'), async (req, res) => {
  const { nombres, apellidos, correo, telefono, direccion } = req.body ?? {};
  const { rowCount } = await req.db.query(
    `UPDATE lector SET nombres = $2, apellidos = $3, correo = $4, telefono = $5, direccion = $6, activo = coalesce($7, activo)
     WHERE  documento = $1`,
    [req.params.documento, nombres, apellidos, correo, telefono ?? null, direccion ?? null, req.body.activo]);
  if (rowCount === 0) {
    return res.status(404).json({ error: 'No existe un lector con ese documento' });
  }
  const { rows } = await req.db.query(
    `SELECT ${columnas} FROM lector l WHERE l.documento = $1`, [req.params.documento]);
  res.json(rows[0]);
});

/**
 * @openapi
 * /lectores/{documento}:
 *   delete:
 *     tags: [Lectores]
 *     summary: Dar de baja un lector (inactivar)
 *     description: >
 *       No borra la fila (el historial se conserva): el lector queda inactivo
 *       y el procedimiento registrar_prestamo ya no le presta.
 *     parameters:
 *       - $ref: '#/components/parameters/Documento'
 *     responses:
 *       204: { description: Lector dado de baja }
 *       404: { $ref: '#/components/responses/NoEncontrado' }
 */
rutasLectores.delete('/lectores/:documento', requiere('bibliotecario'), async (req, res) => {
  const { rowCount } = await req.db.query(
    'UPDATE lector SET activo = false WHERE documento = $1 AND activo', [req.params.documento]);
  if (rowCount === 0) {
    return res.status(404).json({ error: 'No existe un lector activo con ese documento' });
  }
  res.status(204).end();
});

/**
 * @openapi
 * /lectores/{documento}/prestamos:
 *   get:
 *     tags: [Lectores]
 *     summary: Historial de préstamos de un lector (para el bibliotecario)
 *     parameters:
 *       - $ref: '#/components/parameters/Documento'
 *     responses:
 *       200:
 *         description: Préstamos del lector, del más reciente al más antiguo
 *         content:
 *           application/json:
 *             schema:
 *               type: array
 *               items: { $ref: '#/components/schemas/Prestamo' }
 *       403: { $ref: '#/components/responses/Prohibido' }
 */
rutasLectores.get('/lectores/:documento/prestamos', requiere('bibliotecario'), async (req, res) => {
  const { rows } = await req.db.query(
    `SELECT p.id_prestamo, b.isbn, b.titulo, p.id_ejemplar, p.fecha_prestamo,
            p.fecha_vencimiento, p.fecha_devolucion, p.estado
     FROM   prestamo_estado p
     JOIN   lector   l ON l.id_lector   = p.id_lector
     JOIN   ejemplar e ON e.id_ejemplar = p.id_ejemplar
     JOIN   libro    b ON b.isbn        = e.isbn
     WHERE  l.documento = $1
     ORDER BY p.fecha_prestamo DESC, p.id_prestamo DESC`,
    [req.params.documento]);
  res.json(rows);
});
