// Recurso /reportes: los cuatro reportes del Hito 2, como vistas (auditor).
//
// El nombre de una vista no se puede pasar como parámetro $1 (los parámetros
// son valores, no nombres). Se elige de una lista blanca: lo que manda el
// cliente solo sirve como llave, y nunca llega al texto del SQL.
import { Router } from 'express';
import { requiere } from '../auth.js';

export const rutasReportes = Router();

const reportes = {
  'top-libros': 'top_libros',
  'lectores-que-mas-leen': 'lectores_que_mas_leen',
  'morosos': 'morosos',
  'avisos-mora': 'avisos_mora',
};

const orden = {
  top_libros: 'prestamos DESC, titulo',
  lectores_que_mas_leen: 'apellidos, nombres',
  morosos: 'apellidos, nombres',
  avisos_mora: 'dias_mora DESC, lector',
};

/**
 * @openapi
 * /reportes:
 *   get:
 *     tags: [Reportes]
 *     summary: Listar los reportes disponibles
 *     description: Solo auditor.
 *     responses:
 *       200:
 *         description: Nombres de los reportes
 *         content:
 *           application/json:
 *             schema: { type: array, items: { type: string } }
 *       403: { $ref: '#/components/responses/Prohibido' }
 */
rutasReportes.get('/reportes', requiere('auditor'), (req, res) => {
  res.json(Object.keys(reportes));
});

/**
 * @openapi
 * /reportes/{nombre}:
 *   get:
 *     tags: [Reportes]
 *     summary: Consultar un reporte
 *     description: >
 *       Solo auditor. top-libros (los 3 más prestados, con empates),
 *       lectores-que-mas-leen (más préstamos devueltos), morosos (al menos un
 *       préstamo vencido) y avisos-mora (lista de notificación con correo,
 *       teléfono y días de mora).
 *     parameters:
 *       - in: path
 *         name: nombre
 *         required: true
 *         schema:
 *           type: string
 *           enum: [top-libros, lectores-que-mas-leen, morosos, avisos-mora]
 *     responses:
 *       200: { description: Filas del reporte }
 *       401: { $ref: '#/components/responses/NoAutenticado' }
 *       403: { $ref: '#/components/responses/Prohibido' }
 *       404: { $ref: '#/components/responses/NoEncontrado' }
 */
rutasReportes.get('/reportes/:nombre', requiere('auditor'), async (req, res) => {
  const vista = Object.hasOwn(reportes, req.params.nombre) ? reportes[req.params.nombre] : null;
  if (!vista) {
    return res.status(404).json({ error: `No existe el reporte ${req.params.nombre}` });
  }
  const { rows } = await req.db.query(`SELECT * FROM ${vista} ORDER BY ${orden[vista]}`);
  res.json(rows);
});
