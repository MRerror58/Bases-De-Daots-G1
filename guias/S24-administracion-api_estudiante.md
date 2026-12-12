# S24. Administración de la base de datos y API REST: roles, permisos, inyección SQL y la base detrás de una API

**Módulo 7, semana 12, sesión 24 · Magistral (consumo asíncrono + espacio breve de preguntas)**

> **Versión corta 2026.** En el calendario completo este contenido ocupa dos magistrales (administración de BD; diseño de una API REST). Este semestre va en un solo paquete, grabado en **dos videos**: el video 1 cubre las secciones 1 a 4 (roles, permisos, contraseñas y respaldos) y el video 2 las secciones 5 a 12 (del primer programa en Node.js, con la inyección SQL, hasta la API).

## Objetivos de la sesión

Al terminar, cada estudiante debe poder:

- Crear roles en PostgreSQL, distinguir un rol con `LOGIN` de un rol de grupo, y explicar por qué una aplicación no debe conectarse con un superusuario.
- Dar y quitar privilegios con `GRANT` y `REVOKE` sobre bases, esquemas, tablas, columnas, vistas y rutinas, siguiendo el principio de mínimo privilegio.
- Usar vistas, permisos por columna y procedimientos `SECURITY DEFINER` para que cada perfil vea y haga exactamente lo que necesita.
- Explicar la diferencia entre guardar una contraseña con hash y cifrarla, y sacar y restaurar un respaldo con `pg_dump` y `pg_restore`.
- Escribir un programa en Node.js que se conecta a PostgreSQL con un rol y ejecuta una consulta que recibe un dato de afuera.
- Explicar qué es la inyección SQL, reproducirla contra un programa vulnerable y corregirlo con consultas parametrizadas.
- Describir la arquitectura GUI → API → base de datos y diseñar los endpoints REST de un recurso: URL, verbo HTTP, código de respuesta.
- Leer el código de una ruta de Express que consulta PostgreSQL con `pg`, y traducir los errores de la base a códigos HTTP.

## Guía de lectura

### 1. Quién se conecta a la base

Desde S4, todo el curso se ha conectado a PostgreSQL con el usuario `curso`. Ese usuario es **superusuario**: puede leer y cambiar cualquier tabla, crear y borrar bases, saltarse cualquier permiso. Para aprender fue cómodo. Para una aplicación es un riesgo: si la API del proyecto se conecta como `curso`, un solo error en una ruta (o un atacante que encuentre una inyección SQL, sección 5) puede hacer **cualquier cosa** con los datos.

El documento del proyecto lo pide explícitamente (sección 6.2): cada perfil de la aplicación (lector, bibliotecario, administrador, auditor) se respalda en un **rol de PostgreSQL** propio, con los privilegios justos, y ninguno es superusuario.

Esto es parte de lo que se llama **administración de bases de datos**: decidir quién entra y qué puede hacer, sacar respaldos y saber restaurarlos, vigilar el rendimiento (S20) y aplicar actualizaciones. En este módulo se ven las dos primeras.

La segunda mitad de la sesión responde a la otra pregunta del proyecto: **cómo llega la GUI a los datos**. Empieza por lo más simple, un programa en Node.js que busca un libro por ISBN, y con él se ve en vivo el ataque más común contra una base de datos: la inyección SQL. El mismo programa, puesto detrás de HTTP, es una API de una sola ruta; de ahí se pasa a la API REST del proyecto: un programa intermedio que recibe peticiones HTTP, consulta la base con el rol adecuado y devuelve JSON.

### 2. El script de la sesión

El script [`S24-biblioteca-segura.sql`](S24-biblioteca-segura.sql) crea el esquema `segura`: la biblioteca de S21 con sus reglas ya programadas y lo que falta para el login.

```bash
# desde entorno-docker/, con el archivo copiado en postgres/scripts/
docker compose exec postgres psql -U curso -d curso -f /scripts/S24-biblioteca-segura.sql
docker compose exec postgres psql -U curso -d curso
```

```
libro      (isbn PK, titulo, autor, categoria, activo)
ejemplar   (id_ejemplar PK, isbn FK → libro)
lector     (documento PK, nombres, apellidos, correo UNIQUE, telefono, activo)
prestamo   (id PK, id_ejemplar FK, documento FK, fecha_prestamo, fecha_esperada, fecha_devolucion)
cuenta     (id PK, usuario UNIQUE, hash, perfil, documento FK → lector, activa)

funciones:       prestamos_abiertos, en_mora, prestamos_de, cuenta_para_login
procedimientos:  registrar_prestamo, registrar_devolucion
vistas:          catalogo, top_libros, lectores_que_mas_leen, morosos, avisos_mora
```

Los datos son los de S21: Juan David tiene 3 préstamos abiertos y Camila uno vencido. Lo nuevo es la tabla `cuenta`, con cinco cuentas de la aplicación: `valentina` y `camila` (lectoras), `marta` (bibliotecaria), `jorge` (administrador) y `lucia` (auditora). Todas tienen la contraseña de prueba `biblioteca2026`, guardada **con hash** (sección 4.1). Las vistas son los cuatro reportes del proyecto (sección 3.1 del documento) y el catálogo con disponibilidad.

El script **no crea roles**: se construyen en la sección 3. El resultado completo está en [`S24-roles-biblioteca.sql`](S24-roles-biblioteca.sql), que es también la base de la API de ejemplo de S26. Para la sección 5 hay que haber corrido los dos scripts.

La carpeta [`S24-primer-programa/`](S24-primer-programa/) tiene los programas en Node.js de la sección 5.

### 3. Usuarios, roles y permisos

#### 3.1 Roles

En PostgreSQL todo es un **rol**. Un rol que puede iniciar sesión (`LOGIN`) es lo que en otros motores se llama "usuario"; uno sin `LOGIN` sirve para agrupar permisos (sección 3.7).

```sql
CREATE ROLE s24_auditor LOGIN PASSWORD 'auditor2026';

SELECT rolname, rolsuper, rolcanlogin FROM pg_roles
WHERE  rolname IN ('curso', 's24_auditor');
```

```
   rolname   | rolsuper | rolcanlogin
-------------+----------+-------------
 curso       | t        | t
 s24_auditor | f        | t
```

En `psql`, `\du` lista los roles. Tres cosas que conviene tener claras:

