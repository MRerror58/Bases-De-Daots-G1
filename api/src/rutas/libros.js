// Recurso /libros: catálogo (lector y bibliotecario) y gestión (bibliotecario).
//
// En el esquema normalizado un libro ocupa varias tablas (libro, libro_autor,
// categoria, autor, editorial, ejemplar). Registrarlo o modificarlo son
// varias sentencias que deben pasar todas o ninguna: van en una transacción.
// Los datos del cliente van siempre como parámetros ($1, $2, ...).
import { Router } from 'express';
import { requiere } from '../auth.js';
import { enTransaccion } from '../db.js';

export const rutasLibros = Router();

// Catálogos que se llenan solos al registrar un libro. Lista blanca: el
// nombre de la tabla nunca viene del cliente.
const catalogos = {
  categoria: 'id_categoria',
  autor: 'id_autor',
  editorial: 'id_editorial',
};

// Id del nombre en el catálogo; si no existe, lo crea. En una sola sentencia:
// la fila que inserta el CTE no la ve el SELECT de afuera, así que sale una
// sola fila en los dos casos.
async function idPorNombre(cliente, tabla, nombre) {
  const id = catalogos[tabla];
  const { rows } = await cliente.query(
    `WITH nuevo AS (
         INSERT INTO ${tabla} (nombre) VALUES (btrim($1))
         ON CONFLICT (nombre) DO NOTHING
         RETURNING ${id})
     SELECT ${id} AS id FROM nuevo
     UNION ALL
     SELECT ${id} FROM ${tabla} WHERE nombre = btrim($1)`,
    [nombre]);
  return rows[0].id;
}

function esListaDeNombres(valor) {
  return Array.isArray(valor) && valor.length > 0
    && valor.every((v) => typeof v === 'string' && v.trim() !== '');
}

// Valida lo que no puede validar la base (tipos de JSON); lo demás lo
// rechazan los CHECK y NOT NULL de la tabla y errores.js lo vuelve 400.
function validarLibro(cuerpo) {
  if (!esListaDeNombres(cuerpo.autores)) {
    return 'autores debe ser una lista con al menos un nombre';
  }
  if (typeof cuerpo.categoria !== 'string') {
    return 'categoria es obligatoria';
  }
  if (cuerpo.editorial != null && typeof cuerpo.editorial !== 'string') {
    return 'editorial debe ser un texto';
  }
  return null;
}

async function guardarAutores(cliente, isbn, autores) {
  for (const nombre of new Set(autores.map((a) => a.trim()))) {
    const idAutor = await idPorNombre(cliente, 'autor', nombre);
    await cliente.query('INSERT INTO libro_autor (isbn, id_autor) VALUES ($1, $2)', [isbn, idAutor]);
  }
}

/**
 * @openapi
 * /libros:
 *   get:
 *     tags: [Libros]
 *     summary: Consultar el catálogo
 *     description: Libros activos con autores, ejemplares y disponibles. Perfiles lector y bibliotecario.
 *     parameters:
 *       - in: query
 *         name: q
 *         schema: { type: string }
 *         description: Texto a buscar en el título, los autores o la categoría
 *         example: borges
 *     responses:
 *       200:
 *         description: Lista de libros
 *         content:
 *           application/json:
 *             schema:
 *               type: array
 *               items: { $ref: '#/components/schemas/LibroCatalogo' }
 *       401: { $ref: '#/components/responses/NoAutenticado' }
 *       403: { $ref: '#/components/responses/Prohibido' }
 */
rutasLibros.get('/libros', requiere('lector', 'bibliotecario'), async (req, res) => {
  const q = typeof req.query.q === 'string' ? req.query.q : '';
  const { rows } = await req.db.query(
    `SELECT * FROM catalogo
     WHERE  titulo ILIKE '%' || $1 || '%'
        OR  autores ILIKE '%' || $1 || '%'
        OR  categoria ILIKE '%' || $1 || '%'
     ORDER BY titulo`,
    [q]);
  res.json(rows);
});

