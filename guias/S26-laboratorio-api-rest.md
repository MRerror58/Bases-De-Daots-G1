# S26. Laboratorio: API REST con Node.js y documentación OpenAPI (Hito 5)

**Módulo 7, semana 13, sesión 26 · Laboratorio sincrónico (videollamada, salas por grupo de proyecto) · actividad formativa, no calificable · entrega del Hito 5**

> **El laboratorio no tiene nota.** Lo que se califica hoy es el **Hito 5** del proyecto (roles + API REST, 10 puntos, rúbrica en la sección 9 del documento del proyecto), que se entrega al final de la semana. La parte A es práctica guiada sobre una API que ya funciona; la parte B es el Hito 5.

En S24 se vio cómo se diseña una API REST sobre una base y cómo se protege. Hoy se trabaja sobre una API **que ya funciona**: la de ejemplo, en [`S26-api-biblioteca/`](S26-api-biblioteca/), que expone el catálogo, la gestión de libros y el registro de préstamos de la biblioteca de S24. En la **parte A**, en parejas, se le agregan las rutas que faltan (devoluciones, historial del lector, reportes, lectores, cuentas) y se reproduce una inyección SQL. En la **parte B**, el grupo construye la API de su proyecto con la misma estructura.

## Objetivos de la sesión

Al terminar, cada estudiante debe poder:

- Leer una API en Express: cómo se arma la aplicación, cómo se declara una ruta, cómo llega un parámetro de la URL, de la *query string* o del cuerpo.
- Agregar endpoints REST que consulten PostgreSQL con consultas parametrizadas o llamen a un procedimiento, con el verbo y el código de respuesta adecuados.
- Restringir cada ruta a los perfiles que pueden usarla, con el rol de PostgreSQL de cada perfil detrás.
- Guardar contraseñas nuevas con bcrypt y verificar el login contra el hash.
- Documentar las rutas con comentarios OpenAPI y probarlas desde Scalar o una colección de peticiones.
- Reproducir una inyección SQL, explicar por qué funciona y por qué no funciona contra una consulta parametrizada.

## Guía corta de pre-lectura (antes de la sesión)

### 1. Lo que hay que tener a mano

- La guía de S24, secciones 5 a 10 (la 5.5 es el punto de partida: una API de una ruta).
- El [`README.md`](S26-api-biblioteca/README.md) de la API de ejemplo: cómo se levanta, cómo se prueba y por qué está hecha así.
- Para la parte B: los roles del proyecto de S25 (`roles.sql`), funcionando, y los procedimientos del Hito 4.

### 2. Pre-trabajo (20 min, antes de la sesión)

1. Cargar la base de S24, con los roles (desde `entorno-docker/`, con los dos archivos en `postgres/scripts/`):

   ```bash
   docker compose exec postgres psql -U curso -d curso -f /scripts/S24-biblioteca-segura.sql
   docker compose exec postgres psql -U curso -d curso -f /scripts/S24-roles-biblioteca.sql
   ```

2. Copiar el **contenido** de `S26-api-biblioteca/` en `entorno-docker/node/proyecto/` (el `package.json` debe quedar en `node/proyecto/package.json`) y levantar el contenedor:

   ```bash
   docker compose up -d node
   docker compose restart node
   docker compose logs -f node        # Ctrl+C para salir de los logs
   ```

   Debe terminar en `API en http://localhost:3000 · documentación en http://localhost:3000/docs`.

3. Abrir `http://localhost:3000/docs`, hacer `POST /login` con `marta` / `biblioteca2026`, copiar el token, ponerlo como *Bearer* y probar `GET /libros`. Si se usa VS Code, instalar la extensión **REST Client** y abrir `pruebas.http`.

4. Leer `src/rutas/libros.js` completo: cada ruta de la parte A se escribe igual.

### 3. Anatomía de una ruta

```js
rutasLibros.put('/libros/:isbn', requiere('bibliotecario'), async (req, res) => {
  const { titulo, autor, categoria } = req.body ?? {};          // cuerpo JSON
  const { rows } = await req.db.query(                          // pool del perfil
    `UPDATE libro SET titulo = $2, autor = $3, categoria = $4
     WHERE  isbn = $1
     RETURNING isbn, titulo, autor, categoria, activo`,
    [req.params.isbn, titulo, autor, categoria]);                // :isbn de la URL
  if (rows.length === 0) {
    return res.status(404).json({ error: 'No existe un libro con ese ISBN' });
  }
  res.json(rows[0]);                                              // 200 por defecto
});
```