- **Los roles son del servidor, no de una base.** El mismo `s24_auditor` existe en todas las bases del servidor (`curso`, y cualquier otra). Por eso el script del esquema no los borra al recrearse, y por eso los de este curso llevan el prefijo de la sesión: para no chocar con los del proyecto.
- **Un superusuario se salta todos los permisos.** Nada de lo que sigue aplica a `curso`. Por eso las pruebas de permisos se hacen con los otros roles.
- **Un rol recién creado no puede hacer casi nada.** No es dueño de ningún objeto y no tiene privilegios, salvo los que PostgreSQL da por defecto a `PUBLIC` (todos los roles): conectarse a las bases y ejecutar funciones (sección 3.6).

#### 3.2 Privilegios

Cada objeto tiene un **dueño** (el rol que lo creó; aquí, `curso`), que puede hacer todo con él. Los demás roles necesitan un **privilegio** concedido con `GRANT` y retirado con `REVOKE`:

| Objeto | Privilegios más usados | Qué permiten |
|---|---|---|
| Base de datos | `CONNECT` | Conectarse a ella |
| Esquema | `USAGE` | Ver y usar los objetos de adentro (si además se tiene privilegio sobre el objeto) |
| | `CREATE` | Crear objetos en el esquema |
| Tabla o vista | `SELECT`, `INSERT`, `UPDATE`, `DELETE` | Leer, agregar, modificar, borrar filas |
| | `TRUNCATE`, `REFERENCES`, `TRIGGER` | Vaciar la tabla, crear FK hacia ella, crearle triggers |
| Columna | `SELECT`, `INSERT`, `UPDATE` (de esa columna) | Lo mismo, solo sobre las columnas nombradas |
| Función o procedimiento | `EXECUTE` | Llamarla |

```sql
GRANT  privilegios ON objeto TO   rol;
REVOKE privilegios ON objeto FROM rol;
```

Es el sublenguaje que el modelo de S1 llamaba **DCL** (lenguaje de control de datos), al lado del DDL y el DML.

#### 3.3 Las tres puertas

Para que un rol lea una tabla tiene que pasar **tres puertas**: `CONNECT` a la base, `USAGE` en el esquema y `SELECT` en la tabla. La primera está abierta por defecto (`PUBLIC` tiene `CONNECT`). Las otras dos, no. Paso a paso, con la vista `morosos` (desde `psql` como `curso`; `SET ROLE` permite actuar como otro rol sin cambiar de conexión, y `RESET ROLE` vuelve):

```sql
SET search_path TO segura;
SET ROLE s24_auditor;
SELECT * FROM morosos;
-- ERROR:  relation "morosos" does not exist
SELECT * FROM segura.morosos;
-- ERROR:  permission denied for schema segura
RESET ROLE;
```

Sin `USAGE`, el esquema es invisible: buscando por `search_path` la vista "no existe", y nombrándola completa el error dice la verdad. Se abre la segunda puerta:

```sql
GRANT USAGE ON SCHEMA segura TO s24_auditor;

SET ROLE s24_auditor;
SELECT * FROM morosos;
-- ERROR:  permission denied for view morosos
RESET ROLE;

GRANT SELECT ON morosos TO s24_auditor;

SET ROLE s24_auditor;
SELECT * FROM morosos;          -- Camila
SELECT * FROM lector;           -- ERROR:  permission denied for table lector
RESET ROLE;
```

`\dp morosos` muestra los privilegios de la vista: `s24_auditor=r/curso` significa que `s24_auditor` tiene `r` (`SELECT`, *read*) concedido por `curso`.

#### 3.4 Mínimo privilegio

El **principio de mínimo privilegio**: cada rol recibe exactamente lo que necesita para su función, y nada más. Si un rol se ve comprometido (alguien obtiene su contraseña, o la API tiene un error), el daño queda limitado a lo que ese rol podía hacer.

La tabla de perfiles del proyecto (documento, sección 4) ya está escrita en esos términos. Traducida a privilegios sobre el esquema `segura`:

| Rol | Puede | No puede |
|---|---|---|
| `s24_lector` | `SELECT` en `catalogo`; `EXECUTE` en `prestamos_de` | Leer tablas, ver otros lectores, prestar |
| `s24_bibliotecario` | `SELECT`, `INSERT`, `UPDATE` en `libro`, `ejemplar`, `lector`; `SELECT` en `prestamo`; `EXECUTE` en los procedimientos | `DELETE` (la baja es inactivar), `INSERT`/`UPDATE` directo en `prestamo`, ver `cuenta` o los reportes |
| `s24_administrador` | Leer `cuenta` **sin la columna `hash`**; crear cuentas y desactivarlas | Tocar libros, préstamos o reportes |
| `s24_auditor` | `SELECT` en las cuatro vistas de reportes | Modificar cualquier cosa; leer tablas |
| `s24_autenticador` | `EXECUTE` en `cuenta_para_login` | Todo lo demás |

El quinto rol no es un perfil: es el que usa la API para **verificar el login**, antes de saber quién es la persona (sección 9). Las secciones siguientes muestran las tres herramientas que hacen posible esta tabla.

Para seguirlas en `psql` hacen falta los otros cuatro roles, cada uno con la segunda puerta abierta (el auditor ya la tiene desde 3.3). Sin `USAGE`, todo lo que sigue falla con `relation … does not exist` o `permission denied for schema segura`, aunque los `GRANT` sobre las tablas estén bien:

```sql
CREATE ROLE s24_lector        LOGIN PASSWORD 'lector2026';
CREATE ROLE s24_bibliotecario LOGIN PASSWORD 'bibliotecario2026';
CREATE ROLE s24_administrador LOGIN PASSWORD 'admin2026';
CREATE ROLE s24_autenticador  LOGIN PASSWORD 'login2026';

GRANT USAGE ON SCHEMA segura
      TO s24_lector, s24_bibliotecario, s24_administrador, s24_autenticador;
```

Si ya se corrió `S24-roles-biblioteca.sql`, los roles existen con todos sus permisos y los `CREATE ROLE` de esta sección fallan con `role … already exists`. Para recorrerla desde cero, primero se borran: `DROP OWNED BY s24_lector, s24_bibliotecario, s24_administrador, s24_auditor, s24_autenticador;` y después `DROP ROLE` de los cinco.

