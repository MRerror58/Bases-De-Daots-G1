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