- `requiere('bibliotecario')` responde 401 sin sesión y 403 con otro perfil, y deja en `req.db` el pool del rol `s24_bibliotecario` y en `req.sesion` el usuario, el perfil y (si es lector) el documento.
- Los errores de la base no se atrapan en la ruta: Express 5 los pasa a `src/errores.js`, que los traduce (S24, sección 8.4). Un `RAISE EXCEPTION` de un procedimiento llega como 422 con su mensaje.
- `RETURNING` devuelve la fila tal como quedó, sin otra consulta.

Las rutas nuevas van en un archivo nuevo, `src/rutas/lab.js`, que exporta un `Router`, y se registran en `src/app.js` al lado de las otras (`import` arriba, `app.use(...)` abajo). Con `npm run dev`, el servidor se reinicia solo al guardar; **las sesiones se pierden** con cada reinicio, así que hay que volver a hacer login.

## Mecánica (2 horas)

1. **(10 min) Encuadre.** El profesor recorre la estructura del proyecto de ejemplo y el camino de una petición: `app.js` → `requiere` → ruta → `req.db.query` → `errores.js`.
2. **(60 min) Parte A: completar la API de la biblioteca.** En parejas, en orden.
3. **(45 min) Parte B: la API del proyecto (Hito 5).** Todo el grupo.
4. **(5 min) Cierre.** Cada grupo revisa la lista del Hito 5. El profesor recuerda que S27 es la única asesoría antes de las sustentaciones, y que la GUI se integra desde ya (sección "Después del Hito 5").

### Parte A: completar la API de la biblioteca

Cada punto trae su prueba. Las respuestas esperadas suponen la base recién cargada; si algo se dañó, se corren otra vez los dos scripts de S24 (**en ese orden**: al recrear el esquema se pierden los permisos).

**A1. Devolución (10 min).** `POST /prestamos/:id/devolucion`, solo bibliotecario. Llama al procedimiento `registrar_devolucion` (ojo: recibe solo el id) y responde 200 con el préstamo actualizado. Agregar el comentario `@openapi` (copiar el de `POST /prestamos` y ajustarlo) y comprobar que aparece en `/docs`.

| Petición | Esperado |
|---|---|
| `POST /prestamos/7/devolucion` como `marta` | 200, con `fecha_devolucion` de hoy |
| La misma, otra vez | 422: `El préstamo 7 no existe o ya fue devuelto` |
| `POST /prestamos/abc/devolucion` como `marta` | 400 |
| `POST /prestamos/3/devolucion` como `valentina` | 403 |

¿Por qué es `POST` sobre una sub-ruta y no `PUT /prestamos/7` ni `DELETE /prestamos/7` (S24, sección 7.2)?

**A2. El historial del lector (5 min).** `GET /mis-prestamos`, solo lector. Usa la función `prestamos_de` con el documento **de la sesión** (`req.sesion.documento`). Como `valentina`: 200, con el préstamo de *Rayuela*. Como `camila`: 200, con *El Aleph* y `en_mora: true`. ¿Qué problema tendría `GET /lectores/:documento/prestamos` abierto al perfil lector?

**A3. Reportes (10 min).** `GET /reportes/:nombre`, solo auditor, para los cuatro reportes: `top-libros`, `lectores-que-mas-leen`, `morosos`, `avisos-mora` (vistas `top_libros`, `lectores_que_mas_leen`, `morosos`, `avisos_mora`). El nombre de la vista **no se puede pasar como parámetro `$1`** (S24, sección 5.4): usar una lista blanca en un objeto y responder 404 si el nombre no está.

| Petición | Esperado |
|---|---|
| `GET /reportes/avisos-mora` como `lucia` | 200: Camila, *El Aleph*, 11 días, con correo y teléfono |
| `GET /reportes/lectores-que-mas-leen` como `lucia` | 200: Mariana, 2 |
| `GET /reportes/libros` como `lucia` | 404 |
| `GET /reportes/morosos` como `marta` | 403 |

**A4. Lectores (15 min).** CRUD de `/lectores` para el bibliotecario, igual que `/libros`: `GET /lectores` (con una columna `en_mora`, usando la función `en_mora`), `POST /lectores`, `PUT /lectores/:documento`, `DELETE /lectores/:documento` (inactivar). Probar: crear a Laura (`1000000007`, `laura.rios@correo-ejemplo.edu.co`) → 201; crear otro lector con el mismo correo → 409; darla de baja → 204; prestarle un libro (`POST /prestamos`) → 422: `El lector 1000000007 está inactivo`.