#### 3.5 Vistas y permisos por columna

**Una vista es una ventana.** Cuando un rol consulta una vista, PostgreSQL revisa que el rol tenga `SELECT` sobre la **vista**, y accede a las tablas de abajo con los permisos del **dueño** de la vista. Por eso el auditor puede leer `morosos` sin tener permiso sobre `lector` ni `prestamo`, y por eso solo ve las columnas que la vista muestra: los correos de los lectores en mora, no los de todos. Es la forma más simple de dar "acceso a un reporte" sin dar acceso a los datos.

**Permisos por columna.** El administrador debe poder listar las cuentas y crear nuevas, pero no tiene por qué leer los hashes de las contraseñas:

```sql
GRANT SELECT (id, usuario, perfil, documento, activa) ON cuenta TO s24_administrador;
GRANT INSERT (usuario, hash, perfil, documento)       ON cuenta TO s24_administrador;
GRANT UPDATE (hash, activa)                           ON cuenta TO s24_administrador;
```

```sql
SET ROLE s24_administrador;
SELECT id, usuario, perfil, activa FROM cuenta;    -- pasa
SELECT * FROM cuenta;                              -- ERROR:  permission denied for table cuenta
RESET ROLE;
```

El `SELECT *` falla porque pide también `hash`. El administrador puede **escribir** un hash nuevo (cambiar una contraseña) pero no **leer** los existentes.

#### 3.6 Procedimientos como única puerta: `SECURITY DEFINER`

El bibliotecario registra préstamos. Si tuviera `INSERT` sobre `prestamo`, podría saltarse las reglas del procedimiento `registrar_prestamo` (en mora, máximo 3) con un `INSERT` directo; es el problema que en S21 resolvió un trigger. Con permisos hay otra salida: **no darle `INSERT`**, y darle solo `EXECUTE` sobre el procedimiento. Pero un procedimiento normal corre con los permisos de quien lo llama, y fallaría al insertar.

`SECURITY DEFINER` cambia eso: el procedimiento corre con los permisos de su **dueño**.

```sql
ALTER PROCEDURE registrar_prestamo(varchar, integer, integer)
    SECURITY DEFINER SET search_path = segura, pg_temp;
REVOKE EXECUTE ON ALL ROUTINES IN SCHEMA segura FROM PUBLIC;
GRANT  EXECUTE ON PROCEDURE registrar_prestamo(varchar, integer, integer) TO s24_bibliotecario;
```

```sql
SET ROLE s24_bibliotecario;
INSERT INTO prestamo (id_ejemplar, documento, fecha_esperada)
VALUES (10, '1000000005', CURRENT_DATE + 14);
-- ERROR:  permission denied for table prestamo
CALL registrar_prestamo('1000000005', 10);
-- ERROR:  El lector 1000000005 tiene préstamos en mora
CALL registrar_prestamo('1000000003', 10);
--  p_id
-- ------
--     9
RESET ROLE;
```

El procedimiento queda como **la única puerta** a la tabla: las reglas no se pueden saltar porque no hay otra forma de escribir. Tres cuidados que no son opcionales:

- **`SET search_path`** en la definición. Sin él, un rol con permiso de crear objetos podría poner una tabla o función con el mismo nombre en otro esquema y hacer que el procedimiento, que corre con permisos de dueño, la use.
- **`REVOKE EXECUTE … FROM PUBLIC`.** Toda función o procedimiento nuevo es ejecutable por `PUBLIC` (todos los roles). Con uno normal no importa mucho, porque adentro se chequean los permisos de quien llama; con uno `SECURITY DEFINER`, sería una puerta abierta para cualquiera.
- **El dueño.** Aquí el dueño es `curso`, superusuario, así que el procedimiento puede hacer cualquier cosa. En un servidor real se crea un rol dueño sin superusuario, que solo tiene permisos sobre el esquema.

`prestamos_de` (el historial del lector) y `cuenta_para_login` también son `SECURITY DEFINER`: dejan ver una parte controlada de una tabla (los préstamos de un documento; el hash de una cuenta) sin dar `SELECT` sobre la tabla.

**Y los triggers?** Una función de trigger corre con los permisos del rol que hizo el `INSERT`, `UPDATE` o `DELETE`. Si el trigger actualiza otra tabla, ese rol necesita permiso sobre ella, salvo que la función del trigger sea `SECURITY DEFINER`. Se prueba en S25.

#### 3.7 Roles de grupo

Si la biblioteca tiene tres auditores, darle los mismos `GRANT` a cada uno es repetir trabajo y arriesgar diferencias. Se crea un rol **sin `LOGIN`** con los permisos, y las personas se hacen miembros:

```sql
CREATE ROLE auditores NOLOGIN;
GRANT SELECT ON top_libros, morosos TO auditores;

CREATE ROLE ana   LOGIN PASSWORD '…' IN ROLE auditores;
CREATE ROLE pedro LOGIN PASSWORD '…';
GRANT auditores TO pedro;              -- lo mismo, después de creado
REVOKE auditores FROM pedro;           -- deja de ser auditor
```

Los miembros heredan los privilegios del grupo (por defecto los roles se crean con `INHERIT`). Para el proyecto basta con un rol por perfil; el grupo es la forma de escalarlo.

Un detalle práctico: un `GRANT … ON ALL TABLES IN SCHEMA` cubre las tablas que existen **hoy**. Para que las tablas futuras nazcan con permisos se usa `ALTER DEFAULT PRIVILEGES IN SCHEMA segura GRANT SELECT ON TABLES TO auditores;`. En el proyecto es más claro dar los permisos tabla por tabla, al final del script, después de crear todo.

#### 3.8 Probar los permisos

Los permisos se prueban igual que los triggers en S22: con una batería de casos que **deben pasar** y casos que **deben fallar**. Dos formas:

- `SET ROLE rol;` … `RESET ROLE;` desde una sesión de `curso`. Rápido para iterar.
- Conectarse de verdad con el rol: `psql -U s24_auditor -d curso` (dentro del contenedor no pide contraseña, porque el entorno del curso confía en las conexiones locales), o desde Node.js, que es la prueba que importa (S25).

Para ver qué tiene cada rol: `\dp tabla` en `psql`, o la vista del catálogo `information_schema.role_table_grants` (tablas y vistas) y `information_schema.column_privileges` (columnas). El final de `S24-roles-biblioteca.sql` trae esa consulta.

