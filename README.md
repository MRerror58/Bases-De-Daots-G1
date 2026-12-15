# Entorno Docker del curso — PostgreSQL + pgAdmin + Node.js

**Grupo 1 · Proyecto Biblioteca**

| Integrante | Código |
|---|---|
| Santiago Ruiz Vanegas | 202177804 |
| Juan David Vasquez Cañas | 2515123 |
| Omar Esteban Agredo Titimbo | 2516317 |

Entregas: [`entregas/S16/`](entregas/S16/) (Hito 2), [`entregas/S19/`](entregas/S19/) y [`entregas/S20/`](entregas/S20/) (Hito 3).

Un único `docker-compose.yml` para **todas las prácticas del semestre y el
proyecto final**. No se clona ni se copia por práctica: se levanta una vez y
se reutiliza, cambiando solo el contenido de tres carpetas. Pensado para que
enseñar/aprender sea fácil, no para producción (credenciales de ejemplo,
todo en `localhost`, sin TLS).

## Lógica en la base de datos (Hito 4)

Además de las restricciones del esquema (`01_esquema.sql`), estas reglas viven en
PostgreSQL. Están en [`postgres/scripts/programacion.sql`](postgres/scripts/programacion.sql),
copiado en `postgres/init/03_programacion.sql` para que una base nueva arranque con ellas.

| Objeto | Tipo | Tabla y evento | Regla que implementa |
|---|---|---|---|
| `registrar_prestamo(documento, isbn, registrado_por)` | Procedimiento | Inserta en `prestamo` | El lector existe, está activo, no está en mora y tiene menos de 3 préstamos abiertos; quien registra es bibliotecario; el libro está activo y tiene un ejemplar libre. Vence a los 14 días |
| `registrar_devolucion(id_prestamo, devuelto_por)` | Procedimiento | Actualiza `prestamo` | El préstamo está abierto; guarda la fecha y el bibliotecario que lo recibe |
| `prestamo_validar_personal` | Trigger `BEFORE` | `prestamo`: `INSERT`, `UPDATE OF registrado_por, devuelto_por` | Solo una cuenta activa con rol `bibliotecario` registra préstamos y recibe devoluciones, también en un `INSERT`/`UPDATE` directo |
| `prestamo_un_libro_abierto` | Trigger `BEFORE` | `prestamo`: `INSERT`, `UPDATE OF id_lector, id_ejemplar, fecha_devolucion` | Un lector no tiene abiertas dos copias del mismo libro |
| `en_mora`, `prestamos_abiertos`, `es_bibliotecario` | Funciones | — | La definición de cada regla, escrita una vez y usada por los procedimientos y triggers |
| `prestamo_abierto_key` (Hito 3) | Índice único parcial | `prestamo (id_ejemplar)` abierto | Un ejemplar no está prestado dos veces a la vez |
| `libro_disponibilidad` (Hito 3) | Vista | `ejemplar` + `prestamo` | Los disponibles se calculan al consultar; por eso no hay trigger de contador |

La mora no se guarda ni la marca un trigger: depende de la fecha de hoy y se
calcula al consultar (`en_mora`, vista `prestamo_estado`). Las pruebas están en
[`postgres/scripts/pruebas-programacion.sql`](postgres/scripts/pruebas-programacion.sql)
(todo en `BEGIN … ROLLBACK`) y su salida en
[`docs-S22/salida-pruebas-programacion.txt`](docs-S22/salida-pruebas-programacion.txt).
La evidencia (pantallazos del procedimiento y de los triggers rechazando y
cambiando la disponibilidad) está en [`docs-S22/evidencia/`](docs-S22/evidencia/).

## Roles y permisos (Hito 5, primera parte)

Cada perfil de la aplicación se conecta con su propio rol de PostgreSQL;
ninguno es superusuario ni dueño de nada (el dueño de todo es `curso`). Los
roles están en [`postgres/scripts/roles.sql`](postgres/scripts/roles.sql), y
las vistas y funciones que necesitan en
[`postgres/scripts/vistas-api.sql`](postgres/scripts/vistas-api.sql). Las
copias en `postgres/init/04_vistas.sql` y `05_roles.sql` hacen que una base
nueva arranque con ellos.

### Matriz de permisos

