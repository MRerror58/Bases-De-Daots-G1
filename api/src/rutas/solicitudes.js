import { Router } from 'express';
import { requiere } from '../auth.js';

export const rutasSolicitudes = Router();
const personal = requiere('bibliotecario');
const solicitante = requiere('lector', 'bibliotecario');

rutasSolicitudes.get('/mi-ficha', personal, async (req, res) => {
  const { rows } = await req.db.query('SELECT documento FROM lector WHERE id_usuario = $1', [req.sesion.id_usuario]);
  res.json(rows[0] ?? null);
});

rutasSolicitudes.get('/mis-solicitudes', solicitante, async (req, res) => {
  const { rows } = await req.db.query('SELECT * FROM mis_solicitudes($1)', [req.sesion.id_usuario]);
  res.json(rows);
});

rutasSolicitudes.post('/mis-solicitudes', solicitante, async (req, res) => {
  await req.db.query('SELECT pedir_libro($1, $2)', [req.sesion.id_usuario, req.body?.isbn]);
  res.status(201).json({ estado: 'pendiente' });
});

rutasSolicitudes.delete('/mis-solicitudes/:id', solicitante, async (req, res) => {
  const { rows } = await req.db.query('SELECT cancelar_solicitud($1, $2) AS id',
    [req.sesion.id_usuario, req.params.id]);
  if (!rows[0].id) return res.status(404).json({ error: 'Solicitud no encontrada' });
  res.sendStatus(204);
});

rutasSolicitudes.get('/solicitudes', personal, async (req, res) => {
  const { rows } = await req.db.query(
    `SELECT s.id_solicitud, s.solicitada, s.isbn, b.titulo, l.documento,
            l.nombres || ' ' || l.apellidos AS lector
     FROM solicitud s JOIN lector l USING (id_usuario) JOIN libro b USING (isbn)
     ORDER BY s.solicitada`);
  res.json(rows);
});

rutasSolicitudes.delete('/solicitudes/:id', personal, async (req, res) => {
  const { rowCount } = await req.db.query('DELETE FROM solicitud WHERE id_solicitud = $1', [req.params.id]);
  if (!rowCount) return res.status(404).json({ error: 'Solicitud no encontrada' });
  res.sendStatus(204);
});
