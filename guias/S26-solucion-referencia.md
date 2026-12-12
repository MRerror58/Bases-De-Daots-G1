# S26. Solución de referencia de la parte A (uso del profesor)

Código probado con Node.js 26, Express 5.1.0, `pg` 8.16.3 y `bcryptjs` 3.0.2 contra PostgreSQL 16, sobre la base de S24 recién cargada (`S24-biblioteca-segura.sql` y `S24-roles-biblioteca.sql`). El documento OpenAPI resultante (las rutas del ejemplo más estas) se validó con `@apidevtools/swagger-parser`. Como el laboratorio no se califica, esta solución se puede publicar en el LMS al terminar la sesión.

## Registro en `src/app.js`

```js
import { rutasLab } from './rutas/lab.js';
// ...
app.use(rutasPrestamos);
app.use(rutasLab);          // antes del 404 y de manejarError
```

Error frecuente: registrar las rutas **después** del `app.use` del 404; Express las recorre en orden y nunca llega a ellas.

## `src/rutas/lab.js` (A1 a A6)

La ruta de A6 aparece al final solo como referencia: es vulnerable a propósito y se borra al terminar el punto.

```js
// S26, parte A: rutas que completan la API de la biblioteca (solución de referencia)
import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { requiere } from '../auth.js';

export const rutasLab = Router();

// A1. Devolución: una acción sobre un préstamo existente
/**
 * @openapi
 * /prestamos/{id}/devolucion:
 *   post:
 *     tags: [Préstamos]
 *     summary: Registrar la devolución de un préstamo
 *     description: Llama al procedimiento registrar_devolucion. Solo bibliotecario.
 *     parameters:
 *       - { in: path, name: id, required: true, schema: { type: integer }, example: 7 }
 *     responses:
 *       200:
 *         description: Préstamo devuelto
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/Prestamo' }
 *       400: { $ref: '#/components/responses/Invalido' }
 *       422: { $ref: '#/components/responses/ReglaNegocio' }
 */
rutasLab.post('/prestamos/:id/devolucion', requiere('bibliotecario'), async (req, res) => {
  await req.db.query('CALL registrar_devolucion($1)', [req.params.id]);
  const { rows } = await req.db.query(
    `SELECT id, id_ejemplar, documento, fecha_prestamo, fecha_esperada, fecha_devolucion
     FROM prestamo WHERE id = $1`, [req.params.id]);
  res.json(rows[0]);
});

// A2. El historial del lector que inició sesión (el documento sale de la sesión, no de la URL)
/**
 * @openapi
 * /mis-prestamos:
 *   get:
 *     tags: [Préstamos]
 *     summary: Historial del lector que inició sesión
 *     description: Solo lector. El documento sale de la sesión.
 *     responses:
 *       200: { description: 'Préstamos del lector, del más reciente al más antiguo' }
 *       403: { $ref: '#/components/responses/Prohibido' }
 */
rutasLab.get('/mis-prestamos', requiere('lector'), async (req, res) => {
  const { rows } = await req.db.query('SELECT * FROM prestamos_de($1)', [req.sesion.documento]);
  res.json(rows);
});

// A3. Reportes del auditor: una ruta por vista
const reportes = {
  'top-libros': 'top_libros',
  'lectores-que-mas-leen': 'lectores_que_mas_leen',
  'morosos': 'morosos',
  'avisos-mora': 'avisos_mora',
};
/**
 * @openapi
 * /reportes/{nombre}:
 *   get:
 *     tags: [Reportes]
 *     summary: Consultar un reporte
 *     description: Solo auditor.
 *     parameters:
 *       - in: path
 *         name: nombre
 *         required: true
 *         schema:
 *           type: string
 *           enum: [top-libros, lectores-que-mas-leen, morosos, avisos-mora]
 *     responses:
 *       200: { description: Filas del reporte }
 *       403: { $ref: '#/components/responses/Prohibido' }
 *       404: { $ref: '#/components/responses/NoEncontrado' }
 */
rutasLab.get('/reportes/:nombre', requiere('auditor'), async (req, res) => {
  const vista = reportes[req.params.nombre];
  if (!vista) {
    return res.status(404).json({ error: `No existe el reporte ${req.params.nombre}` });
  }
  // El nombre de la vista sale de la lista blanca, nunca del cliente
  const { rows } = await req.db.query(`SELECT * FROM ${vista}`);
  res.json(rows);
});

// A4. Lectores
/**
 * @openapi
 * /lectores:
 *   get:
 *     tags: [Lectores]
 *     summary: Listar lectores, con su estado de mora
 *     responses:
 *       200: { description: Lista de lectores }
 *   post:
 *     tags: [Lectores]
 *     summary: Registrar un lector
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema: { $ref: '#/components/schemas/Lector' }
 *     responses:
 *       201: { description: Lector creado }
 *       400: { $ref: '#/components/responses/Invalido' }
 *       409: { $ref: '#/components/responses/Conflicto' }
 */
rutasLab.get('/lectores', requiere('bibliotecario'), async (req, res) => {
  const { rows } = await req.db.query(
    `SELECT documento, nombres, apellidos, correo, telefono, activo,
            en_mora(documento) AS en_mora
     FROM lector ORDER BY apellidos, nombres`);
  res.json(rows);
});

rutasLab.post('/lectores', requiere('bibliotecario'), async (req, res) => {
  const { documento, nombres, apellidos, correo, telefono } = req.body ?? {};
  const { rows } = await req.db.query(
    `INSERT INTO lector (documento, nombres, apellidos, correo, telefono)
     VALUES ($1, $2, $3, $4, $5)
     RETURNING documento, nombres, apellidos, correo, telefono, activo`,
    [documento, nombres, apellidos, correo, telefono ?? null]);
  res.status(201).location(`/lectores/${rows[0].documento}`).json(rows[0]);
});

/**
 * @openapi
 * /lectores/{documento}:
 *   put:
 *     tags: [Lectores]
 *     summary: Modificar un lector
 *     parameters:
 *       - { in: path, name: documento, required: true, schema: { type: string } }
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema: { $ref: '#/components/schemas/Lector' }
 *     responses:
 *       200: { description: Lector modificado }
 *       404: { $ref: '#/components/responses/NoEncontrado' }
 *       409: { $ref: '#/components/responses/Conflicto' }
 *   delete:
 *     tags: [Lectores]
 *     summary: Dar de baja un lector (inactivar)
 *     parameters:
 *       - { in: path, name: documento, required: true, schema: { type: string } }
 *     responses:
 *       204: { description: Lector dado de baja }
 *       404: { $ref: '#/components/responses/NoEncontrado' }
 */
rutasLab.put('/lectores/:documento', requiere('bibliotecario'), async (req, res) => {
  const { nombres, apellidos, correo, telefono } = req.body ?? {};
  const { rows } = await req.db.query(
    `UPDATE lector SET nombres = $2, apellidos = $3, correo = $4, telefono = $5
     WHERE  documento = $1
     RETURNING documento, nombres, apellidos, correo, telefono, activo`,
    [req.params.documento, nombres, apellidos, correo, telefono ?? null]);
  if (rows.length === 0) {
    return res.status(404).json({ error: 'No existe un lector con ese documento' });
  }
  res.json(rows[0]);
});

rutasLab.delete('/lectores/:documento', requiere('bibliotecario'), async (req, res) => {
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
 *     summary: Historial de préstamos de un lector (bibliotecario)
 *     parameters:
 *       - { in: path, name: documento, required: true, schema: { type: string } }
 *     responses:
 *       200: { description: Préstamos del lector }
 */
rutasLab.get('/lectores/:documento/prestamos', requiere('bibliotecario'), async (req, res) => {
  const { rows } = await req.db.query('SELECT * FROM prestamos_de($1)', [req.params.documento]);
  res.json(rows);
});

// A5. Cuentas de bibliotecario (administrador). La contraseña llega en claro
// por HTTP (en producción, sobre HTTPS), se convierte en hash aquí y solo el
// hash llega a la base.
/**
 * @openapi
 * /cuentas:
 *   get:
 *     tags: [Cuentas]
 *     summary: Listar cuentas (sin hashes)
 *     description: Solo administrador.
 *     responses:
 *       200: { description: Lista de cuentas }
 *   post:
 *     tags: [Cuentas]
 *     summary: Crear una cuenta de bibliotecario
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
 *     responses:
 *       201: { description: Cuenta creada }
 *       400: { $ref: '#/components/responses/Invalido' }
 *       409: { $ref: '#/components/responses/Conflicto' }
 */
rutasLab.get('/cuentas', requiere('administrador'), async (req, res) => {
  const { rows } = await req.db.query(
    'SELECT id, usuario, perfil, documento, activa FROM cuenta ORDER BY id');
  res.json(rows);
});

rutasLab.post('/cuentas', requiere('administrador'), async (req, res) => {
  const { usuario, contrasena } = req.body ?? {};
  if (typeof contrasena !== 'string' || contrasena.length < 8) {
    return res.status(400).json({ error: 'La contraseña debe tener al menos 8 caracteres' });
  }
  const hash = await bcrypt.hash(contrasena, 10);   // 10 = costo; el salt va dentro del hash
  const { rows } = await req.db.query(
    `INSERT INTO cuenta (usuario, hash, perfil) VALUES ($1, $2, 'bibliotecario')
     RETURNING id, usuario, perfil, activa`,
    [usuario, hash]);
  res.status(201).location(`/cuentas/${rows[0].id}`).json(rows[0]);
});

/**
 * @openapi
 * /cuentas/{id}:
 *   patch:
 *     tags: [Cuentas]
 *     summary: Activar o desactivar una cuenta de bibliotecario
 *     parameters:
 *       - { in: path, name: id, required: true, schema: { type: integer } }
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [activa]
 *             properties:
 *               activa: { type: boolean, example: false }
 *     responses:
 *       200: { description: Cuenta actualizada }
 *       400: { $ref: '#/components/responses/Invalido' }
 *       404: { $ref: '#/components/responses/NoEncontrado' }
 */
rutasLab.patch('/cuentas/:id', requiere('administrador'), async (req, res) => {
  const { activa } = req.body ?? {};
  if (typeof activa !== 'boolean') {
    return res.status(400).json({ error: 'Se espera {"activa": true|false}' });
  }
  const { rows } = await req.db.query(
    `UPDATE cuenta SET activa = $2 WHERE id = $1 AND perfil = 'bibliotecario'
     RETURNING id, usuario, perfil, activa`,
    [req.params.id, activa]);
  if (rows.length === 0) {
    return res.status(404).json({ error: 'No existe una cuenta de bibliotecario con ese id' });
  }
  res.json(rows[0]);
});

// A6. Experimento de inyección (NO dejar en el proyecto)
rutasLab.get('/inseguro/libros', requiere('lector', 'bibliotecario'), async (req, res) => {
  const q = req.query.q ?? '';
  const sql = `SELECT isbn, titulo FROM catalogo WHERE titulo ILIKE '%${q}%'`;
  console.log('SQL armado:', sql);
  const resultado = await req.db.query(sql);
  // Si el texto traía varias sentencias, pg devuelve un arreglo de resultados
  res.json(Array.isArray(resultado) ? resultado.map((r) => r.rows) : resultado.rows);
});
```

