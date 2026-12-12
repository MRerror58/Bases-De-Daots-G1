# S25. Laboratorio: roles, permisos, respaldo y conexión desde Node.js

**Módulo 7, semana 13, sesión 25 · Laboratorio sincrónico (videollamada, salas por grupo de proyecto) · actividad formativa, no calificable**

> **No hay entrega ni nota de este laboratorio.** Desde M7 las actividades de clase son práctica guiada: lo único que se califica del módulo es el quiz de S24 y, del proyecto, el **Hito 5** (roles + API REST, en S26) y el **Hito 6** (integración y sustentación, S28 y S29). La parte B de hoy es, literalmente, la primera mitad del Hito 5: lo que el grupo no termine en la sesión lo tiene que terminar antes de S26.

En S24 se construyeron, con la guía al lado, los roles de la biblioteca. Hoy se hace lo mismo **sin la receta**: en la **parte A**, en parejas, se diseñan y prueban los roles de las salas de estudio de S22, se saca y restaura un respaldo y se conecta Node.js con un rol que no es superusuario. En la **parte B**, todo el grupo crea los roles del proyecto y su batería de pruebas.

## Objetivos de la sesión

Al terminar, cada estudiante debe poder:

- Traducir una tabla de perfiles ("puede / no puede") a sentencias `GRANT` sobre esquemas, tablas, columnas, vistas y rutinas.
- Usar `SECURITY DEFINER` para que un procedimiento sea la única puerta a una tabla, y explicar con qué permisos corre un trigger.
- Crear un rol de grupo y hacer miembros a dos personas.
- Probar los permisos con una batería de casos que deben pasar y casos que deben fallar.
- Sacar un respaldo de un esquema con `pg_dump`, borrarlo y restaurarlo con `pg_restore`, y explicar qué no queda en el respaldo.
- Conectar Node.js a PostgreSQL con roles sin privilegios de más y leer los errores de permisos que devuelve la base.

## Guía corta de pre-lectura (antes de la sesión)

### 1. El caso: las salas de estudio, con usuarios

Las salas de estudio de S22 van a tener una aplicación. Tres perfiles van a conectarse a la base, cada uno con su rol:

| Rol | Quién lo usa | Debe poder | No debe poder |
|---|---|---|---|
| `s25_estudiante` | La aplicación de reservas de los estudiantes | Ver las salas, sus recursos y la agenda; reservar y cancelar **solo** con los procedimientos `reservar` y `cancelar` | Insertar, modificar o borrar reservas directamente; ver los correos de los estudiantes; tocar las salas |
| `s25_coordinacion` | La coordinación de la biblioteca | Agregar y modificar salas (sin borrarlas), agregar y quitar recursos; ver estudiantes, reservas y la agenda; cambiar **solo el estado** de una reserva (marcar `cumplida` o `no_asistio`); levantar sanciones (**solo** `sancionado_hasta`); reservar y cancelar con los procedimientos | Borrar salas o reservas; cambiar el horario, la sala o el estudiante de una reserva; cambiar el correo o el nombre de un estudiante |
| `s25_auditor` | La oficina de planeación | Ver el uso de las salas (`uso_salas`), que no tiene datos de personas | Todo lo demás |

El esquema es `salas` (no `reservas`, para no pisar el trabajo de S22), con las reglas de S22 ya programadas: las restricciones, las funciones `dia`, `horas_semana` y `sala_libre`, los procedimientos `reservar` y `cancelar`, el trigger `reserva_validar` (capacidad y cruce de horarios) y el trigger `reserva_sancionar` (siete días de sanción a quien no asiste). Hay dos vistas: `agenda` (reservas con el nombre de la sala y del estudiante) y `uso_salas` (reservas, horas y ocupación por sala).

### 2. Lo que hay que tener a mano

- La guía de S24, secciones 3 (roles y permisos) y 4.2 (respaldo).
- Para la parte B: la tabla de perfiles del documento del proyecto (sección 4) y el esquema del grupo con los procedimientos y triggers del Hito 4.

**Pre-trabajo (15 min, antes de la sesión):**

1. Copiar [`S25-salas.sql`](S25-salas.sql) en `entorno-docker/postgres/scripts/` y ejecutarlo:

   ```bash
   docker compose exec postgres psql -U curso -d curso -f /scripts/S25-salas.sql
   ```