Esquema `biblioteca`. Una celda vacía quiere decir que el rol no tiene ningún
permiso sobre ese objeto, y es a propósito.

| Objeto | `g1_lector` | `g1_bibliotecario` | `g1_administrador` | `g1_auditor` | `g1_autenticador` |
|---|---|---|---|---|---|
| `libro`, `ejemplar`, `lector` | | `SELECT`, `INSERT`, `UPDATE` | | | |
| `autor`, `categoria`, `editorial` | | `SELECT`, `INSERT`, `UPDATE` | | | |
| `libro_autor` | | `SELECT`, `INSERT`, `DELETE` | | | |
| `prestamo` | | `SELECT` | | | |
| `usuario` | | `SELECT (id_usuario, nombre_usuario, rol, activo)` | `SELECT` (todo menos el hash), `INSERT (nombre_usuario, contrasena_hash, rol)`, `UPDATE (nombre_usuario, rol, contrasena_hash, activo)` | | |
| vista `catalogo` | `SELECT` | `SELECT` | | | |
| vistas `libro_disponibilidad`, `libro_detalle`, `prestamo_estado` | | `SELECT` | | | |
| vistas `top_libros`, `lectores_que_mas_leen`, `morosos`, `avisos_mora` | | | | `SELECT` | |
| vistas `auditoria_libros`, `auditoria_usuarios` | | | | `SELECT` | |
| `registrar_prestamo`, `registrar_devolucion` (`SECURITY DEFINER`) | | `EXECUTE` | | | |
| `en_mora`, `prestamos_abiertos` | | `EXECUTE` | | | |
| `mis_prestamos`, `pedir_libro`, `mis_solicitudes`, `cancelar_solicitud` | `EXECUTE` | `EXECUTE` | | | |
| `solicitud` | | `SELECT`, `DELETE` | | | |
| `cuenta_para_login(nombre_usuario)` (`SECURITY DEFINER`) | | | | | `EXECUTE` |

`PUBLIC` no tiene `EXECUTE` sobre ninguna rutina del esquema. Las tablas de la
carga de S14 (`stg_*`, `rechazo_carga`) no son de la aplicación y solo las
usa `curso`.

Decisiones:

- **Préstamos solo con `CALL`.** El bibliotecario no tiene `INSERT` ni
  `UPDATE` sobre `prestamo`: presta y recibe con los procedimientos del
  Hito 4, que son `SECURITY DEFINER` con `search_path` fijo. Así no hay forma
  de saltarse las reglas (mora, máximo 3). Los triggers del Hito 4 siguen
  activos debajo del procedimiento: la batería dispara
  `prestamo_un_libro_abierto` desde un `CALL` del bibliotecario.
- **Catálogo, lectores y ejemplares sin `DELETE`.** La baja es `activo = false`
  para que no se pierda el historial. La única excepción es `libro_autor`,
  donde borrar una fila corrige un autor mal asignado sin perder nada.
- **Los reportes son vistas.** Los cuatro reportes del Hito 2 pasaron a ser
  vistas: el auditor las lee con los permisos del dueño y no tiene acceso a
  ninguna tabla.
- **Historial del lector.** Todos los lectores usan el mismo rol. Ven su
  historial con `mis_prestamos(id_usuario)`, y la API pasa el `id_usuario`
  de la sesión, nunca uno que venga en la URL.
- **Hashes.** Ningún rol puede leer `usuario.contrasena_hash`. El login lo lee
  con `cuenta_para_login`, que solo puede ejecutar `g1_autenticador`, y que
  devuelve únicamente cuentas activas.
- **Cuentas.** El administrador hereda todos los permisos del bibliotecario
  además de los que aparecen en su columna. En **Usuarios** puede crear cuentas,
  editar nombres de usuario, roles y contraseñas, desactivar y reactivar cuentas.
  **Eliminar** desactiva la cuenta para conservar el historial.
- **Solicitudes.** Los lectores y administradores pueden pedir libros y cancelar
  solicitudes en **Mis préstamos**. El administrador puede crear su ficha con la
  primera solicitud y aprobar sus propios préstamos bajo las reglas de los lectores.
  La solicitud queda pendiente sin reservar un ejemplar.
