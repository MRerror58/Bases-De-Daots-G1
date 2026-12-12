# S25. Solución de referencia de la parte A (uso del profesor)

SQL probado en PostgreSQL 16 sobre el esquema de [`S25-salas.sql`](S25-salas.sql), recién cargado. El programa de A5 se probó con Node.js y `pg` 8.16.3. Como el laboratorio no se califica, esta solución se puede publicar en el LMS al terminar la sesión.

## A1 a A3. `S25-permisos.sql`

```sql
\set ON_ERROR_STOP on
SET search_path TO salas;

-- Borrar los roles si ya existen (DROP OWNED BY quita sus permisos en esta base)
DO $$
DECLARE
    r  text;
BEGIN
    FOREACH r IN ARRAY ARRAY['s25_estudiante', 's25_coordinacion', 's25_auditor',
                             's25_juan', 's25_sofia', 's25_monitores']
    LOOP
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
            EXECUTE format('DROP OWNED BY %I', r);
            EXECUTE format('DROP ROLE %I', r);
        END IF;
    END LOOP;
END;
$$;

-- A1. Roles y USAGE
CREATE ROLE s25_estudiante   LOGIN PASSWORD 'estudiante2026';
CREATE ROLE s25_coordinacion LOGIN PASSWORD 'coordinacion2026';
CREATE ROLE s25_auditor      LOGIN PASSWORD 'auditor2026';

GRANT USAGE ON SCHEMA salas TO s25_estudiante, s25_coordinacion, s25_auditor;
REVOKE EXECUTE ON ALL ROUTINES IN SCHEMA salas FROM PUBLIC;

-- A2. Los procedimientos, única puerta a reserva
ALTER PROCEDURE reservar(varchar, integer, timestamp, timestamp, integer)
    SECURITY DEFINER SET search_path = salas, pg_temp;
ALTER PROCEDURE cancelar(integer)
    SECURITY DEFINER SET search_path = salas, pg_temp;

-- Estudiante
GRANT SELECT ON sala, sala_recurso, agenda TO s25_estudiante;
GRANT EXECUTE ON PROCEDURE reservar(varchar, integer, timestamp, timestamp, integer),
                           cancelar(integer) TO s25_estudiante;
GRANT EXECUTE ON FUNCTION dia(integer), horas_semana(varchar, date) TO s25_estudiante;

-- Coordinación
GRANT SELECT, INSERT, UPDATE ON sala TO s25_coordinacion;
GRANT SELECT, INSERT, DELETE ON sala_recurso TO s25_coordinacion;
GRANT SELECT ON estudiante, reserva, agenda, uso_salas TO s25_coordinacion;
GRANT UPDATE (estado) ON reserva TO s25_coordinacion;
GRANT UPDATE (sancionado_hasta) ON estudiante TO s25_coordinacion;
GRANT EXECUTE ON PROCEDURE reservar(varchar, integer, timestamp, timestamp, integer),
                           cancelar(integer) TO s25_coordinacion;
GRANT EXECUTE ON FUNCTION dia(integer), sala_libre(integer, timestamp, timestamp, integer),
                          horas_semana(varchar, date) TO s25_coordinacion;

-- Auditor
GRANT SELECT ON uso_salas TO s25_auditor;

-- A3. Monitores: un grupo y dos personas
CREATE ROLE s25_monitores NOLOGIN;
GRANT USAGE ON SCHEMA salas TO s25_monitores;
GRANT SELECT ON agenda TO s25_monitores;
CREATE ROLE s25_juan  LOGIN PASSWORD 'juan2026'  IN ROLE s25_monitores;
CREATE ROLE s25_sofia LOGIN PASSWORD 'sofia2026' IN ROLE s25_monitores;
```

Notas sobre A2:

- **`dia(n)`.** Antes de A1, `dia` era ejecutable por `PUBLIC` (toda función nace así). El `REVOKE … FROM PUBLIC` de A1 se lo quitó a todos, y hay que devolvérselo a quien lo use. Es la respuesta a la pregunta de la pista.
- **Coordinación y `sala_libre`.** No hace falta para nada que la coordinación haga directamente; hace falta porque el trigger `reserva_validar` la llama cuando la coordinación pone una reserva en `activa` (pregunta A4 (b)).
- **`horas_semana` al estudiante** es opcional (para que la aplicación muestre "llevas 4 horas esta semana"); la batería no la usa.
- **`SELECT` sobre `reserva` para la coordinación** es necesario aunque solo actualice `estado`: un `UPDATE … WHERE id = 9` lee la columna `id`. Sin `SELECT`, el `UPDATE` falla con `permission denied`.
- Alternativa válida: en vez de `UPDATE (estado)` a la coordinación, un procedimiento `marcar_asistencia(p_id, p_estado)` `SECURITY DEFINER`. Es más trabajo pero permite validar que el estado nuevo tenga sentido (no marcar `no_asistio` una reserva futura).

Errores frecuentes:

- Olvidar `USAGE` en el esquema para `s25_monitores`: el grupo necesita las mismas tres puertas que un rol con `LOGIN`.
- Dar `GRANT … ON ALL TABLES IN SCHEMA salas` para ir rápido: le da a la coordinación `DELETE` y `UPDATE` de todo, y al estudiante acceso a `estudiante`. Es justo lo que el laboratorio quiere evitar.
- Hacer `SECURITY DEFINER` sin `SET search_path`: funciona en la batería, pero es la vulnerabilidad que S24 (sección 3.6) describe.
- Olvidar el `REVOKE … FROM PUBLIC`: entonces el auditor también puede `CALL reservar(…)`. La batería no lo prueba explícitamente; vale la pena preguntarlo en la puesta en común.

## A4. Batería

Con la solución de arriba, todas las líneas dan lo esperado (probado). Mensajes exactos de los "falla":

| Línea | Mensaje |
|---|---|
| Estudiante, `SELECT * FROM estudiante` | `permission denied for table estudiante` |
| Estudiante, `INSERT INTO reserva` | `permission denied for table reserva` |
| Estudiante, `CALL reservar('2610005', …)` | `El estudiante 2610005 está sancionado hasta el …` |
| Estudiante, `UPDATE sala` | `permission denied for table sala` |
| Estudiante, `SELECT * FROM uso_salas` | `permission denied for view uso_salas` |
| Coordinación, `DELETE FROM sala` | `permission denied for table sala` |
| Coordinación, `DELETE FROM reserva` y `UPDATE … SET inicio` | `permission denied for table reserva` (el permiso por columna falla con el nombre de la tabla) |
| Coordinación, `SET estado = 'activa' WHERE id = 5` | `La sala 2 ya está reservada en ese horario` (choca con la reserva 11 que hizo el estudiante) |
| Coordinación, `UPDATE estudiante SET correo` | `permission denied for table estudiante` |
| Auditor, `SELECT * FROM agenda` | `permission denied for view agenda` |
| Juan, `SELECT * FROM sala` | `permission denied for table sala` |

`uso_salas` al final: Sala A 3 reservas, 6.0 h, 58 %; Sala B 4, 9.0 h, 67 %; Sala C 2, 5.0 h, 70 %; Sala D 0, 0.0 h, sin ocupación.

**(a)** La función del trigger `sancionar_inasistencia` no es `SECURITY DEFINER`, así que corre con los permisos del rol que hizo el `UPDATE` que la disparó: la coordinación. Sin `UPDATE (sancionado_hasta)` sobre `estudiante`, el `UPDATE` de la reserva **completo** falla con `permission denied for table estudiante`, y la reserva no queda marcada (el trigger corre en la misma transacción, S21, sección 6.4). La alternativa es declarar la función del trigger `SECURITY DEFINER`, para que la sanción se aplique sin importar quién marque la inasistencia; es razonable, porque la regla es de la base, no de un perfil.

**(b)** Error: `permission denied for function sala_libre`, con `CONTEXT: PL/pgSQL function validar_reserva() line 17`. El trigger corre con los permisos de la coordinación, y llama a `sala_libre`. Con `estado = 'cumplida'` no aparece porque `validar_reserva` sale en la primera línea cuando el estado nuevo no es `'activa'`, sin llegar a `sala_libre`. Soluciones: dar `EXECUTE` sobre `sala_libre` a la coordinación (lo que hace la solución) o hacer `validar_reserva` `SECURITY DEFINER` con `search_path` fijo. La segunda es más robusta: el trigger funciona igual para cualquier rol que llegue a escribir en `reserva`.