/**
 * @openapi
 * /libros/{isbn}:
 *   get:
 *     tags: [Libros]
 *     summary: Consultar un libro del catálogo
 *     parameters:
 *       - $ref: '#/components/parameters/Isbn'
 *     responses:
 *       200:
 *         description: El libro
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/LibroCatalogo' }
 *       401: { $ref: '#/components/responses/NoAutenticado' }
 *       404: { $ref: '#/components/responses/NoEncontrado' }
 */
rutasLibros.get('/libros/:isbn', requiere('lector', 'bibliotecario'), async (req, res) => {
  const { rows } = await req.db.query('SELECT * FROM catalogo WHERE isbn = $1', [req.params.isbn]);
  if (rows.length === 0) {
    return res.status(404).json({ error: 'No existe un libro activo con ese ISBN' });
  }
  res.json(rows[0]);
});

/**
 * @openapi
 * /libros:
 *   post:
 *     tags: [Libros]
 *     summary: Registrar un libro con sus ejemplares
 *     description: >
 *       Solo bibliotecario. Crea la categoría, la editorial y los autores que no
 *       existan, el libro, sus autores y los ejemplares, en una transacción.
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema: { $ref: '#/components/schemas/LibroNuevo' }
 *     responses:
 *       201:
 *         description: Libro creado
 *         headers:
 *           Location: { schema: { type: string }, description: URL del libro creado }
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/LibroCatalogo' }
 *       400: { $ref: '#/components/responses/Invalido' }
 *       403: { $ref: '#/components/responses/Prohibido' }
 *       409: { $ref: '#/components/responses/Conflicto' }
 */
rutasLibros.post('/libros', requiere('bibliotecario'), async (req, res) => {
  const cuerpo = req.body ?? {};
  const { isbn, titulo, autores, categoria, editorial, anio_publicacion } = cuerpo;
  const ejemplares = cuerpo.ejemplares ?? 1;
  const problema = validarLibro(cuerpo)
    ?? (Number.isInteger(ejemplares) && ejemplares >= 0 && ejemplares <= 50
      ? null : 'ejemplares debe ser un entero entre 0 y 50');
  if (problema) {
    return res.status(400).json({ error: problema });
  }

  await enTransaccion(req.db, async (cliente) => {
    const idCategoria = await idPorNombre(cliente, 'categoria', categoria);
    const idEditorial = editorial ? await idPorNombre(cliente, 'editorial', editorial) : null;
    await cliente.query(
      `INSERT INTO libro (isbn, titulo, id_categoria, id_editorial, anio_publicacion)
       VALUES ($1, $2, $3, $4, $5)`,
      [isbn, titulo, idCategoria, idEditorial, anio_publicacion]);
    await guardarAutores(cliente, isbn, autores);
    await cliente.query(
      'INSERT INTO ejemplar (isbn) SELECT $1 FROM generate_series(1, $2::integer)',
      [isbn, ejemplares]);
  });

  const { rows } = await req.db.query('SELECT * FROM catalogo WHERE isbn = $1', [isbn]);
  res.status(201).location(`/libros/${isbn}`).json(rows[0]);
});

/**
 * @openapi
 * /libros/{isbn}:
 *   put:
 *     tags: [Libros]
 *     summary: Modificar un libro
 *     description: Reemplaza título, autores, categoría, editorial y año. Solo bibliotecario.
 *     parameters:
 *       - $ref: '#/components/parameters/Isbn'
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema: { $ref: '#/components/schemas/LibroCambio' }
 *     responses:
 *       200: { description: Libro modificado }
 *       400: { $ref: '#/components/responses/Invalido' }
 *       403: { $ref: '#/components/responses/Prohibido' }
 *       404: { $ref: '#/components/responses/NoEncontrado' }
 */