- **Bibliotecario.** En **Libros** consulta el catálogo y en **Inventario** lo
  administra. Puede gestionar solicitudes y préstamos de otras personas.
  La aplicación impide solicitar o registrar préstamos a su propio nombre.

### Contraseñas de desarrollo

Son solo para el entorno del curso. En S26 la API las lee de variables de
entorno, con estos valores por defecto, y nunca se conecta como `curso`.

| Rol | Contraseña |
|---|---|
| `g1_lector` | `lector_dev` |
| `g1_bibliotecario` | `bibliotecario_dev` |
| `g1_administrador` | `administrador_dev` |
| `g1_auditor` | `auditor_dev` |
| `g1_autenticador` | `autenticador_dev` |

### Correr y probar

```bash
# Una base con el esquema anterior a S20 se migra primero con normalizacion.sql
docker compose exec postgres psql -U curso -d curso -f /scripts/programacion.sql
docker compose exec postgres psql -U curso -d curso -f /scripts/vistas-api.sql
docker compose exec postgres psql -U curso -d curso -f /scripts/roles.sql
docker compose exec postgres psql -U curso -d curso -f /docker-entrypoint-initdb.d/06_solicitudes.sql
docker compose exec postgres psql -U curso -d curso -f /docker-entrypoint-initdb.d/07_auditoria.sql
docker compose exec postgres psql -U curso -d curso -f /scripts/pruebas-permisos.sql
```

`roles.sql` se puede correr varias veces y en cualquier base del servidor. Si
el rol ya existe, no se borra: le quita los permisos que tenga en esa base y
se los vuelve a dar. Si se vuelve a correr `programacion.sql` o
`vistas-api.sql`, hay que correr también `roles.sql`, porque
`CREATE OR REPLACE` le quita el `SECURITY DEFINER` a los procedimientos.
Después de cada ejecución de `roles.sql`, vuelve a aplicar `06_solicitudes.sql`
y `07_auditoria.sql` en ese orden. En una base que ya tiene las solicitudes,
basta con ejecutar `07_auditoria.sql` para incorporar las vistas de auditoría.

La batería de pruebas
([`postgres/scripts/pruebas-permisos.sql`](postgres/scripts/pruebas-permisos.sql))
corre en `BEGIN … ROLLBACK`. Tiene dos o más casos que deben pasar y dos o
más que deben fallar para cada rol, y su salida está en
[`docs-S25/salida-pruebas-permisos.txt`](docs-S25/salida-pruebas-permisos.txt).

### Respaldo

```bash
# Respaldo del esquema en formato propio (los *.dump no se suben: .gitignore)
docker compose exec -T postgres pg_dump -U curso -d curso -n biblioteca -Fc > biblioteca.dump

# Comprobarlo restaurándolo en otra base
docker compose exec -T postgres psql -U curso -d curso -c "CREATE DATABASE copia;"
docker compose exec -T postgres pg_restore -U curso -d copia < biblioteca.dump
docker compose exec -T postgres psql -U curso -d copia -c "SELECT count(*) FROM biblioteca.libro;"
docker compose exec -T postgres psql -U curso -d curso -c "DROP DATABASE copia;"
```

El respaldo trae los `GRANT`, pero no los roles, porque son del servidor. En
otro servidor hay que correr antes `roles.sql`, o usar
`pg_dumpall --roles-only`.

## API REST (Hito 5)

La API está en [`api/`](api/) (Node.js, Express 5, `pg`). Cada perfil se
conecta con su rol `g1_*`, y la GUI solo habla con la API. El detalle de la
estructura y las decisiones de diseño está en [`api/README.md`](api/README.md).

### Cómo levantarla

```bash
# 1. La base, en este orden (los archivos en postgres/scripts/). Una base nueva
#    creada con postgres/init/ ya trae el esquema, la programación, las vistas
#    y los roles: en ese caso basta con las cargas de S14 y datos-api.sql.
docker compose exec postgres psql -U curso -d curso -f /scripts/programacion.sql
docker compose exec postgres psql -U curso -d curso -f /scripts/vistas-api.sql
docker compose exec postgres psql -U curso -d curso -f /scripts/roles.sql
docker compose exec postgres psql -U curso -d curso -f /docker-entrypoint-initdb.d/06_solicitudes.sql
docker compose exec postgres psql -U curso -d curso -f /docker-entrypoint-initdb.d/07_auditoria.sql
docker compose exec postgres psql -U curso -d curso -f /scripts/datos-api.sql

# 2. El código: copiar el CONTENIDO de api/ en node/proyecto/
cp -R api/. node/proyecto/

# 3. Arrancar el contenedor: hace npm install y npm run dev
docker compose up -d node
docker compose restart node
docker compose logs -f node
```