**(c)** `reservar` es `SECURITY DEFINER`: el `INSERT` de adentro corre con los permisos del dueño (`curso`). El `INSERT` directo del estudiante falla **antes** de que el trigger corra: PostgreSQL revisa los permisos al empezar la sentencia, y sin `INSERT` sobre `reserva` no llega a intentar escribir la fila. Que el trigger hubiera validado la reserva no importa: el permiso dice *quién* puede escribir, el trigger dice *qué* se puede escribir.

## A5. Node.js

Salida completa con la base recién cargada:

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
  ✘ insertar una reserva directo: [42501] permission denied for table reserva
  ✘ borrar las reservas: [42501] permission denied for table reserva

s25_auditor (superusuario: no)
  ✘ leer la agenda: [42501] permission denied for view agenda
  ✘ leer correos de estudiantes: [42501] permission denied for table estudiante
  ✔ ver el uso de las salas: 4 fila(s)
  ✘ reservar por procedimiento: [42501] permission denied for procedure reservar
  ✘ insertar una reserva directo: [42501] permission denied for table reserva
  ✘ borrar las reservas: [42501] permission denied for table reserva
```

(Si se corre después de la batería de A4, los conteos de la agenda cambian; los permisos no.) "0 fila(s)" en la reserva es correcto: un `CALL` sin parámetros `INOUT` no devuelve filas.

**(a)** El estudiante ya reservó la sala 2 el viernes de 15:00 a 16:00; la coordinación intenta el mismo horario y el procedimiento lo rechaza por cruce (`P0001`, un `RAISE EXCEPTION`). No es un problema de permisos.

**(b)** `pg` tomaría `PGUSER` y `PGPASSWORD` del entorno del contenedor, que son `curso`/`curso`: el programa se conectaría como superusuario, todo pasaría y la prueba no probaría nada. Es el error más fácil de cometer en el proyecto, y la razón por la que la API de S26 comprueba al arrancar que ningún pool sea superusuario.

**(c)** `42501` (`insufficient_privilege`) → 403; `P0001` (`raise_exception`) → 422 con el mensaje del procedimiento.

## A6. Respaldo

**(a)** Sí: `pg_dump` guarda los `GRANT` de cada objeto, y `pg_restore` los vuelve a aplicar. En `pg_restore -l` aparecen como líneas `ACL` (una por objeto con permisos: el esquema, cada rutina, cada tabla y vista). El auditor vuelve a leer `uso_salas` sin correr `S25-permisos.sql`. Lo que sí cambia: las funciones `SECURITY DEFINER` vuelven con esa propiedad (está en el texto de la función: `LANGUAGE plpgsql SECURITY DEFINER`).

**(b)** En otro servidor los roles `s25_*` no existen: `pg_restore` crea las tablas y los datos pero reporta errores en cada `GRANT` (`role "s25_estudiante" does not exist`) y termina con advertencias. Los roles se respaldan aparte: `pg_dumpall --roles-only` (saca los `CREATE ROLE` con los hashes SCRAM de las contraseñas), o se recrean con el script del grupo. Opciones útiles para restaurar en otro lado: `--no-owner` y `--no-privileges`.

**(c)** El texto (`.sql`) se lee, se versiona y se corre con `psql`; sirve para revisar qué hay y para moverlo a otro motor con ajustes. El formato propio (`-Fc`) viene comprimido, permite listar el contenido y restaurar solo una parte (`pg_restore -t reserva`, `-n`, `-l` / `-L`), y restaurar en paralelo en bases grandes.

## Parte B: qué revisar en las salas

- La matriz existe **antes** del SQL. Si el grupo empezó por los `GRANT`, pedirles la matriz: es lo que van a defender en la sustentación (pregunta E1 del guion).
- Ningún `GRANT ALL` ni `ON ALL TABLES`.
- El rol del login (o la función `SECURITY DEFINER` equivalente) existe y es lo único que lee los hashes.
- Los triggers del Hito 4 se probaron con un rol distinto de `curso` (pregunta A4 (a)): es donde aparecen los `permission denied` inesperados.
- La API de S26 va a necesitar las contraseñas de los roles: que las tengan documentadas como contraseñas de desarrollo.