**A5. Cuentas (10 min).** Para el administrador: `GET /cuentas`, `POST /cuentas` (crea una cuenta de **bibliotecario** a partir de `usuario` y `contrasena`) y `PATCH /cuentas/:id` (cuerpo `{"activa": false}`). La contraseña se convierte en hash en la API, con `await bcrypt.hash(contrasena, 10)` (`import bcrypt from 'bcryptjs'`), y a la base solo llega el hash. Rechazar con 400 una contraseña de menos de 8 caracteres.

| Petición | Esperado |
|---|---|
| `POST /cuentas` como `jorge`, `{"usuario":"pedro","contrasena":"corta"}` | 400 |
| `POST /cuentas` como `jorge`, `{"usuario":"pedro","contrasena":"pedro-segura-1"}` | 201, sin el hash en la respuesta |
| `POST /login` como `pedro` | 200, perfil bibliotecario |
| `PATCH /cuentas/6` como `jorge`, `{"activa": false}` | 200 |
| `POST /login` como `pedro` | 401 |
| `PATCH /cuentas/1` como `jorge` (es una lectora) | 404 |

Mirar en `psql` el hash de `pedro`: ¿qué dicen sus primeros caracteres (S24, sección 4.1)? Crear otra cuenta con la misma contraseña: ¿el hash es igual?

**A6. Inyección SQL, ahora por HTTP (10 min).** En S24 (sección 5.3) la inyección se hizo con un programa de consola, escribiendo el ISBN en la línea de comandos. En una API el texto malicioso llega desde cualquier navegador, en la URL. Agregar **temporalmente** esta ruta a `lab.js`:

```js
// ¡VULNERABLE A PROPÓSITO! Borrarla al terminar el punto.
rutasLab.get('/inseguro/libros', requiere('lector', 'bibliotecario'), async (req, res) => {
  const q = req.query.q ?? '';
  const sql = `SELECT isbn, titulo FROM catalogo WHERE titulo ILIKE '%${q}%'`;
  console.log('SQL armado:', sql);
  const resultado = await req.db.query(sql);
  res.json(Array.isArray(resultado) ? resultado.map((r) => r.rows) : resultado.rows);
});
```

Probar, mirando el log (`docker compose logs -f node`) para ver el SQL que se armó. En `/docs` el valor de `q` se escribe tal cual; con curl hay que codificarlo (`curl -G … --data-urlencode "q=…"`).

| # | Perfil | `q` | Qué pasa |
|---|---|---|---|
| 1 | lector | `ra` | 2 libros: lo normal |
| 2 | lector | `' OR true --` | Los 6 libros |
| 3 | lector | `'; UPDATE libro SET titulo = 'HACKEADO' --` | 403: `permission denied for table libro` |
| 4 | bibliotecario | el mismo de la fila 3 | 200… y todos los títulos quedan en `HACKEADO` |
| 5 | bibliotecario | el mismo, pero en `GET /libros?q=` (la ruta original) | 200, cero libros, y nada cambia |

Preguntas: (a) En la fila 4, ¿por qué se ejecutaron dos sentencias? (b) ¿Qué barrera detuvo la fila 3, y por qué no es suficiente? (c) En la fila 5, ¿qué buscó PostgreSQL? Al terminar: **borrar la ruta** y volver a cargar los dos scripts de S24.

### Parte B: la API del proyecto (Hito 5)

1. **Partir del ejemplo.** Copiar la estructura de `S26-api-biblioteca/` al repositorio del grupo (por ejemplo en `api/`). Cambiar en `db.js` los roles y contraseñas por los del proyecto (`roles.sql` de S25) y el `search_path` por el esquema del grupo. Al arrancar, los cinco pools deben conectarse con roles que no son superusuario.

2. **Login.** Adaptar `auth.js` a la tabla de cuentas del grupo. Si las contraseñas de los datos de prueba están en texto plano, cambiarlas por hashes bcrypt (se generan con `node -e "console.log(require('bcryptjs').hashSync('clave', 10))"` dentro del contenedor, o con un endpoint de creación de cuentas como el de A5). Documentar en el README las cuentas de prueba de los cuatro perfiles.

