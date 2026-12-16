# Sistema de gestión de biblioteca

**Grupo 1 · Proyecto Biblioteca**

| Integrante | Código |
|---|---|
| Santiago Ruiz Vanegas | 202177804 |
| Juan David Vasquez Cañas | 2515123 |
| Omar Esteban Agredo Titimbo | 2516317 |

Entregas: [`entregas/S16/`](entregas/S16/) (Hito 2), [`entregas/S19/`](entregas/S19/) y [`entregas/S20/`](entregas/S20/) (Hito 3).

## Ejecución desde cero

La aplicación permite consultar el catálogo, solicitar libros y registrar préstamos y devoluciones. La interfaz y la API REST se sirven juntas desde Node.js. PostgreSQL conserva el historial de cada ejemplar.

Sigue los pasos 1 a 6 una sola vez en una copia nueva. Si la instalación ya tiene datos, ve al [paso 7](#7-volver-a-abrir-el-proyecto). Para la sustentación, consulta la [presentación final](presentacion_final.pptx).

### 1. Preparar el entorno

Instala Git y Docker Desktop con contenedores Linux, o Docker Engine con el complemento Docker Compose v2. Abre Docker y espera a que termine de iniciar. La primera instalación requiere acceso a Internet para descargar las imágenes y las dependencias. Docker incluye Node.js y PostgreSQL. No necesitas XAMPP.

En PowerShell, macOS o Linux, ejecuta lo siguiente si aún no tienes el repositorio. Si ya lo tienes, abre una terminal en la carpeta que contiene `docker-compose.yml`.

```bash
git -c core.autocrlf=input clone https://github.com/MRerror58/Bases-De-Daots-G1.git
cd Bases-De-Daots-G1
docker compose version
docker info
```

Ejecuta todos los comandos siguientes desde esa misma carpeta. Comprueba que `docker info` muestra la sección del servidor. Usa los valores predeterminados de Compose, sin crear `.env`. Si algún puerto está ocupado, consulta [Problemas frecuentes](#problemas-frecuentes) antes de continuar.

### 2. Iniciar PostgreSQL y pgAdmin

```bash
docker compose up -d postgres pgadmin
docker compose ps
docker compose logs --tail=40 postgres
```

Espera a que `postgres` aparezca como `healthy` y termine la inicialización. En una base vacía, Docker ejecuta una sola vez los archivos de [postgres/init](postgres/init/) en orden. Crean el esquema, las reglas, las vistas y los permisos. **La carga de libros y lectores es un paso aparte.**

Consulta el estado inicial con este comando de solo lectura.

```bash
docker compose exec postgres psql -h 127.0.0.1 -U curso -d curso -c "SELECT (SELECT count(*) FROM biblioteca.libro) AS libros, (SELECT count(*) FROM biblioteca.usuario) AS cuentas, (SELECT count(*) FROM biblioteca.prestamo) AS prestamos, to_regclass('biblioteca.auditoria_usuarios') AS vista;"
```

Si PostgreSQL pide contraseña, escribe `curso`. En una instalación nueva deben aparecer tres ceros y la vista `biblioteca.auditoria_usuarios`. Si faltan tablas o la vista, consulta la sección de problemas frecuentes. Si ya hay registros, revisa qué cargas se hicieron antes de continuar.

### 3. Importar los datos semilla

Ejecuta **un comando a la vez**, en este orden. Si aparece `ERROR` o hay filas rechazadas en una carga limpia, detente y revisa el mensaje. Al usar sesiones separadas de `psql`, cada script selecciona su propio CSV.

**3.1. Libros y ejemplares.** El script lee `libros_semilla.csv`, registra sus autores y categorías y crea cada copia física. Espera 32 filas cargadas y 0 rechazadas.

```bash
docker compose exec postgres psql -v ON_ERROR_STOP=1 -U curso -d curso -f /scripts/carga-libros.sql
```

**3.2. Lectores y cuentas.** El script lee `lectores_semilla.csv`. Espera 20 filas cargadas y 0 rechazadas.

```bash
docker compose exec postgres psql -v ON_ERROR_STOP=1 -U curso -d curso -f /scripts/carga-lectores.sql
```

**3.3. Personal y préstamos de ejemplo.** Ejecuta este comando únicamente para preparar la demostración inicial.

> **Atención.** `datos-api.sql` vacía el historial de préstamos, restablece las cuentas del personal y reactiva lectores. No lo ejecutes sobre una base que tenga información que quieras conservar.

```bash
docker compose exec postgres psql -v ON_ERROR_STOP=1 -U curso -d curso -f /scripts/datos-api.sql
```

Los archivos de [postgres/scripts/datos](postgres/scripts/datos/) con sufijo `_con_errores` y el archivo `libros_propio.csv` pertenecen a las prácticas de validación. Omítelos para reproducir los datos de la presentación.

### 4. Comprobar la carga

```bash
docker compose exec postgres psql -U curso -d curso -c "SELECT (SELECT count(*) FROM biblioteca.libro) AS libros, (SELECT count(*) FROM biblioteca.ejemplar) AS ejemplares, (SELECT count(*) FROM biblioteca.lector) AS lectores, (SELECT count(*) FROM biblioteca.usuario) AS cuentas, (SELECT count(*) FROM biblioteca.prestamo) AS prestamos;"
```

En una base recién cargada, antes de usar la aplicación, el resultado esperado es el siguiente.

| Libros | Ejemplares | Lectores | Cuentas | Préstamos |
|---:|---:|---:|---:|---:|
| 32 | 94 | 20 | 23 | 15 |

Las 23 cuentas corresponden a 20 lectores y 3 miembros del personal. Para consultar los rechazos de importación, ejecuta `SELECT archivo, linea, motivo FROM biblioteca.rechazo_carga;` en pgAdmin.

### 5. Preparar la aplicación e iniciar Node.js

El código fuente está en `api/`. Docker ejecuta el contenido de `node/proyecto/`. Copia los archivos y las carpetas indicados **sin crear otra carpeta api dentro de proyecto**. Si guardas allí otra práctica, respáldala primero. Elige un solo bloque según tu terminal.

**Windows con PowerShell**

```powershell
Copy-Item -Path api/package.json,api/package-lock.json,api/src,api/public -Destination node/proyecto/ -Recurse -Force
$ruta = (Resolve-Path node/docker-entrypoint.sh).Path
[IO.File]::WriteAllText($ruta, [IO.File]::ReadAllText($ruta).Replace("`r`n", "`n"), [Text.UTF8Encoding]::new($false))
```

**Linux o macOS con Bash**

```bash
cp -R api/package.json api/package-lock.json api/src api/public node/proyecto/
```

Ahora debes tener `node/proyecto/package.json`, `node/proyecto/src/app.js` y `node/proyecto/public/index.html`. El ajuste de PowerShell deja el script de arranque con saltos de línea compatibles con Linux.

**En cualquier terminal**, inicia el servicio y observa su registro.

```bash
docker compose up -d node
docker compose logs -f node
```

El contenedor instala las dependencias y arranca la API. Cuando aparezca `API en http://localhost:3000`, pulsa `Ctrl+C` para salir del registro. Los servicios seguirán activos.

### 6. Abrir la biblioteca

| Servicio | Dirección | Uso |
|---|---|---|
| Biblioteca | [localhost:3000](http://localhost:3000/) | Inicia sesión o elige un perfil en **Acceso rápido**. |
| Documentación de la API | [localhost:3000/docs](http://localhost:3000/docs) | Consulta las operaciones REST. |
| pgAdmin | [localhost:5050](http://localhost:5050/) | Abre **Curso - PostgreSQL** con la contraseña `curso`. |

En pgAdmin despliega **Servers → Curso - PostgreSQL → Databases → curso → Schemas → biblioteca → Tables**. Haz clic derecho sobre `libro` y selecciona **View/Edit Data → All Rows**. Si necesitas registrar el servidor desde pgAdmin, usa el host `postgres` y el puerto `5432`. La base, el usuario y la contraseña son `curso`.

Para demostrar un préstamo, entra como Mariana con `1000000001` en ambos campos. Solicita un libro disponible, cierra la sesión y entra como Marta. En **Solicitudes**, aprueba la petición. En **Préstamos**, registra la devolución. Valentina tiene un préstamo vencido en la carga inicial y sirve para mostrar la restricción por mora. Consulta las [cuentas de prueba](#cuentas-de-prueba).

### 7. Volver a abrir el proyecto

Para apagar la instalación, usa `docker compose stop`. Para volver a iniciarla, abre Docker y ejecuta desde la raíz del repositorio lo siguiente.

```bash
docker compose up -d
docker compose ps
```

PostgreSQL conserva los datos en `postgres/data/pgdata/`. No repitas el paso 3. Si cambió el código de `api/`, repite la copia del paso 5 y ejecuta `docker compose restart node`.

### Problemas frecuentes

- **Puerto ocupado.** Revisa `docker ps`. Si otra aplicación utiliza un puerto, copia `.env.example` a `.env`, cambia únicamente `POSTGRES_PORT`, `PGADMIN_PORT` o `NODE_PORT` y vuelve a ejecutar Compose. Usa los puertos nuevos en el navegador. Desde pgAdmin el puerto interno sigue siendo `5432`.
- **Nombre de contenedor en uso.** Compose usa `curso_postgres`, `curso_pgadmin` y `curso_node`. Identifica primero la instalación existente. Cambiar el puerto no corrige un conflicto de nombres. Conserva una copia de los datos antes de reemplazar cualquier contenedor.
- **La web no abre.** Consulta `docker compose logs --tail=60 node`. Si falta `package.json` o aparece un error de formato del script de Linux, repite el paso 5 y ejecuta `docker compose restart node`.
- **Faltan objetos en PostgreSQL.** Consulta `docker compose logs postgres`. Docker omite los scripts de inicio si la carpeta de datos ya contiene una base. Si solo faltan las vistas del auditor, aplica `07_auditoria.sql` según la [guía de actualización](#actualizar-una-base-existente). No ejecutes `01_esquema.sql` sobre una base con datos porque elimina el esquema anterior.
- **Otra conexión de pgAdmin aparece vacía.** Esta guía usa el servicio `postgres` de Compose. Una instalación independiente como `biblioteca-muestra` contiene datos distintos. Confirma el servidor elegido antes de importar.

## Lógica en la base de datos (Hito 4)

Además de las restricciones del esquema (`01_esquema.sql`), estas reglas viven en
PostgreSQL. Están en [`postgres/scripts/programacion.sql`](postgres/scripts/programacion.sql),
copiado en `postgres/init/03_programacion.sql` para que una base nueva arranque con ellas.

| Objeto | Tipo | Tabla y evento | Regla que implementa |
|---|---|---|---|
| `registrar_prestamo(documento, isbn, registrado_por)` | Procedimiento | Inserta en `prestamo` | El lector existe, está activo, no está en mora y tiene menos de 3 préstamos abiertos; quien registra es bibliotecario o administrador; el libro está activo y tiene un ejemplar libre. Vence a los 14 días |
| `registrar_devolucion(id_prestamo, devuelto_por)` | Procedimiento | Actualiza `prestamo` | El préstamo está abierto; guarda la fecha y el bibliotecario que lo recibe |
| `prestamo_validar_personal` | Trigger `BEFORE` | `prestamo`: `INSERT`, `UPDATE OF registrado_por, devuelto_por` | Solo una cuenta activa con rol `bibliotecario` o `administrador` registra préstamos y recibe devoluciones, también en un `INSERT`/`UPDATE` directo |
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

La matriz muestra los permisos directos en el esquema `biblioteca`. El administrador también hereda los del bibliotecario. La API restringe las solicitudes personales al lector y al administrador.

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

### Actualizar una base existente

Solo para una instalación previa con el esquema normalizado. Haz un respaldo antes de cambiar rutinas o permisos. Si la base ya contiene las solicitudes y solo falta la auditoría, ejecuta únicamente la línea de `07_auditoria.sql`. La última línea ejecuta pruebas de permisos opcionales y produce errores intencionales.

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

### Respaldo con Bash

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

Para instalar el proyecto sigue la [guía de ejecución](#ejecución-desde-cero). El código de la interfaz está en [api/public](api/public/). La colección de peticiones está en [api/pruebas.http](api/pruebas.http) y la evidencia de la entrega de S26 en [docs-S26](docs-S26/). Las pruebas que crean o modifican registros requieren una base de práctica separada.

### Cuentas de prueba

La carga de lectores crea las cuentas de lector y [datos-api.sql](postgres/scripts/datos-api.sql) crea las de personal. Son credenciales exclusivas de la demostración local.
Todas las contraseñas se guardan como hash bcrypt.

| Usuario | Contraseña | Perfil |
|---|---|---|
| `marta` | `biblioteca2026` | bibliotecario |
| `jorge` | `biblioteca2026` | administrador |
| `lucia` | `biblioteca2026` | auditor |
| `1000000001` (Mariana) | `1000000001` | lector al día |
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
