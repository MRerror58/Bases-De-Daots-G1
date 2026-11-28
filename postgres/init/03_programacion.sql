-- postgres/init/03_programacion.sql: copia de postgres/scripts/programacion.sql.
-- Corre después de 01_esquema.sql cuando la base se crea vacía. Si se cambia
-- la lógica, se edita programacion.sql y se vuelve a copiar aquí.

-- =====================================================================
-- Hito 4 (S22): lógica en la base de datos
-- Grupo 1 - Proyecto Biblioteca
--
-- Funciones, procedimientos y triggers sobre el esquema normalizado del
-- Hito 3 (postgres/init/01_esquema.sql). Se puede correr varias veces:
-- todo usa CREATE OR REPLACE o DROP ... IF EXISTS.
--
-- Uso:
--   docker compose exec postgres psql -U curso -d curso -f /scripts/programacion.sql
--
-- La disponibilidad de un libro NO se guarda: la calcula la vista
-- libro_disponibilidad (Hito 3), así que no hay trigger de contador.
-- Una copia de este archivo está en postgres/init/03_programacion.sql.
-- =====================================================================

\set ON_ERROR_STOP on
SET search_path TO biblioteca;

-- Plazo estándar de un préstamo (S16: 14 días) y máximo de préstamos
-- abiertos por lector (documento del proyecto, reglas por defecto).
CREATE OR REPLACE FUNCTION plazo_prestamo() RETURNS integer
LANGUAGE sql IMMUTABLE
AS $$ SELECT 14 $$;

CREATE OR REPLACE FUNCTION max_prestamos_abiertos() RETURNS integer
LANGUAGE sql IMMUTABLE
AS $$ SELECT 3 $$;


-- ---------------------------------------------------------------------
-- Funciones de apoyo: cada regla se escribe una sola vez
-- ---------------------------------------------------------------------

-- Regla: un lector está en mora si tiene un préstamo abierto vencido
-- (la misma definición del reporte de morosos de S16).
CREATE OR REPLACE FUNCTION en_mora(p_id_lector integer) RETURNS boolean
LANGUAGE sql STABLE
AS $$
    SELECT EXISTS (SELECT 1 FROM prestamo
                   WHERE  id_lector = p_id_lector
                     AND  fecha_devolucion IS NULL
                     AND  fecha_vencimiento < CURRENT_DATE);
$$;

-- Préstamos abiertos de un lector (para el máximo de 3).
CREATE OR REPLACE FUNCTION prestamos_abiertos(p_id_lector integer) RETURNS bigint
LANGUAGE sql STABLE
AS $$
    SELECT count(*) FROM prestamo
    WHERE  id_lector = p_id_lector
      AND  fecha_devolucion IS NULL;
$$;

-- Regla: solo una cuenta activa con rol bibliotecario registra préstamos
-- y devoluciones (prestamo.registrado_por / devuelto_por).
CREATE OR REPLACE FUNCTION es_bibliotecario(p_id_usuario integer) RETURNS boolean
LANGUAGE sql STABLE
AS $$
    SELECT EXISTS (SELECT 1 FROM usuario
                   WHERE  id_usuario = p_id_usuario
                     AND  rol = 'bibliotecario'
                     AND  activo);
$$;


-- ---------------------------------------------------------------------
-- Procedimiento: registrar un préstamo (caso de uso del mostrador)
-- Reglas: el lector existe, está activo, no está en mora y tiene menos de
-- 3 préstamos abiertos; quien registra es bibliotecario; el libro existe,
-- está activo y tiene un ejemplar activo sin préstamo abierto.
-- Fecha de vencimiento: hoy + plazo estándar.
-- ---------------------------------------------------------------------
CREATE OR REPLACE PROCEDURE registrar_prestamo(
    p_documento      varchar,
    p_isbn           varchar,
    p_registrado_por integer
)
LANGUAGE plpgsql
AS $$
DECLARE
    v_lector        integer;
    v_lector_activo boolean;
    v_libro_activo  boolean;
    v_ejemplar      integer;
    v_id            integer;
BEGIN
    SELECT id_lector, activo INTO v_lector, v_lector_activo
    FROM   lector WHERE documento = p_documento;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'El lector % no existe', p_documento;
    END IF;
    IF NOT v_lector_activo THEN
        RAISE EXCEPTION 'El lector % está inactivo y no puede pedir préstamos', p_documento;
    END IF;
    IF en_mora(v_lector) THEN
        RAISE EXCEPTION 'El lector % tiene préstamos en mora', p_documento;
    END IF;
    IF prestamos_abiertos(v_lector) >= max_prestamos_abiertos() THEN
        RAISE EXCEPTION 'El lector % ya tiene % préstamos abiertos',
                        p_documento, max_prestamos_abiertos();
    END IF;

    IF NOT es_bibliotecario(p_registrado_por) THEN
        RAISE EXCEPTION 'El usuario % no es un bibliotecario activo', p_registrado_por;
    END IF;

    SELECT activo INTO v_libro_activo FROM libro WHERE isbn = p_isbn;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'El libro % no existe', p_isbn;
    END IF;
    IF NOT v_libro_activo THEN
        RAISE EXCEPTION 'El libro % está inactivo', p_isbn;
    END IF;

    -- Un ejemplar activo del libro que no tenga préstamo abierto
    SELECT e.id_ejemplar INTO v_ejemplar
    FROM   ejemplar e
    WHERE  e.isbn = p_isbn
      AND  e.activo
      AND  NOT EXISTS (SELECT 1 FROM prestamo p
                       WHERE p.id_ejemplar = e.id_ejemplar
                         AND p.fecha_devolucion IS NULL)
    ORDER BY e.id_ejemplar
    LIMIT 1;
    IF v_ejemplar IS NULL THEN
        RAISE EXCEPTION 'No hay ejemplares disponibles del libro %', p_isbn;
    END IF;

    INSERT INTO prestamo (id_lector, id_ejemplar, registrado_por,
                          fecha_prestamo, fecha_vencimiento)
    VALUES (v_lector, v_ejemplar, p_registrado_por,
            CURRENT_DATE, CURRENT_DATE + plazo_prestamo())
    RETURNING id_prestamo INTO v_id;

    RAISE NOTICE 'Préstamo % registrado: ejemplar %, vence el %',
                 v_id, v_ejemplar, CURRENT_DATE + plazo_prestamo();