#### 3.9 Una mención: seguridad por filas

Los permisos de esta sección son por tabla y por columna, no por **fila**: un `GRANT SELECT` sobre `prestamo` deja ver los préstamos de todos los lectores. PostgreSQL tiene **seguridad a nivel de fila** (*row-level security*, `CREATE POLICY`) para filtrar filas según quién consulta. No es requisito del proyecto: con una aplicación que se conecta con un rol por perfil, lo usual es que la API filtre por el lector que inició sesión (sección 9) y que la base lo respalde con una función como `prestamos_de`.

### 4. Contraseñas y respaldos

#### 4.1 Hash no es cifrado

La tabla `cuenta` no guarda contraseñas: guarda un **hash**. Una función de hash convierte un texto en otro de longitud fija, y es **de un solo sentido**: no hay forma de volver del hash a la contraseña. Para verificar un login se calcula el hash de lo que la persona escribió y se compara con el guardado. **Cifrar**, en cambio, es reversible por diseño: quien tiene la clave recupera el original. Para contraseñas no se quiere eso: ni el administrador de la base debe poder leerlas.

No sirve cualquier hash. Para contraseñas se usa uno **lento y con *salt***, como **bcrypt**:

```
$2b$10$oln5Mx5EapCZh5zPj663gelRihdpu/JZho74RG0ulGnk7kP.cYtEO
 │   │  └ salt (22 caracteres) y hash, juntos
 │   └ costo: 2^10 rondas
 └ versión del algoritmo
```

- El **salt** es un valor aleatorio distinto para cada contraseña, guardado dentro del hash. Hace que dos personas con la misma contraseña tengan hashes distintos, y que un atacante no pueda usar tablas precalculadas. (En el script las cinco cuentas comparten hash porque comparten contraseña y salt: es un ejemplo. Una cuenta creada por la API tiene su propio salt.)
- El **costo** hace que calcular un hash tome decenas de milisegundos. Para un login no se nota; para quien prueba millones de contraseñas contra un hash robado, sí.

El hash se calcula en la API (en Node.js, con la librería `bcryptjs`), y a la base solo llega el hash. PostgreSQL hace lo mismo con las contraseñas de sus roles: `pg_authid` las guarda como hash SCRAM-SHA-256, no en claro.

#### 4.2 Respaldo y restauración

Un **respaldo** (*backup*) que nunca se ha restaurado no es un respaldo: es una esperanza. PostgreSQL trae dos herramientas:

- **`pg_dump`** saca una copia lógica de **una base** (o de un esquema, con `-n`): las sentencias para recrear las tablas, los datos, las funciones, los triggers y los `GRANT`. En formato texto (`.sql`, se lee y se corre con `psql`) o en formato propio (`-Fc`, comprimido, se restaura con `pg_restore` y permite elegir qué restaurar).
- **`pg_restore`** restaura un respaldo en formato propio en una base existente.

```bash
# desde entorno-docker/: el respaldo queda en la carpeta actual del equipo
docker compose exec -T postgres pg_dump -U curso -d curso -n segura -Fc > segura.dump
docker compose exec -T postgres psql -U curso -d curso -c "DROP SCHEMA segura CASCADE;"
docker compose exec -T postgres pg_restore -U curso -d curso < segura.dump
```

Lo que **no** trae un `pg_dump`: los **roles**, porque son del servidor, no de la base. Si el respaldo se restaura en otro servidor, los `GRANT` fallan si los roles no existen. Los roles se respaldan aparte con `pg_dumpall --roles-only` (o, como en el proyecto, con el script que los crea). Se practica en S25.

### 5. Un primer programa: Node.js contra PostgreSQL

Hasta ahora toda consulta se ha escrito a mano en `psql` o en pgAdmin. Una aplicación hace lo mismo desde un programa: abre una conexión, envía el texto de una consulta y recibe las filas. Esta sección lo hace con el programa más simple posible, buscar un libro por su ISBN, y con él muestra tres cosas: cómo se conecta Node.js a PostgreSQL, qué es la inyección SQL y por qué la siguiente parte de la sesión (la API) se construye como se construye.

#### 5.1 Preparar y correr el programa

Los programas están en [`S24-primer-programa/`](S24-primer-programa/). Desde `entorno-docker/`, con la base de la sección 2 cargada (los dos scripts):

```bash
# copiar el CONTENIDO de S24-primer-programa/ en node/proyecto/
docker compose up -d node
docker compose restart node                  # hace npm install (pg y express)
docker compose exec node node buscar-inseguro.js 9780000000007
```

```
Conectado como: curso
SQL que se envía: SELECT isbn, titulo, autor, disponibles FROM catalogo WHERE isbn = '9780000000007'

┌─────────┬─────────────────┬─────────────┬─────────────────────┬─────────────┐
│ (index) │ isbn            │ titulo      │ autor               │ disponibles │
├─────────┼─────────────────┼─────────────┼─────────────────────┼─────────────┤
│ 0       │ '9780000000007' │ 'Ficciones' │ 'Jorge Luis Borges' │ 1           │
└─────────┴─────────────────┴─────────────┴─────────────────────┴─────────────┘
```

El `package.json` no tiene script `start`, así que el contenedor queda esperando y los programas se corren a mano, cuantas veces se quiera, con `docker compose exec node node <archivo> …`.

#### 5.2 Conectarse y consultar

La librería **`pg`** (*node-postgres*) es el driver de PostgreSQL para Node.js. El archivo `conexion.js` abre una conexión con el rol que se le pida:

```js
import pg from 'pg';

const db = new pg.Client({
  user: 'curso',                       // el rol con el que se entra
  password: 'curso',
  options: '-c search_path=segura',    // como SET search_path en psql
});
await db.connect();
```

El servidor, el puerto y la base no se escriben: `pg` los toma de las variables de entorno del contenedor (`PGHOST=postgres`, `PGPORT`, `PGDATABASE`). Dentro del entorno Docker la base no está en `localhost` sino en el servicio `postgres`.

`buscar-inseguro.js` recibe el ISBN como argumento del programa (`process.argv[2]`), arma la consulta y la envía:

```js
const isbn = process.argv[2];
const sql = `SELECT isbn, titulo, autor, disponibles FROM catalogo WHERE isbn = '${isbn}'`;
const resultado = await db.query(sql);
console.table(resultado.rows);
```

`query` devuelve un objeto con `rows` (un arreglo de objetos, uno por fila, con los nombres de las columnas como propiedades) y `rowCount`. Eso es todo lo que hace falta para usar una base desde un programa: el SQL es el mismo de siempre, solo que viaja como texto desde JavaScript.

El programa tiene dos problemas, y los dos son comunes en código real: se conecta como `curso`, el superusuario, y **pega** el ISBN dentro del texto del SQL.

#### 5.3 Inyección SQL: jugar con el programa

Si el ISBN se pega al texto, quien escribe el "ISBN" está escribiendo SQL. La comilla de apertura ya está en el programa; basta con cerrarla. Con `' OR true --` como ISBN:

```bash
docker compose exec node node buscar-inseguro.js "' OR true --"
```

```
SQL que se envía: SELECT isbn, titulo, autor, disponibles FROM catalogo WHERE isbn = '' OR true --'
```

La comilla cierra el texto vacío, `OR true` hace verdadera la condición para todas las filas y `--` convierte en comentario la comilla que sobraba. El programa muestra **los seis libros**. Aquí parece inofensivo; en un login armado igual (`WHERE usuario = '${u}' AND clave_hash = '${h}'`), con `admin' --` como usuario se entra sin contraseña.

Peor: se puede terminar la consulta con `;` y escribir otra.

```bash
docker compose exec node node buscar-inseguro.js "'; UPDATE libro SET titulo = 'HACKEADO' --"
```

```
Conectado como: curso
SQL que se envía: SELECT isbn, titulo, autor, disponibles FROM catalogo WHERE isbn = ''; UPDATE libro SET titulo = 'HACKEADO' --'

SELECT: ningún libro
UPDATE: 6 fila(s)
```

Son **dos sentencias**, y `pg` ejecuta las dos: cuando una consulta se envía sin parámetros, PostgreSQL acepta varias sentencias separadas por `;` en el mismo texto. Los seis títulos quedan en `HACKEADO`. Como el programa entra como superusuario, el mismo truco puede borrar el esquema completo (`'; DROP SCHEMA segura CASCADE --`). Para reparar el daño se corren otra vez los dos scripts de la sección 2.

Ahora con un rol de la sección 3 (el segundo argumento del programa elige el rol: `lector` o `bibliotecario`):

```bash
docker compose exec node node buscar-inseguro.js "'; UPDATE libro SET titulo = 'HACKEADO' --" lector
# Error de PostgreSQL [42501]: permission denied for table libro
docker compose exec node node buscar-inseguro.js "' OR true --" lector
# … los seis libros
docker compose exec node node buscar-inseguro.js "'; UPDATE libro SET titulo = 'HACKEADO' --" bibliotecario
# UPDATE: 6 fila(s)
```

El **mínimo privilegio** detuvo el `UPDATE` del lector, pero no el `OR true`: todo lo que el rol **sí** puede leer queda expuesto. Y con el bibliotecario, que sí puede modificar libros, el ataque vuelve a funcionar. Los permisos limitan el daño; no arreglan el programa.

#### 5.4 La defensa: consultas parametrizadas

La regla es una sola: **los datos que vienen de afuera nunca se pegan al texto del SQL**. Se escribe un marcador (`$1`, `$2`, …) y los valores van aparte, en un arreglo. Es lo que hace `buscar.js`:

```js
const sql = 'SELECT isbn, titulo, autor, disponibles FROM catalogo WHERE isbn = $1';
const { rows } = await db.query(sql, [isbn]);
```

```bash
docker compose exec node node buscar.js 9780000000007                         # Ficciones
docker compose exec node node buscar.js "' OR true --"                        # No hay ningún libro con ese ISBN.
docker compose exec node node buscar.js "'; UPDATE libro SET titulo = 'HACKEADO' --" bibliotecario
# No hay ningún libro con ese ISBN.
```

El driver envía el texto de la consulta y los valores **por separado**, y PostgreSQL trata `$1` siempre como un valor, nunca como código: busca un libro cuyo ISBN sea, literalmente, `' OR true --`, y no lo hay. Con parámetros, además, el servidor acepta una sola sentencia, así que el truco del `;` ni siquiera se puede intentar. Es la misma idea de los parámetros de una función o un procedimiento (S21): `registrar_prestamo(p_documento, …)` nunca ejecuta lo que venga en `p_documento`.

Tres complementos:

- **Los nombres no se parametrizan.** `$1` sirve para valores, no para nombres de tabla o columna. Si el nombre depende de quien usa el programa (por ejemplo, qué reporte pide), se elige de una **lista blanca** en el código: `{ morosos: 'morosos', 'top-libros': 'top_libros' }[nombre]`.
- **En PL/pgSQL** pasa lo mismo con el SQL dinámico (`EXECUTE texto`): se arma con `format('… %I …', nombre)` para identificadores y `%L` o `EXECUTE … USING` para valores, nunca concatenando con `||`. `format('SELECT * FROM %I WHERE titulo = %L', 'libro', 'O''Brien; DROP TABLE libro')` produce un texto inofensivo, con las comillas escapadas.
- **El mínimo privilegio sigue siendo la segunda barrera**, como se vio en 5.3: no reemplaza a los parámetros, pero limita el daño de un error que se escape. Por eso el programa correcto, además de usar `$1`, entra como `s24_lector` y no como `curso`.

Tampoco se le muestra a quien usa el programa el texto completo de un error interno: le da pistas sobre las tablas. Una API registra el detalle en su consola y responde un mensaje genérico (sección 8.4).

#### 5.5 Del programa a una API

`buscar.js` recibe el ISBN por la línea de comandos, así que solo lo puede usar quien entra al contenedor. Para que lo use una página web, el mismo código se pone detrás de **HTTP**: un servidor que escucha peticiones, toma el ISBN de la URL y responde las filas en JSON. Es `servidor.js`, con la librería **Express**:

```js
const pool = new pg.Pool({ user: 's24_lector', password: 'lector2026',
                           options: '-c search_path=segura' });
const app = express();

app.get('/libros/:isbn', async (req, res) => {
  const { rows } = await pool.query(
    'SELECT isbn, titulo, autor, disponibles FROM catalogo WHERE isbn = $1',
    [req.params.isbn]);                         // el ISBN sale de la URL
  if (rows.length === 0) {
    return res.status(404).json({ error: 'No hay ningún libro con ese ISBN' });
  }
  res.json(rows[0]);
});

app.listen(3000);
```

