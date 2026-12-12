// Recurso /cuentas: cuentas de la aplicación (administrador).
//
// La contraseña llega en claro (en producción, sobre HTTPS), se convierte en
// hash bcrypt aquí y a la base solo llega el hash. El rol g1_administrador
// puede escribir contrasena_hash pero no leerla: ninguna consulta de este
// archivo la pide.
import { Router } from 'express';
import { enTransaccion } from '../db.js';
import bcrypt from 'bcryptjs';
import { requiere, invalidarSesiones } from '../auth.js';

export const rutasCuentas = Router();

const columnas = 'id_usuario, nombre_usuario, rol, activo, fecha_creacion';
const perfiles = ['lector', 'bibliotecario', 'administrador', 'auditor'];
const MINIMO = 8;

/**
 * @openapi
 * /cuentas:
 *   get:
 *     tags: [Cuentas]
 *     summary: Listar cuentas (sin hashes)
 *     description: Solo administrador.
 *     parameters:
 *       - in: query
 *         name: rol
 *         schema: { type: string, enum: [lector, bibliotecario, administrador, auditor] }
 *     responses:
 *       200:
 *         description: Lista de cuentas
 *         content:
 *           application/json:
 *             schema:
 *               type: array
 *               items: { $ref: '#/components/schemas/Cuenta' }
 *       403: { $ref: '#/components/responses/Prohibido' }
 */
rutasCuentas.get('/cuentas', requiere('administrador'), async (req, res) => {
  const { rows } = await req.db.query(
    `SELECT ${columnas} FROM usuario
     WHERE  $1::text IS NULL OR rol = $1
     ORDER BY id_usuario`,
    [req.query.rol ?? null]);
  res.json(rows);
});

/**
 * @openapi
 * /cuentas:
 *   post:
 *     tags: [Cuentas]
 *     summary: Crear una cuenta
 *     description: >
 *       Solo administrador. Cualquier perfil; si no se indica, bibliotecario.
 *       Para un lector, después el bibliotecario registra sus datos con
 *       POST /lectores. La contraseña se guarda como hash bcrypt (costo 10).
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [usuario, contrasena]
 *             properties:
 *               usuario: { type: string, example: pedro }
 *               contrasena: { type: string, minLength: 8, example: pedro-segura-1 }
 *               rol: { type: string, enum: [lector, bibliotecario, administrador, auditor], default: bibliotecario }
 *     responses:
 *       201:
 *         description: Cuenta creada (sin el hash)
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/Cuenta' }
 *       400: { $ref: '#/components/responses/Invalido' }
 *       403: { $ref: '#/components/responses/Prohibido' }
 *       409: { $ref: '#/components/responses/Conflicto' }
 */
rutasCuentas.post('/cuentas', requiere('administrador'), async (req, res) => {
  const { usuario, contrasena, rol = 'bibliotecario' } = req.body ?? {};
  if (typeof usuario !== 'string' || usuario.trim() === '') {
    return res.status(400).json({ error: 'usuario es obligatorio' });
  }
  if (typeof contrasena !== 'string' || contrasena.length < MINIMO) {
    return res.status(400).json({ error: `La contraseña debe tener al menos ${MINIMO} caracteres` });
  }
  if (!perfiles.includes(rol)) {
    return res.status(400).json({ error: `rol debe ser uno de: ${perfiles.join(', ')}` });
  }
  const hash = await bcrypt.hash(contrasena, 10);   // el salt va dentro del hash
  const cuenta = await enTransaccion(req.db, async cliente => {
    const { rows: [nueva] } = await cliente.query(
      `INSERT INTO usuario (nombre_usuario, contrasena_hash, rol) VALUES ($1, $2, $3)
       RETURNING ${columnas}`, [usuario.trim(), hash, rol]);
    if (rol === 'lector' && req.body.lector) {
      const { documento, nombres, apellidos, correo, telefono, direccion } = req.body.lector;
      await cliente.query(
        `INSERT INTO lector (id_usuario, documento, nombres, apellidos, correo, telefono, direccion)
         VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        [nueva.id_usuario, documento, nombres, apellidos, correo, telefono || null, direccion || null]);
    }
    return nueva;
  });
  res.status(201).location(`/cuentas/${cuenta.id_usuario}`).json(cuenta);
});

/**
 * @openapi
 * /cuentas/{id}:
 *   patch:
 *     tags: [Cuentas]
 *     summary: Activar o desactivar una cuenta, o cambiar su contraseña
 *     description: >
 *       Solo administrador. El perfil de una cuenta no se puede cambiar (el
 *       rol g1_administrador no tiene UPDATE sobre esa columna).
 *     parameters:
 *       - $ref: '#/components/parameters/Id'
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               activo: { type: boolean, example: false }
 *               contrasena: { type: string, minLength: 8 }
 *     responses:
 *       200:
 *         description: Cuenta actualizada
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/Cuenta' }
 *       400: { $ref: '#/components/responses/Invalido' }
 *       403: { $ref: '#/components/responses/Prohibido' }
 *       404: { $ref: '#/components/responses/NoEncontrado' }
 */
rutasCuentas.patch('/cuentas/:id', requiere('administrador'), async (req, res) => {
  const { activo, contrasena, usuario, rol } = req.body ?? {};
  if (Number(req.params.id) === req.sesion.id_usuario && (activo === false || (rol && rol !== 'administrador'))) {
    return res.status(422).json({ error: 'Conserva tu propio acceso de administrador' });
  }
  const cambios = [];
  const valores = [req.params.id];
  if (rol !== undefined) {
    if (!perfiles.includes(rol)) return res.status(400).json({ error: 'Perfil inválido' });
    valores.push(rol);
    cambios.push(`rol = $${valores.length}`);
  }
  if (usuario !== undefined) {
    if (typeof usuario !== 'string' || !usuario.trim()) return res.status(400).json({ error: 'Indica el usuario' });
    valores.push(usuario.trim());
    cambios.push(`nombre_usuario = $${valores.length}`);
  }
  if (activo !== undefined) {
    if (typeof activo !== 'boolean') {
      return res.status(400).json({ error: 'activo debe ser true o false' });
    }
    valores.push(activo);
    cambios.push(`activo = $${valores.length}`);
  }
  if (contrasena !== undefined) {
    if (typeof contrasena !== 'string' || contrasena.length < MINIMO) {
      return res.status(400).json({ error: `La contraseña debe tener al menos ${MINIMO} caracteres` });
    }
    valores.push(await bcrypt.hash(contrasena, 10));
    cambios.push(`contrasena_hash = $${valores.length}`);
  }
  if (cambios.length === 0) {
    return res.status(400).json({ error: 'Indica un cambio de cuenta' });
  }
  // Los nombres de columna de "cambios" son fijos (de este archivo); los
  // valores van como parámetros.
  const { rows } = await req.db.query(
    `UPDATE usuario SET ${cambios.join(', ')} WHERE id_usuario = $1 RETURNING ${columnas}`,
    valores);
  if (rows.length === 0) {
    return res.status(404).json({ error: 'No existe una cuenta con ese id' });
  }
  invalidarSesiones(rows[0].id_usuario);
  res.json(rows[0]);
});