Al arrancar, el log muestra los cinco roles (`autenticador → rol
g1_autenticador`, …), ninguno superusuario, y termina en
`API en http://localhost:3000 · documentación en http://localhost:3000/docs`.

- **Documentación:** `http://localhost:3000/docs` (Scalar) y
  `http://localhost:3000/openapi.json`. Cada ruta tiene su comentario
  `@openapi`, con un cuerpo de ejemplo y sus respuestas de error.
- **Pruebas:** [`api/pruebas.http`](api/pruebas.http) para VS Code (extensión
  REST Client) y [`api/pruebas-api.sh`](api/pruebas-api.sh), la batería
  completa con curl (`bash api/pruebas-api.sh`). Su salida, con 88 de 88
  casos como se esperaba, está en
  [`docs-S26/salida-pruebas-api.txt`](docs-S26/salida-pruebas-api.txt).
  `datos-api.sql` deja la base lista para repetirla.

### Cuentas de prueba

Se crean con [`postgres/scripts/datos-api.sql`](postgres/scripts/datos-api.sql).
Todas las contraseñas se guardan como hash bcrypt.

| Usuario | Contraseña | Perfil |
|---|---|---|
| `marta` | `biblioteca2026` | bibliotecario |
| `jorge` | `biblioteca2026` | administrador |
| `lucia` | `biblioteca2026` | auditor |
| `1000000003` (Valentina), `1000000005` (Camila), … | el mismo documento | lector (cuentas de la carga de S14) |

### Endpoints

| Método | Ruta | Perfil | Qué hace en la base |
|---|---|---|---|
| `POST` | `/login` | cualquiera | `cuenta_para_login(usuario)` (rol `g1_autenticador`) + `bcrypt.compare` |
| `GET` | `/sesion` | con sesión | — (devuelve la cuenta y el perfil del token) |
| `POST` | `/logout` | con sesión | — |
| `GET` | `/libros?q=` | lector, bibliotecario | `SELECT` en la vista `catalogo` |
| `GET` | `/libros/{isbn}` | lector, bibliotecario | `SELECT` en `catalogo` |
| `POST` | `/libros` | bibliotecario | Transacción: `categoria`, `editorial`, `autor` (si no existen), `INSERT` en `libro`, `libro_autor` y `ejemplar` |
| `PUT` | `/libros/{isbn}` | bibliotecario | Transacción: `UPDATE libro`, reemplaza `libro_autor` |
| `DELETE` | `/libros/{isbn}` | bibliotecario | `UPDATE libro SET activo = false` |
| `POST` | `/libros/{isbn}/ejemplares` | bibliotecario | `INSERT` en `ejemplar` |
| `GET` | `/lectores?q=` | bibliotecario | `SELECT` en `lector` + `en_mora`, `prestamos_abiertos` |
| `GET` | `/lectores/{documento}` | bibliotecario | Igual, un lector |
| `POST` | `/lectores` | bibliotecario | Busca la cuenta de perfil lector en `usuario` e `INSERT` en `lector` |
| `PUT` | `/lectores/{documento}` | bibliotecario | `UPDATE lector` |
| `DELETE` | `/lectores/{documento}` | bibliotecario | `UPDATE lector SET activo = false` |
| `GET` | `/lectores/{documento}/prestamos` | bibliotecario | `SELECT` en `prestamo_estado` |
| `GET` | `/prestamos?estado=&abiertos=&documento=` | bibliotecario | `SELECT` en `prestamo_estado` |
| `GET` | `/prestamos/{id}` | bibliotecario | `SELECT` en `prestamo_estado` |
| `POST` | `/prestamos` | bibliotecario | `CALL registrar_prestamo(documento, isbn, bibliotecario de la sesión)` |
| `POST` | `/prestamos/{id}/devolucion` | bibliotecario | `CALL registrar_devolucion(id, bibliotecario de la sesión)` |
| `GET` | `/mis-prestamos` | lector, administrador | Historial propio |
| `GET`, `POST` | `/mis-solicitudes` | lector, administrador | Listar o pedir por ISBN |
| `DELETE` | `/mis-solicitudes/{id}` | lector, administrador | Cancelar una solicitud propia |
| `GET` | `/mi-ficha` | administrador | Documento asociado |
| `GET`, `DELETE` | `/solicitudes`, `/solicitudes/{id}` | bibliotecario, administrador | Listar pendientes o rechazar una |
| `GET` | `/reportes` | auditor | — (lista de reportes) |
| `GET` | `/tablas/auditoria-libros` | auditor | Libros activos e inactivos y disponibilidad |
| `GET` | `/tablas/auditoria-usuarios` | auditor | Cuentas y fichas asociadas sin contraseñas ni hashes |
| `GET` | `/reportes/{nombre}` | auditor | `SELECT` en `top_libros`, `lectores_que_mas_leen`, `morosos` o `avisos_mora` (lista blanca) |
| `GET` | `/cuentas?rol=` | administrador | `SELECT` en `usuario`, sin el hash |
| `POST` | `/cuentas` | administrador | `bcrypt.hash` + `INSERT` en `usuario` (cualquier perfil) |
| `PATCH` | `/cuentas/{id}` | administrador | Cambiar nombre de usuario, rol, estado o contraseña |

