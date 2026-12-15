import { Router } from 'express';
import { requiere } from '../auth.js';
import { enTransaccion } from '../db.js';

export const rutasSolicitudes = Router();
const personal = requiere('bibliotecario');
const solicitante = requiere('lector', 'administrador');

rutasSolicitudes.get('/mi-ficha', requiere('administrador'), async (req, res) => {
  const { rows } = await req.db.query('SELECT documento FROM lector WHERE id_usuario = $1', [req.sesion.id_usuario]);
  res.json(rows[0] ?? null);
});

rutasSolicitudes.get('/mis-solicitudes', solicitante, async (req, res) => {
  const { rows } = await req.db.query('SELECT * FROM mis_solicitudes($1)', [req.sesion.id_usuario]);
  res.json(rows);
});

rutasSolicitudes.post('/mis-solicitudes', solicitante, async (req, res) => {
  const { isbn, ficha } = req.body ?? {};
  const { id_usuario, perfil } = req.sesion;
  if (ficha && perfil !== 'administrador') {
    return res.status(403).json({ error: 'Solo el administrador puede crear su propia ficha.' });
  }
  // Si el primer pedido falla, tampoco se guarda una ficha a medias.
  await enTransaccion(req.db, async cliente => {
    if (ficha) {
      const { documento, nombres, apellidos, correo, telefono, direccion } = ficha;
      await cliente.query(
        `INSERT INTO lector (id_usuario, documento, nombres, apellidos, correo, telefono, direccion)
         VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        [id_usuario, documento, nombres, apellidos, correo, telefono || null, direccion || null]);
    }
    await cliente.query('SELECT pedir_libro($1, $2)', [id_usuario, isbn]);
  });
  res.status(201).json({ estado: 'pendiente' });
});

rutasSolicitudes.delete('/mis-solicitudes/:id', solicitante, async (req, res) => {
  const { rows } = await req.db.query('SELECT cancelar_solicitud($1, $2) AS id',
    [req.sesion.id_usuario, req.params.id]);
  if (!rows[0].id) return res.status(404).json({ error: 'Solicitud no encontrada' });
  res.sendStatus(204);
});

export const consultaSolicitudes = `
  SELECT s.id_solicitud, s.solicitada, s.isbn, b.titulo, l.documento,
         l.nombres || ' ' || l.apellidos AS lector
  FROM solicitud s JOIN lector l USING (id_usuario) JOIN libro b USING (isbn)
  WHERE s.id_usuario IS DISTINCT FROM $1::integer`;

export const excluirPropia = req => [req.sesion.perfil === 'bibliotecario' ? req.sesion.id_usuario : null];

rutasSolicitudes.get('/solicitudes', personal, async (req, res) => {
  const { rows } = await req.db.query(`${consultaSolicitudes} ORDER BY s.solicitada, s.id_solicitud`, excluirPropia(req));
  res.json(rows);
});

rutasSolicitudes.delete('/solicitudes/:id', personal, async (req, res) => {
  const { rowCount } = await req.db.query(
    'DELETE FROM solicitud WHERE id_usuario IS DISTINCT FROM $1::integer AND id_solicitud = $2',
    [...excluirPropia(req), req.params.id]);
  if (!rowCount) return res.status(404).json({ error: 'Solicitud no encontrada' });
  res.sendStatus(204);
});