```bash
docker compose exec node node servidor.js     # Ctrl+C para detenerlo
```

En el navegador, `http://localhost:3000/libros/9780000000007` muestra:

```json
{"isbn":"9780000000007","titulo":"Ficciones","autor":"Jorge Luis Borges","disponibles":1}
```

y `http://localhost:3000/libros/9780000000099` responde `404` con el mensaje de error. Eso ya es una **API**: un programa que recibe peticiones HTTP, consulta la base con un rol de pocos privilegios y responde JSON. Tres diferencias con el programa de consola:

- **Un pool en vez de un cliente.** Un servidor atiende muchas peticiones, y abrir una conexión por cada una es lento (autenticación, un proceso nuevo en el servidor). Un `Pool` mantiene varias conexiones abiertas y las presta.
- **El dato llega en la URL** (`req.params.isbn`) y no en la línea de comandos, y lo puede mandar **cualquiera** que llegue al servidor, no solo quien está en el contenedor. Por eso aquí los parámetros `$1` no son opcionales.
- **La respuesta es JSON con un código de estado** (`200`, `404`), no una tabla en la consola: la va a leer otro programa.

Todo lo que sigue en la sesión es esta misma idea, crecida: más rutas, un rol por perfil y login.

### 6. La base detrás de una API

#### 6.1 Por qué la GUI no se conecta a la base

El servidor de la sección 5.5 queda entre el navegador y la base. ¿Por qué no dejar que la página web se conecte directo a PostgreSQL? La GUI del proyecto corre en el navegador. Si se conectara directo a la base, la contraseña del rol tendría que estar en el código JavaScript que el navegador descarga, a la vista de cualquiera, y cualquiera podría usarla con `psql` para hacer todo lo que ese rol permite. Además, cada cambio de esquema rompería la GUI.

Por eso las aplicaciones se construyen en **capas**:

```
GUI (navegador)  ──HTTP + JSON──▶  API (Node.js, Express)  ──SQL──▶  PostgreSQL
   lo que se ve                     reglas de acceso,                 datos, restricciones,
                                    traducción a SQL                  procedimientos, triggers
```

- La **GUI** solo conoce URLs y JSON. No sabe que hay una base.
- La **API** es la única que tiene las credenciales de la base. Recibe peticiones, verifica quién las hace, ejecuta SQL con el rol correspondiente y responde.
- La **base** sigue siendo la última defensa: restricciones, triggers y permisos (M6 y sección 3) se cumplen aunque la API se equivoque.

Es lo que en el programa original del curso era "programas con consultas embebidas": hoy el programa que embebe las consultas es la API.

#### 6.2 HTTP en una página

Una petición HTTP tiene un **método** (verbo), una **URL**, encabezados y, a veces, un cuerpo. La respuesta trae un **código de estado**, encabezados y un cuerpo.

```http
POST /prestamos HTTP/1.1
Host: localhost:3000
Authorization: Bearer 3f9a…
Content-Type: application/json

{"documento": "1000000003", "id_ejemplar": 10}
```

```http
HTTP/1.1 201 Created
Location: /prestamos/9
Content-Type: application/json

{"id": 9, "id_ejemplar": 10, "documento": "1000000003",
 "fecha_prestamo": "2026-12-01", "fecha_esperada": "2026-12-15", "fecha_devolucion": null}
```

### 7. Diseñar una API REST

**REST** es un estilo de diseño, no un estándar: la API se organiza alrededor de **recursos** (las cosas del dominio), cada uno con una URL, y se opera sobre ellos con los verbos de HTTP.

#### 7.1 Recursos y URLs

- Los recursos son **sustantivos en plural**: `/libros`, `/lectores`, `/prestamos`. No verbos: no `/registrarPrestamo`.
- Un elemento se identifica por su clave: `/libros/9780000000007`, `/prestamos/9`. La clave primaria del modelo (S10) se vuelve la URL.
- Una relación se expresa anidando: `/lectores/1000000005/prestamos`.
- Los filtros van en la *query string*: `/libros?q=borges`, `/prestamos?abiertos=true`.

#### 7.2 Verbos

| Verbo | Uso | SQL típico | ¿Seguro? | ¿Idempotente? |
|---|---|---|---|---|
| `GET` | Leer | `SELECT` | Sí | Sí |
| `POST` | Crear (o ejecutar una acción) | `INSERT`, `CALL` | No | No |
| `PUT` | Reemplazar un elemento | `UPDATE` de todas las columnas | No | Sí |
| `PATCH` | Modificar parte de un elemento | `UPDATE` de algunas columnas | No | Depende |
| `DELETE` | Eliminar | `DELETE` (o inactivar) | No | Sí |

*Seguro*: no cambia nada. *Idempotente*: repetirlo deja el mismo estado que hacerlo una vez (dos `PUT` iguales dejan el libro igual; dos `POST /prestamos` crean dos préstamos). Por eso un navegador o un proxy pueden repetir un `GET` sin preguntar, pero no un `POST`.

Dos casos del proyecto que no son CRUD puro:

- **La devolución** no crea ni borra un préstamo: lo cambia, con reglas. Se modela como una acción sobre el préstamo: `POST /prestamos/9/devolucion`, que llama al procedimiento `registrar_devolucion`.
- **La baja** de un libro o un lector es inactivar, no borrar (S21, sección 3.2). Se puede exponer como `DELETE /libros/{isbn}` que por dentro hace `UPDATE … SET activo = false`, documentándolo; o como `PATCH /libros/{isbn}` con `{"activo": false}`. Lo importante es que el historial no se pierda.

#### 7.3 Códigos de estado