2. Crear `postgres/scripts/S25-permisos.sql`: ahí van a quedar, en orden, todas las sentencias de A1 a A3. Debe empezar borrando los roles `s25_*` si existen (copiar el bloque `DO` del inicio de `S24-roles-biblioteca.sql` y cambiar la lista de nombres), para poder correrlo cuantas veces haga falta. Si se vuelve a correr `S25-salas.sql`, se vuelve a correr también este archivo (al recrear el esquema se pierden los permisos).
3. Crear `postgres/scripts/S25-pruebas.sql` vacío: ahí va la batería de A4.

## Mecánica (2 horas)

1. **(10 min) Encuadre.** El profesor recuerda las tres puertas (S24, sección 3.3) y la diferencia entre la regla en el procedimiento, en el trigger y en el permiso.
2. **(60 min) Parte A: salas de estudio.** En parejas, en orden.
3. **(45 min) Parte B: roles del proyecto.** Todo el grupo.
4. **(5 min) Cierre.** Cada grupo revisa la lista de autoverificación. El profesor recuerda que el Hito 5 se entrega en S26.

### Parte A: salas de estudio

**A1. Roles y la primera puerta (5 min).** Crear los tres roles con `LOGIN` y una contraseña, y darles `USAGE` sobre el esquema `salas`. Quitarle a `PUBLIC` el `EXECUTE` sobre todas las rutinas del esquema. Comprobar con `\du s25*`.

**A2. Privilegios (20 min).** Escribir los `GRANT` que implementan la tabla de la sección 1, con estas pistas:

- Para que el estudiante reserve sin poder insertar, `reservar` y `cancelar` deben ser `SECURITY DEFINER`, con `SET search_path = salas, pg_temp` (S24, sección 3.6). Los parámetros de `reservar` son `(varchar, integer, timestamp, timestamp, integer)`.
- "Solo el estado" y "solo `sancionado_hasta`" son permisos **por columna**.
- La batería de A4 llama a `dia(n)` como estudiante y como coordinación: ¿qué privilegio necesita esa función, y por qué no lo tenían antes de A1?

**A3. Un rol de grupo (5 min).** La coordinación contrata dos monitores, Juan y Sofía, que solo deben ver la agenda. Crear el rol `s25_monitores` **sin `LOGIN`**, con `USAGE` en el esquema y `SELECT` en `agenda`, y los roles `s25_juan` y `s25_sofia` con `LOGIN`, miembros del grupo.

**A4. Batería de pruebas (15 min).** Copiar en `S25-pruebas.sql` y correr con `\i /scripts/S25-pruebas.sql` (o con `-f`). Comparar cada línea con el resultado esperado.

```sql
SET search_path TO salas;

-- Estudiante
SET ROLE s25_estudiante;
SELECT count(*) FROM agenda;                                                    -- pasa: 9
SELECT * FROM estudiante;                                                       -- falla: permiso
INSERT INTO reserva (id_sala, codigo, inicio, fin, asistentes)
VALUES (3, '2610005', dia(2) + time '13:00', dia(2) + time '14:00', 2);        -- falla: permiso
CALL reservar('2610005', 3, dia(2) + time '13:00', dia(2) + time '14:00', 2);  -- falla: Elena sancionada
CALL reservar('2610006', 3, dia(2) + time '13:00', dia(2) + time '14:00', 2);  -- pasa: reserva 10
CALL cancelar(10);                                                              -- pasa
CALL reservar('2610004', 2, dia(3) + time '08:00', dia(3) + time '10:00', 4);  -- pasa: reserva 11
UPDATE sala SET activa = true WHERE id_sala = 4;                                -- falla: permiso
SELECT * FROM uso_salas;                                                        -- falla: permiso
RESET ROLE;

-- Coordinación
SET ROLE s25_coordinacion;
UPDATE sala SET activa = true WHERE id_sala = 4;                                -- pasa
INSERT INTO sala_recurso VALUES (4, 'pantalla');                                -- pasa
DELETE FROM sala WHERE id_sala = 4;                                             -- falla: permiso
DELETE FROM reserva WHERE id = 9;                                               -- falla: permiso
UPDATE reserva SET inicio = inicio + interval '1 hour' WHERE id = 6;            -- falla: permiso (columna)
UPDATE reserva SET estado = 'cumplida' WHERE id = 9;                            -- pasa
UPDATE reserva SET estado = 'no_asistio' WHERE id = 7;                          -- pasa, y sanciona a Felipe
SELECT codigo, sancionado_hasta - CURRENT_DATE AS dias
FROM   estudiante WHERE sancionado_hasta IS NOT NULL;                           -- Elena 30, Felipe 7
UPDATE reserva SET estado = 'activa' WHERE id = 5;                              -- falla: la sala ya está reservada (trigger)
UPDATE estudiante SET sancionado_hasta = NULL WHERE codigo = '2610005';         -- pasa
UPDATE estudiante SET correo = 'otro@correo-ejemplo.edu.co' WHERE codigo = '2610005';  -- falla: permiso (columna)
RESET ROLE;

-- Auditor
SET ROLE s25_auditor;
SELECT * FROM uso_salas;                                                        -- pasa: 4 filas
SELECT * FROM agenda;                                                           -- falla: permiso
RESET ROLE;

-- Monitores
SET ROLE s25_juan;
SELECT count(*) FROM agenda;                                                    -- pasa (por el grupo): 11
SELECT * FROM sala;                                                             -- falla: permiso
RESET ROLE;
```

