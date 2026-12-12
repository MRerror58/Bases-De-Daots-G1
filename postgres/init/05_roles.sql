-- postgres/init/05_roles.sql: copia de postgres/scripts/roles.sql.
-- Corre al final, después del esquema, la programación y las vistas. Si se
-- cambia, se edita roles.sql y se vuelve a copiar aquí.

-- =====================================================================
-- Hito 5 (S25): roles de PostgreSQL por perfil, con privilegios mínimos
-- Grupo 1 - Proyecto Biblioteca
--
-- Implementa la matriz de permisos del README (sección "Roles y permisos").
-- Un rol con LOGIN por perfil de la aplicación (lector, bibliotecario,
-- administrador, auditor) más el del login (autenticador). Prefijo g1_.
-- Ninguno es superusuario ni dueño de nada: el dueño de todo es curso.
--
-- Requiere 01_esquema.sql, programacion.sql y vistas-api.sql.
-- Una copia de este archivo está en postgres/init/05_roles.sql.
--
-- Uso:
--   docker compose exec postgres psql -U curso -d curso -f /scripts/roles.sql
--
-- Se puede correr varias veces, y en cualquier base del servidor. Si se
-- vuelve a correr 01_esquema.sql, programacion.sql o vistas-api.sql, hay que
-- correr también este: al recrear un objeto (o reemplazar un procedimiento
-- con CREATE OR REPLACE) se pierden sus permisos o su SECURITY DEFINER.
--
-- Contraseñas de DESARROLLO (solo para el entorno del curso). En S26 la API
-- las lee de variables de entorno con estos valores por defecto:
--   g1_lector        / lector_dev
--   g1_bibliotecario / bibliotecario_dev
--   g1_administrador / administrador_dev
--   g1_auditor       / auditor_dev
--   g1_autenticador  / autenticador_dev
-- =====================================================================

\set ON_ERROR_STOP on
SET search_path TO biblioteca;

-- ---------------------------------------------------------------------
-- 0. Los roles. Son del servidor, no de la base: por eso van primero.
--    Si el rol no existe se crea; si existe, DROP OWNED BY le quita todo
--    permiso que tenga en ESTA base y se vuelven a dar abajo. No se usa
--    DROP ROLE porque falla si el rol tiene permisos en otra base del
--    servidor (por ejemplo, la base de prueba del init).
-- ---------------------------------------------------------------------
DO $$
DECLARE
    r  record;
BEGIN
    FOR r IN SELECT * FROM (VALUES
            ('g1_lector',        'lector_dev'),
            ('g1_bibliotecario', 'bibliotecario_dev'),
            ('g1_administrador', 'administrador_dev'),
            ('g1_auditor',       'auditor_dev'),
            ('g1_autenticador',  'autenticador_dev')) AS v (rol, clave)
    LOOP
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r.rol) THEN
            EXECUTE format('DROP OWNED BY %I', r.rol);
            EXECUTE format('ALTER ROLE %I LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE PASSWORD %L',
                           r.rol, r.clave);
        ELSE
            EXECUTE format('CREATE ROLE %I LOGIN PASSWORD %L', r.rol, r.clave);
        END IF;
    END LOOP;
END;
$$;

-- ---------------------------------------------------------------------
-- 1. Segunda puerta: USAGE en el esquema (la primera, CONNECT, la tiene
--    PUBLIC). Sin esto ningún GRANT de abajo sirve.
-- ---------------------------------------------------------------------
GRANT USAGE ON SCHEMA biblioteca
    TO g1_lector, g1_bibliotecario, g1_administrador, g1_auditor, g1_autenticador;

-- ---------------------------------------------------------------------
-- 2. Rutinas: nacen ejecutables por PUBLIC. Se quita y se da una por una.
-- ---------------------------------------------------------------------
REVOKE EXECUTE ON ALL ROUTINES IN SCHEMA biblioteca FROM PUBLIC;

-- Los procedimientos del Hito 4 son la única puerta a prestamo: corren con
-- los permisos de su dueño. search_path fijo para que nadie los engañe con
-- un objeto homónimo en otro esquema.
ALTER PROCEDURE registrar_prestamo(varchar, varchar, integer)
    SECURITY DEFINER SET search_path = biblioteca, pg_temp;
ALTER PROCEDURE registrar_devolucion(integer, integer)
    SECURITY DEFINER SET search_path = biblioteca, pg_temp;
-- mis_prestamos y cuenta_para_login ya nacen SECURITY DEFINER (vistas-api.sql).