| Código | Significado | Cuándo en la biblioteca |
|---|---|---|
| `200 OK` | Todo bien, con cuerpo | Un `GET`, un `PUT` |
| `201 Created` | Se creó algo; `Location` dice dónde | `POST /libros`, `POST /prestamos` |
| `204 No Content` | Todo bien, sin cuerpo | Un `DELETE` |
| `400 Bad Request` | La petición está mal formada | JSON inválido, falta un dato, ISBN de 5 dígitos |
| `401 Unauthorized` | No se sabe quién es | Sin token, o login fallido |
| `403 Forbidden` | Se sabe quién es, y no puede | El auditor intenta crear un libro |
| `404 Not Found` | No existe | `GET /libros/9780000000099` |
| `409 Conflict` | Choca con lo que hay | ISBN o correo repetido |
| `422 Unprocessable Content` | Bien formada, pero viola una regla de negocio | Lector en mora, ya tiene 3 préstamos |
| `500 Internal Server Error` | Falla del servidor | Un error que nadie previó |

La familia dice de quién es el problema: `2xx` todo bien, `4xx` error del cliente (que debe cambiar la petición), `5xx` error del servidor.

#### 7.4 La API de la biblioteca

| Endpoint | Perfil | Qué hace en la base |
|---|---|---|
| `POST /login` | (cualquiera) | `cuenta_para_login` + bcrypt |
| `GET /libros?q=` | lector, bibliotecario | `SELECT` en `catalogo` |
| `GET /libros/{isbn}` | lector, bibliotecario | `SELECT` en `catalogo` |
| `POST /libros` | bibliotecario | `INSERT INTO libro` |
| `PUT /libros/{isbn}` | bibliotecario | `UPDATE libro` |
| `DELETE /libros/{isbn}` | bibliotecario | `UPDATE libro SET activo = false` |
| `GET /prestamos?abiertos=` | bibliotecario | `SELECT` en `prestamo` |
| `POST /prestamos` | bibliotecario | `CALL registrar_prestamo` |
| `POST /prestamos/{id}/devolucion` | bibliotecario | `CALL registrar_devolucion` |
| `GET /mis-prestamos` | lector | `prestamos_de(documento de la sesión)` |
| `GET /reportes/{nombre}` | auditor | `SELECT` en la vista del reporte |
| `GET /cuentas`, `POST /cuentas`, `PATCH /cuentas/{id}` | administrador | `cuenta`, por columnas |

Las primeras ocho están en la API de ejemplo de S26; el resto se construye en ese laboratorio.

### 8. Node.js y PostgreSQL

#### 8.1 El pool, con el rol correcto

El `servidor.js` de la sección 5.5 ya tenía lo esencial: un `pg.Pool` y consultas con `$1`. En la API del proyecto el pool se configura igual, con un detalle que conviene escribir explícito:

```js
import pg from 'pg';

const pool = new pg.Pool({
  user: 's24_bibliotecario',         // NUNCA "curso"
  password: process.env.DB_CLAVE_BIBLIOTECARIO,
  options: '-c search_path=segura',
});

const { rows } = await pool.query('SELECT * FROM catalogo WHERE isbn = $1', [isbn]);
```

El contenedor `node` del entorno trae `PGUSER=curso` y `PGPASSWORD=curso`: si se crea el pool sin `user`, `pg` usa ese superusuario sin avisar, que es exactamente el `Conectado como: curso` de `buscar-inseguro.js`. La API de ejemplo comprueba al arrancar que ningún perfil se conecte como superusuario.

#### 8.2 Un pool por perfil

Para que cada perfil use su propio rol, la API de ejemplo tiene **un pool por rol** y elige cuál usar según quién inició sesión:

```js
export const pools = {
  autenticador:  pool('s24_autenticador',  …),
  lector:        pool('s24_lector',        …),
  bibliotecario: pool('s24_bibliotecario', …),
  administrador: pool('s24_administrador', …),
  auditor:       pool('s24_auditor',       …),
};
```

#### 8.3 Varias sentencias juntas

Si un caso de uso necesita varias sentencias que deben pasar todas o ninguna (S21, sección 5.3), lo más simple es que sea **un procedimiento** y la API haga un solo `CALL`: el procedimiento es atómico. Si de verdad hay que hacerlo desde Node.js, se toma **una** conexión del pool y se maneja la transacción a mano:

```js
const cliente = await pool.connect();
try {
  await cliente.query('BEGIN');
  // … varias consultas con cliente.query(…) …
  await cliente.query('COMMIT');
} catch (err) {
  await cliente.query('ROLLBACK');
  throw err;
} finally {
  cliente.release();               // devolver la conexión al pool, siempre
}
```

Con `pool.query` cada consulta puede ir por una conexión distinta, y un `BEGIN` en una y un `COMMIT` en otra no forman una transacción.

#### 8.4 Errores de la base a códigos HTTP

Cuando la base rechaza algo, `pg` lanza un error con el código **SQLSTATE** de PostgreSQL en `err.code`. La API no repite las reglas que la base ya valida: traduce el error.

| SQLSTATE | Nombre | HTTP |
|---|---|---|
| `23505` | `unique_violation` | 409 |
| `23503` | `foreign_key_violation` | 409 |
| `23514`, `23502`, `22P02` | `check_violation`, `not_null_violation`, `invalid_text_representation` | 400 |
| `P0001` | `raise_exception` (un `RAISE EXCEPTION` de un procedimiento o trigger) | 422, con el mensaje del procedimiento |
| `42501` | `insufficient_privilege` | 403 |
| cualquier otro | | 500, sin detalles al cliente |

Así, el `RAISE EXCEPTION 'El lector % tiene préstamos en mora'` de S21 llega a la GUI como un `422` con ese mensaje, listo para mostrarlo. El archivo `src/errores.js` de la API de ejemplo es exactamente esta tabla.

### 9. Login y perfiles en la API

El flujo completo:

1. La GUI envía `POST /login` con usuario y contraseña.
2. La API, con el pool del **autenticador**, llama `cuenta_para_login(usuario)` y obtiene el hash y el perfil.
3. Compara con `bcrypt.compare(contraseña, hash)`. Si no coincide (o la cuenta no existe) responde `401` con el **mismo mensaje** en los dos casos, para no revelar qué usuarios existen.
4. Si coincide, genera un **token** al azar, lo guarda en memoria junto con el perfil, y lo devuelve.
5. En las peticiones siguientes, la GUI manda `Authorization: Bearer <token>`. Un *middleware* busca la sesión, responde `401` si no existe y `403` si el perfil no puede usar esa ruta, y deja listo el pool del perfil.