## Resultados y respuestas

**A1.** 200 (con `fecha_devolucion` de hoy), 422 (`El préstamo 7 no existe o ya fue devuelto`), 400 (`invalid input syntax for type integer: "abc"`, SQLSTATE `22P02`), 403. La devolución no reemplaza el préstamo (`PUT`) ni lo elimina (`DELETE`: el préstamo es historia, y el reporte de "lectores que más leen" cuenta los devueltos): es una **acción** con reglas, que se modela como `POST` sobre una sub-ruta del recurso. Como `POST` no es idempotente, repetirla da 422 y no "devuelve dos veces".

**A2.** `valentina`: el préstamo 7 (*Rayuela*; si ya se hizo A1, con `fecha_devolucion`). `camila`: el 6 (*El Aleph*), `en_mora: true`. Si el lector pudiera usar `GET /lectores/:documento/prestamos`, bastaría cambiar el número en la URL para ver el historial de otra persona: la base no lo impide, porque todos los lectores comparten el rol `s24_lector` (S24, sección 9). Esa ruta existe en la solución, pero solo para el bibliotecario.

**A3.** `avisos-mora`: `{"id_prestamo":6,"lector":"Camila Hernández Torres","correo":"camila.hernandez@…","telefono":"3001000005","titulo":"El Aleph","dias_mora":11}`. `lectores-que-mas-leen`: Mariana, 2. El nombre de la vista sale del objeto `reportes`; lo que manda el cliente solo sirve como llave para buscarlo. Error frecuente: `SELECT * FROM ${req.params.nombre.replace('-', '_')}`, que es una inyección (`/reportes/cuenta` intentaría leer la tabla de cuentas; el rol del auditor lo rechazaría, pero la segunda barrera no debe ser la única).