-- ---------------------------------------------------------------------
-- 3. Lector (fila "lector" de la matriz): consulta el catálogo y su propio
--    historial. No lee ninguna tabla, no ve a otros lectores, no presta.
-- ---------------------------------------------------------------------
GRANT SELECT  ON catalogo TO g1_lector;
GRANT EXECUTE ON FUNCTION mis_prestamos(integer) TO g1_lector;

-- ---------------------------------------------------------------------
-- 4. Bibliotecario (fila "bibliotecario"): gestiona el catálogo, los
--    ejemplares y los lectores sin DELETE (la baja es activo = false);
--    consulta préstamos; presta y recibe SOLO con los procedimientos.
-- ---------------------------------------------------------------------
GRANT SELECT, INSERT, UPDATE ON libro, ejemplar, lector, autor, categoria, editorial
    TO g1_bibliotecario;
-- libro_autor es la relación libro-autor: corregir un autor mal asignado es
-- borrar la fila, y no se pierde historial.
GRANT SELECT, INSERT, DELETE ON libro_autor TO g1_bibliotecario;
GRANT SELECT ON prestamo, catalogo, libro_disponibilidad, libro_detalle, prestamo_estado
    TO g1_bibliotecario;
-- Para asociar un lector nuevo a su cuenta: ve las cuentas, sin el hash.
GRANT SELECT (id_usuario, nombre_usuario, rol, activo) ON usuario TO g1_bibliotecario;
GRANT EXECUTE ON PROCEDURE registrar_prestamo(varchar, varchar, integer),
                           registrar_devolucion(integer, integer)
    TO g1_bibliotecario;
GRANT EXECUTE ON FUNCTION en_mora(integer), prestamos_abiertos(integer)
    TO g1_bibliotecario;

-- ---------------------------------------------------------------------
-- 5. Administrador (fila "administrador"): crea cuentas de cualquier
--    perfil, cambia contraseñas y las activa o desactiva. Permisos por
--    columna: escribe un hash nuevo pero no puede leer los existentes.
-- ---------------------------------------------------------------------
GRANT SELECT (id_usuario, nombre_usuario, rol, activo, fecha_creacion)
    ON usuario TO g1_administrador;
GRANT INSERT (nombre_usuario, contrasena_hash, rol) ON usuario TO g1_administrador;
GRANT UPDATE (contrasena_hash, activo)              ON usuario TO g1_administrador;

-- ---------------------------------------------------------------------
-- 6. Auditor (fila "auditor"): solo los cuatro reportes. Las vistas se
--    leen con los permisos de su dueño: no necesita ninguna tabla.
-- ---------------------------------------------------------------------
GRANT SELECT ON top_libros, lectores_que_mas_leen, morosos, avisos_mora
    TO g1_auditor;

-- ---------------------------------------------------------------------
-- 7. Autenticador (fila "login"): lo usa la API antes de saber quién es la
--    persona. Lo único que puede hacer es pedir el hash de una cuenta.
-- ---------------------------------------------------------------------
GRANT EXECUTE ON FUNCTION cuenta_para_login(varchar) TO g1_autenticador;

-- ---------------------------------------------------------------------
-- Resumen: tablas y vistas, columnas y rutinas por rol
-- ---------------------------------------------------------------------
SELECT grantee AS rol, table_name AS objeto,
       string_agg(privilege_type, ', ' ORDER BY privilege_type) AS privilegios
FROM   information_schema.role_table_grants
WHERE  table_schema = 'biblioteca' AND grantee LIKE 'g1\_%'
GROUP BY grantee, table_name
ORDER BY grantee, table_name;

SELECT grantee AS rol, table_name AS tabla, privilege_type AS privilegio,
       string_agg(column_name, ', ' ORDER BY column_name) AS columnas
FROM   information_schema.column_privileges
WHERE  table_schema = 'biblioteca' AND grantee IN ('g1_administrador', 'g1_bibliotecario')
  AND  table_name = 'usuario'
GROUP BY grantee, table_name, privilege_type
ORDER BY grantee, privilege_type;

SELECT grantee AS rol, routine_name AS rutina
FROM   information_schema.role_routine_grants
WHERE  routine_schema = 'biblioteca' AND grantee LIKE 'g1\_%'
ORDER BY grantee, routine_name;

SELECT rolname, rolsuper, rolcanlogin FROM pg_roles
WHERE  rolname LIKE 'g1\_%' ORDER BY rolname;