Para volver a correr la batería desde el principio: `S25-salas.sql`, luego `S25-permisos.sql`, luego `S25-pruebas.sql`.

Preguntas:

- (a) El `UPDATE … SET estado = 'no_asistio'` de la coordinación dispara `reserva_sancionar`, que hace un `UPDATE` sobre `estudiante`. ¿Con los permisos de quién corre ese `UPDATE`? ¿Qué pasaría si la coordinación no tuviera `UPDATE (sancionado_hasta)`?
- (b) Quitar a la coordinación el `EXECUTE` sobre `sala_libre` (si se lo dieron) y repetir el `UPDATE … SET estado = 'activa' WHERE id = 5`. ¿Qué error da, si la coordinación nunca llama a `sala_libre`? ¿Por qué no da ese error el `UPDATE … SET estado = 'cumplida'`? ¿Qué dos soluciones hay?
- (c) La coordinación reservó una sala con `CALL reservar(…)` y no tiene `INSERT` sobre `reserva`. ¿Por qué funcionó? ¿Y por qué el `INSERT` directo del estudiante falló aunque el trigger `reserva_validar` habría validado la reserva?

**A5. Node.js con un rol que no es superusuario (10 min).** La carpeta [`S25-conexion/`](S25-conexion/) tiene un programa que se conecta con cada uno de los tres roles y prueba seis operaciones.

```bash
# desde entorno-docker/: copiar el contenido de S25-conexion/ en node/proyecto/
docker compose up -d node
docker compose restart node                  # hace npm install de "pg"
docker compose exec node node probar-roles.js
```

Con la base recién cargada (`S25-salas.sql` y `S25-permisos.sql`, sin la batería de A4), la salida debe ser:

```
s25_estudiante (superusuario: no)
  ✔ leer la agenda: 9 fila(s)
  ✘ leer correos de estudiantes: [42501] permission denied for table estudiante
  ✘ ver el uso de las salas: [42501] permission denied for view uso_salas
  ✔ reservar por procedimiento: 0 fila(s)
  ✘ insertar una reserva directo: [42501] permission denied for table reserva
  ✘ borrar las reservas: [42501] permission denied for table reserva

s25_coordinacion (superusuario: no)
  ✔ leer la agenda: 10 fila(s)
  ✔ leer correos de estudiantes: 6 fila(s)
  ✔ ver el uso de las salas: 4 fila(s)
  ✘ reservar por procedimiento: [P0001] La sala 2 ya está reservada en ese horario
  …
```

Preguntas: (a) ¿Por qué la coordinación no puede hacer la misma reserva que acaba de hacer el estudiante? (b) Abrir `probar-roles.js`: ¿qué pasaría si en `new pg.Client({...})` se quitaran `user` y `password`? (Pista: `docker compose exec node env | grep PG`.) (c) `42501` y `P0001` son códigos SQLSTATE. ¿Qué código HTTP debería devolver una API para cada uno (S24, sección 8.4)?

**A6. Respaldo y restauración (10 min).** Desde `entorno-docker/`:

```bash
# 1. Respaldo del esquema en formato propio (queda en la carpeta actual)
docker compose exec -T postgres pg_dump -U curso -d curso -n salas -Fc > salas.dump

# 2. Ver qué tiene: una línea por objeto, incluidos los permisos (ACL)
docker compose exec -T postgres pg_restore -l < salas.dump

# 3. Simular el desastre y restaurar
docker compose exec -T postgres psql -U curso -d curso -c "DROP SCHEMA salas CASCADE;"
docker compose exec -T postgres pg_restore -U curso -d curso < salas.dump

# 4. Restaurar en otra base, para comprobar el respaldo sin tocar la original
docker compose exec -T postgres psql -U curso -d curso -c "CREATE DATABASE copia;"
docker compose exec -T postgres pg_restore -U curso -d copia < salas.dump
docker compose exec -T postgres psql -U curso -d copia -c "SELECT count(*) FROM salas.reserva;"
docker compose exec -T postgres psql -U curso -d curso -c "DROP DATABASE copia;"
```