END;
$$;


-- ---------------------------------------------------------------------
-- Procedimiento: registrar una devolución
-- Completa la fecha y el bibliotecario que recibe (van juntos por
-- chk_devolucion_completa). El préstamo debe existir y estar abierto.
-- ---------------------------------------------------------------------
CREATE OR REPLACE PROCEDURE registrar_devolucion(
    p_id_prestamo  integer,
    p_devuelto_por integer
)
LANGUAGE plpgsql
AS $$
BEGIN
    IF NOT es_bibliotecario(p_devuelto_por) THEN
        RAISE EXCEPTION 'El usuario % no es un bibliotecario activo', p_devuelto_por;
    END IF;

    UPDATE prestamo
    SET    fecha_devolucion = CURRENT_DATE,
           devuelto_por     = p_devuelto_por
    WHERE  id_prestamo = p_id_prestamo
      AND  fecha_devolucion IS NULL;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'El préstamo % no existe o ya fue devuelto', p_id_prestamo;
    END IF;

    RAISE NOTICE 'Préstamo % devuelto', p_id_prestamo;
END;
$$;


-- ---------------------------------------------------------------------
-- Trigger BEFORE: solo un bibliotecario activo registra movimientos
-- Es la red de seguridad del procedimiento: también vale para un INSERT o
-- UPDATE directo desde la API, psql o una carga. Revisa registrado_por en
-- el INSERT y cada vez que cambia, y devuelto_por cuando se llena o cambia.
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION validar_personal_prestamo() RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
    IF (TG_OP = 'INSERT' OR NEW.registrado_por IS DISTINCT FROM OLD.registrado_por)
       AND NOT es_bibliotecario(NEW.registrado_por) THEN
        RAISE EXCEPTION 'El usuario % no es un bibliotecario activo: no puede registrar préstamos',
                        NEW.registrado_por;
    END IF;

    IF NEW.devuelto_por IS NOT NULL
       AND (TG_OP = 'INSERT' OR NEW.devuelto_por IS DISTINCT FROM OLD.devuelto_por)
       AND NOT es_bibliotecario(NEW.devuelto_por) THEN
        RAISE EXCEPTION 'El usuario % no es un bibliotecario activo: no puede recibir devoluciones',
                        NEW.devuelto_por;
    END IF;

    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS prestamo_validar_personal ON prestamo;
CREATE TRIGGER prestamo_validar_personal
BEFORE INSERT OR UPDATE OF registrado_por, devuelto_por ON prestamo
FOR EACH ROW
EXECUTE FUNCTION validar_personal_prestamo();


-- ---------------------------------------------------------------------
-- Trigger BEFORE: un lector no tiene abiertas dos copias del mismo libro
-- prestamo_abierto_key (Hito 3) impide prestar el mismo EJEMPLAR dos
-- veces; esta regla es sobre el LIBRO y necesita mirar otras filas de
-- prestamo y ejemplar, así que no cabe en una restricción. Se revisa al
-- insertar y al cambiar lector, ejemplar o reabrir un préstamo devuelto.
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION validar_un_libro_abierto() RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
    v_isbn  varchar(13);
BEGIN
    IF NEW.fecha_devolucion IS NOT NULL THEN
        RETURN NEW;                       -- un préstamo cerrado no ocupa nada
    END IF;

    SELECT isbn INTO v_isbn FROM ejemplar WHERE id_ejemplar = NEW.id_ejemplar;

    IF EXISTS (SELECT 1
               FROM   prestamo p
               JOIN   ejemplar e USING (id_ejemplar)
               WHERE  p.id_lector = NEW.id_lector
                 AND  p.fecha_devolucion IS NULL
                 AND  e.isbn = v_isbn
                 AND  p.id_prestamo IS DISTINCT FROM NEW.id_prestamo) THEN
        RAISE EXCEPTION 'El lector % ya tiene abierto un préstamo del libro %',
                        NEW.id_lector, v_isbn;
    END IF;

    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS prestamo_un_libro_abierto ON prestamo;
CREATE TRIGGER prestamo_un_libro_abierto
BEFORE INSERT OR UPDATE OF id_lector, id_ejemplar, fecha_devolucion ON prestamo
FOR EACH ROW
EXECUTE FUNCTION validar_un_libro_abierto();