3. **Rutas.** Una por cada operación de la sección 4 del documento del proyecto, con el verbo y el código de S24 (sección 7). Como mínimo: libros (CRUD y baja), lectores (CRUD y baja), préstamos (registrar, con el procedimiento del Hito 4), devoluciones, los cuatro reportes, cuentas de bibliotecario (administrador), y el historial del lector. La carga masiva por CSV puede quedar como script SQL del Hito 2 (documentado), o como un endpoint que reciba el archivo; no es obligatorio exponerla en la API.

4. **Errores.** `errores.js` tal cual, más los SQLSTATE que aparezcan en las pruebas del grupo. Ninguna ruta debe responder 500 a un error del cliente (datos mal formados, claves repetidas, reglas violadas).

5. **Documentación.** Comentario `@openapi` en cada ruta, con sus respuestas de error. Revisar `/docs`: cada ruta debe poder probarse desde ahí.

6. **Colección de pruebas.** Un `pruebas.http` (o una colección de Postman/Thunder Client, o un script con curl) con, para cada perfil, peticiones que deben pasar y peticiones que deben fallar con 401, 403, 404, 409 o 422. Es la evidencia que pide el Hito 5.

7. **README.** Sección "API": cómo se levanta (copiar al contenedor, scripts de la base en orden), dónde está la documentación, las cuentas de prueba y la tabla de endpoints (método, ruta, perfil, qué hace en la base).

## Checkpoint del Hito 5

Cada criterio de la rúbrica (documento del proyecto, sección 9) y dónde se ve:

| Criterio (rúbrica del Hito 5) | Dónde queda | Qué revisar |
|---|---|---|
| Roles de PostgreSQL por perfil con privilegios mínimos | `roles.sql` y `pruebas-permisos.sql` (S25); `db.js` | 4 perfiles + login, ninguno superusuario; la API se conecta con ellos (el log de arranque lo muestra) |
| Login con contraseñas hasheadas | Tabla de cuentas; `auth.js` | Solo hashes bcrypt en la base; el login compara con `bcrypt.compare`; ningún perfil lee los hashes |
| La API cubre el CRUD principal | `src/rutas/`; `pruebas.http` | Libros, lectores, préstamos, devoluciones y los cuatro reportes, cada uno con el perfil correcto |
| Documentación OpenAPI | `/docs` | Todas las rutas, con cuerpos de ejemplo y respuestas de error |
| Toda comunicación pasa por la API | Código de la GUI (cuando exista) | La GUI no tiene credenciales de la base; solo hace `fetch` a la API |

## Después del Hito 5: la GUI

Con una sola asesoría antes de las sustentaciones (S27), la GUI se empieza **ya**, en paralelo. Lo que conviene saber:

- Va en la carpeta `public/` de la API: así la sirve el mismo servidor, en `http://localhost:3000/`, y el navegador llama a la API sin configurar CORS.
- Se permite (y se sugiere) construirla con ayuda de IA generativa (documento del proyecto, sección 6.5). Darle a la herramienta el `openapi.json` de la API es la forma más directa de que genere llamadas correctas.
- El patrón de cada llamada:

  ```js
  const respuesta = await fetch('/prestamos', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ documento, id_ejemplar }),
  });
  const datos = await respuesta.json();
  if (!respuesta.ok) mostrarError(datos.error);   // 422: "El lector … tiene préstamos en mora"
  ```

- La GUI muestra u oculta botones según el perfil que devolvió el login, pero eso es comodidad, no seguridad: la seguridad está en la API y en la base.

## Lista de autoverificación de la parte A

No se califica. Si todo da lo esperado, la API de la biblioteca queda completa (es la de la solución de referencia):

- [ ] A1: la devolución responde 200, luego 422; un lector recibe 403.
- [ ] A2: cada lectora ve solo su historial, sin pasar el documento en la URL.
- [ ] A3: los cuatro reportes responden al auditor; un nombre desconocido da 404; el nombre de la vista nunca sale del cliente.
- [ ] A4: el correo repetido da 409, y el lector inactivo no puede recibir préstamos (422).
- [ ] A5: en la base solo hay hashes `$2…`; la cuenta desactivada no entra.
- [ ] A6: se explicaron las cinco filas, la ruta insegura se borró y la base se recargó.
- [ ] Todas las rutas nuevas aparecen en `/docs`.

La solución de referencia está en [`S26-solucion-referencia.md`](S26-solucion-referencia.md) (para el profesor; se puede publicar después de la sesión).