**A4.** 201, 409 (`Key (correo)=(laura.rios@…) already exists.`), 204, 422 (`El lector 1000000007 está inactivo`). `GET /lectores` necesita `EXECUTE` sobre `en_mora` para el bibliotecario: `S24-roles-biblioteca.sql` ya lo da. Si un grupo arma su propio script y lo olvida, el error es `permission denied for function en_mora` → 403.

**A5.** 400, 201, login 200, 200, login 401, 404. El hash de `pedro` empieza por `$2b$10$`: versión `2b` de bcrypt, costo 10. Otra cuenta con la misma contraseña tiene un hash distinto, porque `bcrypt.hash` genera un salt nuevo cada vez. La respuesta del `POST` no incluye el hash (el `RETURNING` no lo pide, y el rol del administrador tampoco podría leerlo).

**A6.**

- (a) Sin parámetros (`db.query(texto)` sin segundo argumento), `pg` usa el protocolo simple de PostgreSQL, que acepta **varias sentencias separadas por `;`** en un mismo texto, y devuelve un arreglo de resultados. Con parámetros usa el protocolo extendido, que acepta una sola sentencia: la inyección de una segunda sentencia ni siquiera se puede intentar.
- (b) El mínimo privilegio: el rol `s24_lector` no tiene `UPDATE` sobre `libro`, y como el protocolo simple ejecuta todo el texto en una transacción implícita, el error deshace también el `SELECT` y la respuesta es 403. No es suficiente porque la fila 2 (`' OR true --`) igual funcionó: todo lo que el rol **sí** puede leer queda expuesto. En un login armado así, la misma técnica entra sin contraseña.
- (c) Buscó títulos que contuvieran literalmente el texto `'; UPDATE libro SET titulo = 'HACKEADO' --`. No hay ninguno: cero filas.

Después de A6 hay que recargar **los dos** scripts de S24, en orden; si solo se recarga el esquema, la API arranca pero cada consulta da 403 (los permisos se fueron con el esquema).

## Parte B: qué revisar en las salas

- El log de arranque de la API muestra los cinco roles del grupo y ninguno es superusuario. Si `db.js` sigue con los `s24_*`, la API "funciona" contra la base de ejemplo, no contra la del proyecto.
- Ninguna ruta pega datos del cliente al SQL. Buscar `${` dentro de los textos de `query`: cada aparición debe ser un nombre de una lista blanca.
- Las reglas del Hito 4 no están duplicadas en JavaScript: la ruta llama el procedimiento y deja que `errores.js` traduzca.
- El historial del lector usa el documento de la sesión.
- `/docs` abre y tiene todas las rutas; `pruebas.http` (o la colección) tiene casos que fallan con 401, 403, 404, 409 y 422.
- Errores frecuentes de la primera vez: olvidar `express.json()` (el cuerpo llega `undefined`); `res.json` después de un `return res.status(...)` faltante (`Cannot set headers after they are sent`); fechas que llegan corridas un día (falta el `setTypeParser` de `db.js`); `password authentication failed` porque el script de roles no se corrió después de recargar la base.
