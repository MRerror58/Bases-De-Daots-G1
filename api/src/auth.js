// Login y control de acceso por perfil.
//
// Sesión simple (el proyecto no pide JWT): al iniciar sesión se entrega un
// token al azar que se guarda en memoria con la cuenta y su perfil. El
// cliente lo manda en cada petición: "Authorization: Bearer <token>". Si el
// servidor se reinicia, las sesiones se pierden.
import { randomUUID } from 'node:crypto';
import bcrypt from 'bcryptjs';
import { Router } from 'express';
import { pools } from './db.js';

const sesiones = new Map();   // token → { id_usuario, usuario, perfil, id_lector }

export const rutasAuth = Router();

/**
 * @openapi
 * /login:
 *   post:
 *     tags: [Sesión]
 *     summary: Iniciar sesión
 *     description: >
 *       Lee la cuenta con la función cuenta_para_login (rol g1_autenticador),
 *       compara la contraseña con el hash bcrypt y devuelve un token.
 *     security: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [usuario, contrasena]
 *             properties:
 *               usuario: { type: string, example: marta }
 *               contrasena: { type: string, example: biblioteca2026 }
 *     responses:
 *       200:
 *         description: Sesión iniciada
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 token: { type: string }
 *                 perfil: { type: string, enum: [lector, bibliotecario, administrador, auditor] }
 *                 usuario: { type: string }
 *       400: { $ref: '#/components/responses/Invalido' }
 *       401: { $ref: '#/components/responses/NoAutenticado' }
 */
rutasAuth.post('/login', async (req, res) => {
  const { usuario, contrasena } = req.body ?? {};
  if (typeof usuario !== 'string' || typeof contrasena !== 'string') {
    return res.status(400).json({ error: 'Se requieren usuario y contrasena' });
  }
  const { rows } = await pools.autenticador.query(
    'SELECT id_usuario, contrasena_hash, rol, id_lector FROM cuenta_para_login($1)', [usuario]);

  // Mismo mensaje si la cuenta no existe, está inactiva o la contraseña no
  // coincide: no se le dice a nadie qué usuarios existen.
  const cuenta = rows[0];
  if (!cuenta || !(await bcrypt.compare(contrasena, cuenta.contrasena_hash))) {
    return res.status(401).json({ error: 'Usuario o contraseña incorrectos' });
  }

  const token = randomUUID();
  sesiones.set(token, {
    id_usuario: cuenta.id_usuario,
    usuario,
    perfil: cuenta.rol,
    id_lector: cuenta.id_lector,
  });
  res.json({ token, perfil: cuenta.rol, usuario });
});

/**
 * @openapi
 * /sesion:
 *   get:
 *     tags: [Sesión]
 *     summary: Quién inició sesión
 *     description: La cuenta y el perfil del token. Sirve a la GUI para saber qué mostrar.
 *     responses:
 *       200:
 *         description: La sesión
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 usuario: { type: string }
 *                 perfil: { type: string }
 *       401: { $ref: '#/components/responses/NoAutenticado' }
 */
rutasAuth.get('/sesion', (req, res) => {
  const sesion = sesiones.get(tokenDe(req));
  if (!sesion) {
    return res.status(401).json({ error: 'Debe iniciar sesión' });
  }
  res.json({ usuario: sesion.usuario, perfil: sesion.perfil });
});

/**
 * @openapi
 * /logout:
 *   post:
 *     tags: [Sesión]
 *     summary: Cerrar sesión
 *     responses:
 *       204: { description: Sesión cerrada }
 */
rutasAuth.post('/logout', (req, res) => {
  sesiones.delete(tokenDe(req));
  res.status(204).end();
});

function tokenDe(req) {
  const [tipo, token] = (req.get('Authorization') ?? '').split(' ');
  return tipo === 'Bearer' ? token : undefined;
}

// Middleware: deja pasar solo a los perfiles indicados y deja en req.db el
// pool del rol de ese perfil. Si una ruta se programa mal, la base responde
// "permission denied" (403) en vez de obedecer.
export function requiere(...perfiles) {
  return (req, res, next) => {
    const sesion = sesiones.get(tokenDe(req));
    if (!sesion) {
      return res.status(401).json({ error: 'Debe iniciar sesión' });
    }
    const administra = sesion.perfil === 'administrador' && perfiles.includes('bibliotecario');
    if (!administra && !perfiles.includes(sesion.perfil)) {
      return res.status(403).json({ error: `El perfil ${sesion.perfil} no puede hacer esta operación` });
    }
    req.sesion = sesion;
    req.db = pools[sesion.perfil];
    next();
  };
}

export function invalidarSesiones(id) {
  for (const [token, sesion] of sesiones) {
    if (sesion.id_usuario === id) sesiones.delete(token);
  }
}