rutasLibros.put('/libros/:isbn', requiere('bibliotecario'), async (req, res) => {
  const cuerpo = req.body ?? {};
  const problema = validarLibro(cuerpo);
  if (problema) {
    return res.status(400).json({ error: problema });
  }
  const { titulo, autores, categoria, editorial, anio_publicacion } = cuerpo;
  const isbn = req.params.isbn;

  const existe = await enTransaccion(req.db, async (cliente) => {
    const idCategoria = await idPorNombre(cliente, 'categoria', categoria);
    const idEditorial = editorial ? await idPorNombre(cliente, 'editorial', editorial) : null;
    const { rowCount } = await cliente.query(
      `UPDATE libro SET titulo = $2, id_categoria = $3, id_editorial = $4, anio_publicacion = $5
       WHERE  isbn = $1`,
      [isbn, titulo, idCategoria, idEditorial, anio_publicacion]);
    if (rowCount === 0) {
      return false;
    }
    await cliente.query('DELETE FROM libro_autor WHERE isbn = $1', [isbn]);
    await guardarAutores(cliente, isbn, autores);
    return true;
  });
  if (!existe) {
    return res.status(404).json({ error: 'No existe un libro con ese ISBN' });
  }

  const { rows } = await req.db.query('SELECT * FROM libro_detalle WHERE isbn = $1', [isbn]);
  res.json(rows[0]);
});

/**
 * @openapi
 * /libros/{isbn}:
 *   delete:
 *     tags: [Libros]
 *     summary: Dar de baja un libro
 *     description: >
 *       No borra la fila: la marca como inactiva para conservar el historial de
 *       préstamos. El rol g1_bibliotecario no tiene DELETE sobre libro.
 *     parameters:
 *       - $ref: '#/components/parameters/Isbn'
 *     responses:
 *       204: { description: Libro dado de baja }
 *       403: { $ref: '#/components/responses/Prohibido' }
 *       404: { $ref: '#/components/responses/NoEncontrado' }
 */
rutasLibros.delete('/libros/:isbn', requiere('bibliotecario'), async (req, res) => {
  const { rowCount } = await req.db.query(
    'UPDATE libro SET activo = false WHERE isbn = $1 AND activo', [req.params.isbn]);
  if (rowCount === 0) {
    return res.status(404).json({ error: 'No existe un libro activo con ese ISBN' });
  }
  res.status(204).end();
});

/**
 * @openapi
 * /libros/{isbn}/ejemplares:
 *   post:
 *     tags: [Libros]
 *     summary: Agregar ejemplares a un libro
 *     description: Solo bibliotecario.
 *     parameters:
 *       - $ref: '#/components/parameters/Isbn'
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [cantidad]
 *             properties:
 *               cantidad: { type: integer, minimum: 1, maximum: 50, example: 2 }
 *     responses:
 *       201:
 *         description: Ids de los ejemplares creados
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 isbn: { type: string }
 *                 ejemplares: { type: array, items: { type: integer } }
 *       400: { $ref: '#/components/responses/Invalido' }
 *       404: { $ref: '#/components/responses/NoEncontrado' }
 */
rutasLibros.post('/libros/:isbn/ejemplares', requiere('bibliotecario'), async (req, res) => {
  const { cantidad } = req.body ?? {};
  if (!Number.isInteger(cantidad) || cantidad < 1 || cantidad > 50) {
    return res.status(400).json({ error: 'cantidad debe ser un entero entre 1 y 50' });
  }
  const { rows } = await req.db.query(
    `INSERT INTO ejemplar (isbn)
     SELECT l.isbn FROM libro l, generate_series(1, $2::integer)
     WHERE  l.isbn = $1 AND l.activo
     RETURNING id_ejemplar`,
    [req.params.isbn, cantidad]);
  if (rows.length === 0) {
    return res.status(404).json({ error: 'No existe un libro activo con ese ISBN' });
  }
  res.status(201).json({ isbn: req.params.isbn, ejemplares: rows.map((r) => r.id_ejemplar) });
});
