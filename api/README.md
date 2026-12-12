# API del Proyecto Biblioteca (Hito 5)

API REST en Node.js (Express 5 y `pg`) sobre el esquema `biblioteca`. La estructura parte de la API de ejemplo de S26. La GUI nunca se conecta a la base: todo pasa por aquí, y cada perfil usa su propio rol de PostgreSQL (`g1_*`, de [`postgres/scripts/roles.sql`](../postgres/scripts/roles.sql)).

```
GUI (navegador) ──HTTP/JSON──▶ API (Express) ──SQL con el rol del perfil──▶ PostgreSQL
```

La forma de levantarla, las cuentas de prueba y la tabla de endpoints están en el [README del repositorio](../README.md#api-rest-hito-5).

## Estructura

```
package.json        dependencias con versión exacta; "dev" usa nodemon
public/index.html   aquí va la GUI (mismo origen que la API: sin CORS)
pruebas.http        colección para VS Code (extensión REST Client)
pruebas-api.sh      la batería completa con curl: 88 casos, para cada perfil
src/
  app.js            arma Express: JSON, documentación, rutas, 404, errores
  db.js             un pool por perfil, cada uno con su rol g1_*; transacciones
  auth.js           POST /login, GET /sesion, POST /logout y el middleware requiere(...)
  errores.js        errores de PostgreSQL (SQLSTATE) → códigos HTTP
  openapi.js        definición general de OpenAPI (esquemas y respuestas comunes)
  rutas/
    libros.js       catálogo, CRUD y baja de libros, ejemplares
    lectores.js     CRUD y baja de lectores, historial de un lector
    prestamos.js    préstamos y devoluciones (procedimientos del Hito 4), mis préstamos
    reportes.js     los cuatro reportes (vistas)
    cuentas.js      cuentas de la aplicación, con bcrypt
```

## Variables de entorno

| Variable | Por defecto | Para qué |
|---|---|---|
| `PGHOST`, `PGPORT`, `PGDATABASE` | `localhost`, `5432`, `curso` | Servidor y base (el entorno Docker ya las define) |
| `DB_USUARIO_<PERFIL>`, `DB_CLAVE_<PERFIL>` | Los roles `g1_*` y sus contraseñas de desarrollo | Rol de cada perfil: `AUTENTICADOR`, `LECTOR`, `BIBLIOTECARIO`, `ADMINISTRADOR`, `AUDITOR` |
| `PORT` | `3000` | Puerto de la API |

`PGUSER` y `PGPASSWORD`, que en el contenedor valen `curso` (un superusuario), **no se usan**. Al arrancar, la API comprueba que ningún perfil se conecte como superusuario y, si alguno lo hace, no arranca.

## Decisiones de diseño

- **Dos barreras.** La API decide qué perfil puede usar cada ruta (`requiere(...)`), y la base decide qué puede hacer cada rol. Si una ruta se programa mal, la base responde `permission denied` (403).
- **Las reglas están en la base.** Los préstamos y las devoluciones son `CALL registrar_prestamo` y `CALL registrar_devolucion`: el rol del bibliotecario no tiene `INSERT` ni `UPDATE` sobre `prestamo`. La API no repite las validaciones: traduce los errores (`P0001` → 422, `23505` → 409, `42501` → 403…).
- **Quién registra sale de la sesión.** `registrado_por` y `devuelto_por` son el `id_usuario` de la bibliotecaria que inició sesión, nunca un dato del cuerpo. Con `/mis-prestamos` pasa lo mismo: el historial es el de la cuenta de la sesión.
- **Consultas parametrizadas siempre.** El único texto que se arma con `${…}` es un nombre de tabla, vista o columna que sale de una lista blanca del código: los reportes, los catálogos de `libros.js` y las columnas del `PATCH /cuentas`.
- **Varias tablas en una transacción.** Registrar o modificar un libro toca `categoria`, `editorial`, `autor`, `libro`, `libro_autor` y `ejemplar`. Lo hace `enTransaccion` (`db.js`), con una sola conexión y `BEGIN`/`COMMIT`/`ROLLBACK`.
- **Bajas como inactivación.** `DELETE /libros/{isbn}` y `DELETE /lectores/{documento}` ponen `activo = false`; ningún rol tiene `DELETE` sobre esas tablas.
- **Contraseñas.** bcrypt con costo 10 (`bcryptjs`); a la base solo llega el hash. Las cuentas de la carga de S14 tienen hashes de pgcrypto (`$2a$06$…`), que `bcrypt.compare` también verifica.
- **Sesión simple.** El token es aleatorio y vive en memoria. Se pierde al reiniciar el servidor, y con `npm run dev` eso pasa cada vez que se guarda un archivo de `src/`.