```js
rutas.post('/libros', requiere('bibliotecario'), async (req, res) => {
  const { rows } = await req.db.query('INSERT INTO libro … VALUES ($1, $2, $3, $4) RETURNING …', […]);
  res.status(201).json(rows[0]);
});
```

Quedan **dos capas** de control: la API decide qué perfil puede usar cada ruta, y la base decide qué puede hacer cada rol. Si una ruta se programa mal (por ejemplo, se le deja `requiere('lector')` a un `INSERT INTO libro`), la base responde `permission denied` y el error no pasa. Es lo que pide el documento del proyecto (sección 6.3): la restricción real está en la base, no solo escondida en la GUI.

**Lo que la base no sabe** es *cuál* lector está conectado: todos los lectores usan el mismo rol. Por eso `GET /mis-prestamos` toma el documento **de la sesión**, nunca de la URL ni del cuerpo; si lo tomara de la URL, un lector podría pedir los préstamos de otro cambiando un número.

El proyecto no pide JWT, OAuth ni expiración de sesiones (sección 6.3 del documento). El token en memoria se pierde si el servidor se reinicia; para el curso es suficiente.

### 10. Documentar la API con OpenAPI

**OpenAPI** es un formato estándar (JSON o YAML) para describir una API: sus rutas, parámetros, cuerpos y respuestas. A partir de ese documento, herramientas como **Scalar** o Swagger UI generan una página interactiva donde se lee la documentación y se prueban las rutas desde el navegador.

En la API de ejemplo, cada ruta lleva un comentario `@openapi` encima, y la librería `swagger-jsdoc` los junta en un solo documento:

```js
/**
 * @openapi
 * /libros/{isbn}:
 *   get:
 *     tags: [Libros]
 *     summary: Consultar un libro
 *     parameters:
 *       - $ref: '#/components/parameters/Isbn'
 *     responses:
 *       200: { description: El libro }
 *       404: { $ref: '#/components/responses/NoEncontrado' }
 */
rutasLibros.get('/libros/:isbn', requiere('lector', 'bibliotecario'), async (req, res) => { … });
```

La documentación queda al lado del código que describe, así que es más fácil mantenerla al día. El documento queda en `/openapi.json` y la página de Scalar en `/docs`.

### 11. Mirando el proyecto: el Hito 5

El Hito 5 (rúbrica de 10 puntos, documento del proyecto, sección 9) tiene cinco criterios, y cada uno corresponde a una parte de esta sesión:

| Criterio | Sección | Laboratorio |
|---|---|---|
| Roles de PostgreSQL por perfil, con privilegios mínimos | 3 | S25, parte B |
| Login con contraseñas hasheadas (bcrypt con salt) | 4.1 y 9 | S26 |
| La API cubre el CRUD principal (libros, usuarios, préstamos, devoluciones, reportes) | 5, 7 y 8 | S26 |
| Documentación OpenAPI completa y accesible | 10 | S26 |
| Toda comunicación pasa por la API | 6.1 | S26 y el Hito 6 |

Lo que ya existe del proyecto se reutiliza: los procedimientos del Hito 4 son las rutas de préstamo y devolución, las consultas del Hito 2 son las vistas de los reportes, y los triggers siguen protegiendo los datos aunque la API se equivoque.

### 12. Resumen

| Concepto | Qué es | En la sesión |
|---|---|---|
| Rol | Usuario (con `LOGIN`) o grupo (sin `LOGIN`); es del servidor | `s24_auditor`, `auditores` |
| Superusuario | Rol que se salta todos los permisos | `curso`: para administrar, no para la aplicación |
| `GRANT` / `REVOKE` | Dar y quitar privilegios (DCL) | `GRANT SELECT ON morosos TO s24_auditor` |
| Tres puertas | `CONNECT` a la base, `USAGE` en el esquema, privilegio en el objeto | El auditor y la vista `morosos` |
| Mínimo privilegio | Cada rol tiene solo lo que necesita | La tabla de la sección 3.4 |
| Vista como ventana | Se consulta con los permisos del dueño | El auditor lee reportes, no tablas |
| Permiso por columna | `GRANT SELECT (col, …)` | El administrador no ve los hashes |
| `SECURITY DEFINER` | La rutina corre con permisos de su dueño | `registrar_prestamo` como única puerta |
| Inyección SQL | Texto de afuera que se ejecuta como SQL | `buscar-inseguro.js "' OR true --"` |
| Consulta parametrizada | Los valores van aparte (`$1`) | `buscar.js` y toda consulta de la API |
| Hash con salt | Un solo sentido, distinto para contraseñas iguales | bcrypt en `cuenta.hash` |
| `pg_dump` / `pg_restore` | Respaldo lógico y restauración | Sin los roles |
| `pg.Client` / `pg.Pool` | Una conexión / un grupo de conexiones reutilizables desde Node.js | `buscar.js` / `servidor.js` |
| API REST | Recursos con URL, verbos HTTP, JSON, códigos de estado | La tabla de la sección 7.4 |
| Pool | Conexiones abiertas que se reutilizan | Un pool por perfil |
| SQLSTATE → HTTP | Traducir los errores de la base | `P0001` → 422, `23505` → 409 |
| OpenAPI | Documento estándar que describe la API | `/openapi.json` y `/docs` |

En **S25** (laboratorio) se crean los roles de las salas de estudio de S22 y los del proyecto, se prueban, se saca y restaura un respaldo y se conecta Node.js con un rol sin privilegios de más. En **S26** se completa la API de ejemplo y se construye la del proyecto (Hito 5).

## Lectura del libro

**Silberschatz, Korth, Sudarshan, *Fundamentos de Bases de Datos*, 6ª ed.**

- Capítulo 4, "SQL intermedio": sección 4.6 (autorización): privilegios, `GRANT`/`REVOKE`, roles, autorización sobre vistas.
- Capítulo 9, "Diseño y desarrollo de aplicaciones": arquitecturas de aplicación y, en especial, la sección de seguridad de las aplicaciones (inyección SQL, contraseñas, cifrado y hash).

Para la sintaxis exacta en PostgreSQL: los capítulos "Database Roles" y "Privileges" del manual, y las páginas de `GRANT`, `CREATE FUNCTION` (sección "Writing SECURITY DEFINER Functions Safely") y `pg_dump`. Para el driver: la documentación de *node-postgres* (node-postgres.com), secciones "Queries" (parámetros) y "Pooling".