Después del paso 3, correr otra vez la parte del auditor de la batería. Preguntas: (a) ¿Se conservaron los permisos? ¿Dónde se ve eso en la salida del paso 2? (b) Si este respaldo se restaurara en el computador de otro grupo, ¿qué fallaría y por qué? ¿Cómo se respaldan los roles? (c) Sacar también un respaldo en texto (`pg_dump … -n salas > salas.sql`, sin `-Fc`) y buscar en él `SECURITY DEFINER` y `GRANT`. ¿Qué ventaja tiene cada formato?

### Parte B: roles del proyecto (primera mitad del Hito 5)

1. **La matriz de permisos.** Antes de escribir SQL, el grupo arma una tabla como la de S24 (sección 3.4) para su propio esquema: una fila por rol (los cuatro perfiles y el del login), una columna por tabla, vista, procedimiento y función, y en cada celda el privilegio (`SELECT`, `INSERT`, `UPDATE (cols)`, `EXECUTE`, …) o nada. Decisiones que hay que tomar y anotar:
   - ¿Qué tablas escribe el bibliotecario directamente, y cuáles solo a través de un procedimiento del Hito 4 (`SECURITY DEFINER`)?
   - ¿Los cuatro reportes del Hito 2 ya son vistas? Si no, convertirlos: es lo que permite que el auditor no tenga acceso a las tablas.
   - ¿Cómo ve el lector su historial sin poder ver el de los demás?
   - ¿Cómo lee la API el hash de una cuenta en el login, sin que ningún perfil pueda leer los hashes?
   - ¿El administrador puede crear cuentas de cualquier perfil, o solo de bibliotecario?

2. **El script.** `postgres/scripts/roles.sql`, que se pueda correr varias veces (borrar los roles si existen, al estilo de `S24-roles-biblioteca.sql`), con un comentario por bloque que diga qué fila de la matriz implementa. Nombres de roles con un prefijo propio del grupo (no `s24_` ni `s25_`).

3. **La batería.** `postgres/scripts/pruebas-permisos.sql`: para cada rol, al menos dos operaciones que deben pasar y dos que deben fallar, con el resultado esperado en un comentario. Incluir al menos un trigger del Hito 4 disparado por un rol que no es `curso` (pregunta A4 (a)).

4. **Llevarlo a `postgres/init/`** cuando funcione, después del esquema, la programación y los datos (por ejemplo `05_roles.sql`), y probarlo en una base aparte como en S22. Ojo: como los roles son del servidor, el bloque que los borra tiene que ir primero.

5. **Un respaldo** del esquema del proyecto en formato propio, restaurado en una base `copia` para comprobar que sirve. El archivo `.dump` no se sube al repositorio (agregarlo al `.gitignore`); lo que se documenta en el README es el comando.

6. **Contraseñas de los roles.** En `roles.sql` van contraseñas de desarrollo, documentadas en el README como tales. En S26 la API las va a leer de variables de entorno con valores por defecto; nunca se conecta como `curso`.

## Lista de autoverificación

No se califica. Sirve para saber si el grupo está listo para S26 y para el Hito 5:

| Pieza | Listo cuando |
|---|---|
| Matriz de permisos | Hay una fila por perfil más el rol del login, y cada celda vacía es una decisión, no un olvido |
| `roles.sql` | Corre dos veces seguidas sin error; ningún rol es superusuario ni dueño de las tablas |
| Procedimientos como puerta | Las tablas que tienen reglas del Hito 4 solo se escriben con `CALL`; los procedimientos son `SECURITY DEFINER` con `search_path` fijo, y `PUBLIC` no tiene `EXECUTE` |
| Reportes | El auditor los lee como vistas y recibe `permission denied` al leer cualquier tabla |
| Hashes | Ningún perfil puede leer la columna del hash; el login la lee con una función `SECURITY DEFINER` o un rol propio |
| Batería | Todos los "debe fallar" fallan con `permission denied` (no con otro error), y todos los "debe pasar" pasan |
| `init/` | Una base vacía queda creada con roles y permisos |
| Respaldo | Se restauró en otra base y los conteos coinciden |

La solución de referencia de la parte A está en [`S25-solucion-referencia.md`](S25-solucion-referencia.md) (para el profesor; se puede publicar después de la sesión)