La interfaz consulta `GET /tablas/{sección}` con `pagina` (desde 1),
`limite` (6 a 20, por defecto 6), `q` y `filtro` (índice desde 0).
La respuesta incluye `total`, `pagina` y `filas`. Por ejemplo,
`/tablas/auditoria-usuarios?pagina=2&limite=10` devuelve las cuentas 11 a 20.
Las cuentas sin ficha de lector conservan sus datos de acceso y perfil en la lista.

Errores: `400` datos mal formados o que violan un `CHECK`/`NOT NULL`; `401` sin
sesión o login fallido; `403` perfil sin permiso (en la API o en la base);
`404` no existe; `409` clave repetida; `422` regla de negocio de un
procedimiento o trigger del Hito 4, con su mensaje. La carga masiva por CSV
no se expone en la API: sigue siendo el script SQL de S14
(`carga-libros.sql`, `carga-lectores.sql`).

## Qué trae

| Servicio | Imagen | Para qué | Puerto en tu máquina |
|---|---|---|---|
| `postgres` | `postgres:16` | El motor relacional del curso | `localhost:5432` |
| `pgadmin` | `dpage/pgadmin4` | Administración gráfica de Postgres | `localhost:5050` |
| `node` | `node:20-alpine` | Corre el proyecto Node.js de la práctica/proyecto | `localhost:3000` |

## Estructura (lo único que necesitas tocar)

```
entorno-docker/
├── docker-compose.yml
├── .env.example              # copiar a .env si quieres cambiar credenciales/puertos
├── postgres/
│   ├── init/                 # scripts que corren UNA vez (base vacía) — esquema + datos semilla
│   ├── scripts/               # scripts sueltos para correr a mano cuando quieras
│   └── data/                  # ahí vive la base de datos en tu disco (no tocar a mano)
├── pgadmin/
│   └── servers.json           # conexión a "postgres" precargada en pgAdmin
│                               # (la config/sesión de pgAdmin vive en un volumen
│                               #  Docker nombrado, no en una carpeta visible)
└── node/
    ├── docker-entrypoint.sh
    └── proyecto/               # AQUÍ va el código de tu práctica o proyecto final
```

Cada subcarpeta tiene su propio `README.md` con el detalle.

## Requisitos

- Docker Desktop (Windows/Mac) o Docker Engine + Docker Compose Plugin (Linux).
- Verifica con: `docker compose version`.

## Primer arranque

```bash
cd entorno-docker
docker compose up -d
```

Eso levanta los tres servicios. La primera vez, Postgres ejecuta los
scripts de `postgres/init/` (si hay alguno) para crear el esquema inicial.

