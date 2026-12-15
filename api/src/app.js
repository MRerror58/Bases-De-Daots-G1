// API REST del Proyecto Biblioteca (Grupo 1, Hito 5) sobre el esquema biblioteca.
//
//   GUI (navegador) ──HTTP/JSON──▶ esta API ──SQL, con el rol del perfil──▶ PostgreSQL
//
// La GUI nunca habla con la base: todo pasa por aquí. La GUI va en public/,
// en el mismo origen que la API, así que no hace falta configurar CORS.
import express from 'express';
import { apiReference } from '@scalar/express-api-reference';
import { rutasAuth } from './auth.js';
import { rutasLibros } from './rutas/libros.js';
import { rutasLectores } from './rutas/lectores.js';
import { rutasPrestamos } from './rutas/prestamos.js';
import { rutasSolicitudes } from './rutas/solicitudes.js';
import { rutasReportes } from './rutas/reportes.js';
import { rutasCuentas } from './rutas/cuentas.js';
import { rutasTablas } from './rutas/tablas.js';
import { especificacion } from './openapi.js';
import { manejarError } from './errores.js';
import { verificarConexiones } from './db.js';

const app = express();
app.use(express.json());
app.use(express.static('public'));

// Documentación: el JSON de OpenAPI y la página interactiva de Scalar
app.get('/openapi.json', (req, res) => res.json(especificacion));
app.use('/docs', apiReference({ url: '/openapi.json' }));

// Rutas de la API
app.use(rutasAuth);
app.use(rutasLibros);
app.use(rutasLectores);
app.use(rutasPrestamos);
app.use(rutasSolicitudes);
app.use(rutasReportes);
app.use(rutasCuentas);
app.use(rutasTablas);

// Cualquier otra ruta: 404 en JSON
app.use((req, res) => res.status(404).json({ error: `No existe ${req.method} ${req.path}` }));

// Express 5 trae aquí los errores de las rutas async (incluidos los de la base)
app.use(manejarError);

const puerto = Number(process.env.PORT ?? 3000);

console.log('Verificando las conexiones a PostgreSQL...');
await verificarConexiones();
app.listen(puerto, () => {
  console.log(`API en http://localhost:${puerto}  ·  documentación en http://localhost:${puerto}/docs`);
});