- **PostgreSQL:** `localhost:5432`, usuario/clave `curso`, base `curso`.
- **pgAdmin:** abre `http://localhost:5050` — el servidor "Curso -
  PostgreSQL" ya está precargado, solo pide la contraseña de Postgres
  (`curso`) la primera vez y luego la recuerda.
- **Node:** si `node/proyecto/` tiene un `package.json`, tu app queda
  disponible en `http://localhost:3000` (o el puerto que uses).

Solo necesitas Postgres y pgAdmin encendidos (por ejemplo, en las semanas de
SQL puro, sin API)? Levanta solo esos dos:

```bash
docker compose up -d postgres pgadmin
```

## Flujo de trabajo típico por práctica

**Prácticas de SQL/modelado (solo Postgres + pgAdmin):**

1. Reemplaza los archivos de `postgres/init/` por el `.sql` de la práctica
   (esquema + datos semilla).
2. Si ya habías usado el entorno antes, borra los datos para que el init
   vuelva a correr: `docker compose down && rm -rf postgres/data/*`.
3. `docker compose up -d postgres pgadmin` y trabaja desde pgAdmin, o por
   línea de comandos: `docker compose exec postgres psql -U curso -d curso`.

**Prácticas de API REST / proyecto final (Postgres + Node):**

1. Coloca el proyecto Node.js en `node/proyecto/` (ver su README).
2. `docker compose up -d`.
3. Edita el código con tu editor normal en tu máquina — el contenedor ve los
   cambios al instante; si usas `nodemon` en el script `dev`, la app se
   reinicia sola.

## Comandos que vas a usar seguido

```bash
docker compose up -d              # levantar todo en segundo plano
docker compose ps                 # ver qué está corriendo
docker compose logs -f node       # ver logs en vivo de un servicio (postgres | pgadmin | node)
docker compose exec node sh       # abrir una terminal dentro del contenedor de Node
docker compose exec postgres psql -U curso -d curso   # abrir psql
docker compose restart node       # reiniciar Node (p. ej. después de crear package.json)
docker compose down               # apagar todo (los datos NO se borran)
```

## Cómo empezar de cero (borrar todo y volver a construir)

```bash
docker compose down
rm -rf postgres/data/*
docker compose up -d
```

Eso reinicia Postgres desde cero. La configuración de pgAdmin (conexiones
guardadas) vive aparte, en un volumen de Docker — si también quieres
reiniciarla: `docker compose down -v` (esto sí borra ese volumen, además de
parar los contenedores; los datos de Postgres en `postgres/data/` no se
tocan porque son una carpeta del host, no un volumen).

En Linux, si `rm -rf postgres/data/*` da "Permission denied": Postgres deja
su carpeta de datos con permisos restringidos (dueño el usuario interno del
contenedor), es normal. Bórrala desde dentro de Docker en vez de a mano:

```bash
docker compose run --rm postgres sh -c "rm -rf /var/lib/postgresql/data/*"
```

## Preguntas frecuentes

**¿Pierdo mis datos si apago el computador?**
No. `postgres/data/` es una carpeta normal en tu disco (bind mount), no algo
interno de Docker — sobrevive a `docker compose down`, reinicios y
apagones. Solo se pierde si la borras a propósito (ver arriba). La
configuración de pgAdmin vive en un volumen de Docker aparte y también
persiste igual, salvo que corras `docker compose down -v`.

**¿Puedo usar el mismo entorno para el proyecto final?**
Sí, es justo la idea: mismas tres carpetas, mismo `docker-compose.yml`.
Cambia el contenido de `postgres/init/` y `node/proyecto/` por los del
proyecto y sigue igual.

**¿Cómo cambio el puerto porque ya tengo algo corriendo en 5432/5050/3000?**
Copia `.env.example` a `.env` y cambia `POSTGRES_PORT`, `PGADMIN_PORT` o
`NODE_PORT`. No hace falta tocar `docker-compose.yml`.

**¿Cómo conecto mi código Node a Postgres?**
Desde dentro del contenedor, el host de la base es `postgres` (nombre del
servicio), no `localhost`. Con la librería `pg`, `new Pool()` sin
argumentos ya funciona: toma host/usuario/clave/base de las variables de
entorno que el `docker-compose.yml` le pasa al contenedor `node`.
