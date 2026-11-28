-- S21. Recorrido de la guía, secciones 3 a 7, en orden.
-- Antes se corre S21-biblioteca-programable.sql (deja el estado inicial).
--
--   docker compose exec postgres psql -U curso -d curso -f /scripts/S21-biblioteca-programable.sql
--   docker compose exec postgres psql -U curso -d curso -f /scripts/S21-ejercicios.sql
--
-- Sin ON_ERROR_STOP: varias sentencias DEBEN fallar (están marcadas con
-- "error esperado") y el script tiene que seguir después de cada una.

SET search_path TO programable;

------------------------------------------------------------------------
\echo '=== 3.1 Borrar algo referenciado'
------------------------------------------------------------------------
DELETE FROM lector WHERE documento = '1000000005';   -- error esperado: prestamo_documento_fkey
DELETE FROM lector WHERE documento = '1000000006';   -- error esperado: telefono_lector_documento_fkey

------------------------------------------------------------------------
\echo '=== 3.2 Acciones referenciales'
------------------------------------------------------------------------
-- Los teléfonos no existen sin el lector: CASCADE
ALTER TABLE telefono_lector
  DROP CONSTRAINT telefono_lector_documento_fkey,
  ADD  CONSTRAINT telefono_lector_documento_fkey
       FOREIGN KEY (documento) REFERENCES lector ON DELETE CASCADE;

BEGIN;
DELETE FROM lector WHERE documento = '1000000006';                    -- DELETE 1
SELECT count(*) AS telefonos_sebastian
FROM   telefono_lector WHERE documento = '1000000006';                -- 0
ROLLBACK;

-- Los préstamos son historia: RESTRICT explícito
ALTER TABLE prestamo
  DROP CONSTRAINT prestamo_documento_fkey,
  ADD  CONSTRAINT prestamo_documento_fkey
       FOREIGN KEY (documento) REFERENCES lector ON DELETE RESTRICT;

------------------------------------------------------------------------
\echo '=== 3.3 CHECK de varias columnas e índice único parcial'
------------------------------------------------------------------------
INSERT INTO prestamo (id_ejemplar, documento, fecha_prestamo, fecha_esperada)
VALUES (10, '1000000002', CURRENT_DATE, CURRENT_DATE - 1);           -- error esperado: prestamo_check

-- Sin el índice, el ejemplar 2 queda en dos manos
BEGIN;
INSERT INTO prestamo (id_ejemplar, documento, fecha_esperada)
VALUES (2, '1000000002', CURRENT_DATE + 14);
SELECT id, id_ejemplar, documento
FROM   prestamo
WHERE  id_ejemplar = 2 AND fecha_devolucion IS NULL;                  -- 2 filas
ROLLBACK;

CREATE UNIQUE INDEX prestamo_ejemplar_abierto
    ON prestamo (id_ejemplar) WHERE fecha_devolucion IS NULL;

INSERT INTO prestamo (id_ejemplar, documento, fecha_esperada)
VALUES (2, '1000000002', CURRENT_DATE + 14);                          -- error esperado: prestamo_ejemplar_abierto

------------------------------------------------------------------------
\echo '=== 3.4 Lo que un CHECK no puede hacer'
------------------------------------------------------------------------
ALTER TABLE prestamo ADD CHECK (
  (SELECT count(*) FROM prestamo p2
   WHERE p2.documento = documento AND p2.fecha_devolucion IS NULL) <= 3);  -- error esperado: subquery

------------------------------------------------------------------------
\echo '=== 4.1 Funciones en SQL'
------------------------------------------------------------------------
CREATE FUNCTION prestamos_abiertos(p_documento varchar) RETURNS bigint
LANGUAGE sql STABLE
AS $$
    SELECT count(*)
    FROM   prestamo
    WHERE  documento = p_documento
      AND  fecha_devolucion IS NULL;
$$;

SELECT documento, nombres, prestamos_abiertos(documento) AS abiertos
FROM   lector
ORDER BY documento;

CREATE FUNCTION en_mora(p_documento varchar) RETURNS boolean
LANGUAGE sql STABLE
AS $$
    SELECT EXISTS (SELECT 1 FROM prestamo
                   WHERE documento = p_documento
                     AND fecha_devolucion IS NULL
                     AND fecha_esperada < CURRENT_DATE);
$$;

SELECT nombres AS en_mora FROM lector WHERE en_mora(documento);       -- Camila

------------------------------------------------------------------------
\echo '=== 4.2 Función en PL/pgSQL'
------------------------------------------------------------------------
CREATE FUNCTION estado_prestamo(p_id integer) RETURNS text
LANGUAGE plpgsql STABLE
AS $$
DECLARE
    v_esperada    date;
    v_devolucion  date;
BEGIN
    SELECT fecha_esperada, fecha_devolucion
    INTO   v_esperada, v_devolucion
    FROM   prestamo
    WHERE  id = p_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'No existe el préstamo %', p_id;
    END IF;

    IF v_devolucion IS NOT NULL THEN
        RETURN 'devuelto';
    ELSIF v_esperada < CURRENT_DATE THEN
        RETURN 'en mora (' || (CURRENT_DATE - v_esperada) || ' días)';
    ELSE
        RETURN 'al día';
    END IF;
END;
$$;

SELECT id, documento, estado_prestamo(id) FROM prestamo ORDER BY id;
SELECT estado_prestamo(99);                                           -- error esperado: No existe el préstamo 99

------------------------------------------------------------------------
\echo '=== 5.1 Procedimientos'
------------------------------------------------------------------------
CREATE PROCEDURE registrar_prestamo(p_documento varchar, p_isbn char(13))
LANGUAGE plpgsql
AS $$
DECLARE
    v_ejemplar  integer;
    v_id        integer;
BEGIN
    IF NOT EXISTS (SELECT 1 FROM lector WHERE documento = p_documento) THEN
        RAISE EXCEPTION 'El lector % no existe', p_documento;
    END IF;
    IF en_mora(p_documento) THEN
        RAISE EXCEPTION 'El lector % tiene préstamos en mora', p_documento;
    END IF;
    IF prestamos_abiertos(p_documento) >= 3 THEN
        RAISE EXCEPTION 'El lector % ya tiene 3 préstamos abiertos', p_documento;
    END IF;

    -- un ejemplar del libro que no tenga un préstamo abierto
    SELECT e.id_ejemplar INTO v_ejemplar
    FROM   ejemplar e
    WHERE  e.isbn = p_isbn
      AND  NOT EXISTS (SELECT 1 FROM prestamo p
                       WHERE p.id_ejemplar = e.id_ejemplar
                         AND p.fecha_devolucion IS NULL)
    ORDER BY e.id_ejemplar
    LIMIT 1;

    IF v_ejemplar IS NULL THEN
        RAISE EXCEPTION 'No hay ejemplares disponibles del libro %', p_isbn;
    END IF;

    INSERT INTO prestamo (id_ejemplar, documento, fecha_esperada)
    VALUES (v_ejemplar, p_documento, CURRENT_DATE + 14)
    RETURNING id INTO v_id;

    RAISE NOTICE 'Préstamo % registrado: ejemplar %, devolver el %',
                 v_id, v_ejemplar, CURRENT_DATE + 14;
END;
$$;

CALL registrar_prestamo('1000000005', '9780000000001');  -- error esperado: en mora
CALL registrar_prestamo('1000000004', '9780000000001');  -- error esperado: ya tiene 3
CALL registrar_prestamo('1000000003', '9780000000005');  -- error esperado: sin ejemplares
CALL registrar_prestamo('1000000099', '9780000000005');  -- error esperado: no existe
CALL registrar_prestamo('1000000003', '9780000000001');  -- pasa: ejemplar 1

CREATE PROCEDURE registrar_devolucion(p_id integer)
LANGUAGE plpgsql
AS $$
BEGIN
    UPDATE prestamo
    SET    fecha_devolucion = CURRENT_DATE
    WHERE  id = p_id
      AND  fecha_devolucion IS NULL;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'El préstamo % no existe o ya fue devuelto', p_id;
    END IF;
END;
$$;

CALL registrar_devolucion(7);   -- Valentina devuelve Rayuela
CALL registrar_devolucion(7);   -- error esperado: ya fue devuelto

------------------------------------------------------------------------
\echo '=== 5.4 Lo que el procedimiento no cubre'
------------------------------------------------------------------------
BEGIN;
INSERT INTO prestamo (id_ejemplar, documento, fecha_esperada)
VALUES (10, '1000000004', CURRENT_DATE + 14);                         -- pasa (no debería)
SELECT prestamos_abiertos('1000000004') AS abiertos_juan_david;       -- 4
ROLLBACK;

SELECT * FROM descuadre;                                              -- Rayuela 1/2, Cien años 2/1

------------------------------------------------------------------------
\echo '=== 6.2 Trigger de validación'
------------------------------------------------------------------------
CREATE FUNCTION validar_prestamo() RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
    IF en_mora(NEW.documento) THEN
        RAISE EXCEPTION 'El lector % tiene préstamos en mora', NEW.documento;
    END IF;
    IF prestamos_abiertos(NEW.documento) >= 3 THEN
        RAISE EXCEPTION 'El lector % ya tiene 3 préstamos abiertos', NEW.documento;
    END IF;
    -- si no se dio la fecha esperada, se pone la del plazo estándar
    IF NEW.fecha_esperada IS NULL THEN
        NEW.fecha_esperada := NEW.fecha_prestamo + 14;
    END IF;
    RETURN NEW;
END;
$$;

CREATE TRIGGER prestamo_validar
BEFORE INSERT ON prestamo
FOR EACH ROW
EXECUTE FUNCTION validar_prestamo();

INSERT INTO prestamo (id_ejemplar, documento, fecha_esperada)
VALUES (10, '1000000004', CURRENT_DATE + 14);                         -- error esperado: ya tiene 3

BEGIN;
INSERT INTO prestamo (id_ejemplar, documento) VALUES (10, '1000000002')
RETURNING id, fecha_prestamo, fecha_esperada;                         -- fecha_esperada = hoy + 14
ROLLBACK;

------------------------------------------------------------------------
\echo '=== 6.3 Trigger de mantenimiento de libro.disponibles'
------------------------------------------------------------------------
CREATE FUNCTION actualizar_disponibles() RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
    UPDATE libro l
    SET    disponibles = (SELECT count(*) FROM ejemplar e WHERE e.isbn = l.isbn)
                       - (SELECT count(*)
                          FROM   prestamo p JOIN ejemplar e USING (id_ejemplar)
                          WHERE  e.isbn = l.isbn AND p.fecha_devolucion IS NULL)
    WHERE  l.isbn IN (SELECT isbn FROM ejemplar
                      WHERE  id_ejemplar IN (NEW.id_ejemplar, OLD.id_ejemplar));
    RETURN NULL;
END;
$$;

CREATE TRIGGER prestamo_disponibles
AFTER INSERT OR DELETE OR UPDATE OF id_ejemplar, fecha_devolucion ON prestamo
FOR EACH ROW
EXECUTE FUNCTION actualizar_disponibles();

-- Se corrige una vez el descuadre que dejaron los procedimientos
UPDATE libro l SET disponibles = d.calculado
FROM   descuadre d WHERE d.isbn = l.isbn;                             -- UPDATE 2

SELECT * FROM descuadre;                                              -- 0 filas
CALL registrar_prestamo('1000000002', '9780000000009');               -- Quijote: 2 -> 1
SELECT titulo, disponibles FROM libro WHERE isbn = '9780000000009';
SELECT * FROM descuadre;                                              -- sigue en 0 filas

------------------------------------------------------------------------
\echo '=== 6.4 Trigger de auditoría'
------------------------------------------------------------------------
CREATE TABLE auditoria_prestamo (
    id           bigint       GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    operacion    text         NOT NULL,
    id_prestamo  integer      NOT NULL,
    usuario      text         NOT NULL DEFAULT current_user,
    momento      timestamptz  NOT NULL DEFAULT now(),
    antes        jsonb,
    despues      jsonb
);

CREATE FUNCTION auditar_prestamo() RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
    IF TG_OP = 'UPDATE' THEN
        INSERT INTO auditoria_prestamo (operacion, id_prestamo, antes, despues)
        VALUES (TG_OP, NEW.id, to_jsonb(OLD), to_jsonb(NEW));
    ELSE  -- DELETE
        INSERT INTO auditoria_prestamo (operacion, id_prestamo, antes)
        VALUES (TG_OP, OLD.id, to_jsonb(OLD));
    END IF;
    RETURN NULL;
END;
$$;

CREATE TRIGGER prestamo_auditar
AFTER UPDATE OR DELETE ON prestamo
FOR EACH ROW
EXECUTE FUNCTION auditar_prestamo();

UPDATE prestamo SET fecha_esperada = fecha_esperada + 7 WHERE id = 3;   -- se amplía el plazo

BEGIN;
DELETE FROM prestamo WHERE id = 4;
SELECT operacion, id_prestamo, usuario,
       antes ->> 'fecha_esperada'   AS esperada_antes,
       despues ->> 'fecha_esperada' AS esperada_despues
FROM   auditoria_prestamo ORDER BY id;                                -- UPDATE 3 y DELETE 4
ROLLBACK;

SELECT operacion, id_prestamo FROM auditoria_prestamo ORDER BY id;    -- solo UPDATE 3

------------------------------------------------------------------------
\echo '=== 7 Cursores y ciclos: avisos de mora'
------------------------------------------------------------------------
CREATE TABLE aviso_mora (
    id           integer  GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    id_prestamo  integer  NOT NULL REFERENCES prestamo,
    fecha        date     NOT NULL DEFAULT CURRENT_DATE,
    mensaje      text     NOT NULL
);

CREATE PROCEDURE generar_avisos_mora()
LANGUAGE plpgsql
AS $$
DECLARE
    r  record;
BEGIN
    FOR r IN
        SELECT p.id, l.nombres, l.correo, b.titulo, CURRENT_DATE - p.fecha_esperada AS dias
        FROM   prestamo p
        JOIN   lector   l USING (documento)
        JOIN   ejemplar e USING (id_ejemplar)
        JOIN   libro    b USING (isbn)
        WHERE  p.fecha_devolucion IS NULL
          AND  p.fecha_esperada < CURRENT_DATE
    LOOP
        INSERT INTO aviso_mora (id_prestamo, mensaje)
        VALUES (r.id, format('%s: "%s" lleva %s días de mora. Escribir a %s',
                             r.nombres, r.titulo, r.dias, r.correo));
        RAISE NOTICE 'Aviso para %', r.correo;
    END LOOP;
END;
$$;

CALL generar_avisos_mora();
SELECT id_prestamo, mensaje FROM aviso_mora;

-- La misma tarea con una sola sentencia sobre el conjunto (en ROLLBACK
-- para no duplicar el aviso que ya generó el procedimiento)
BEGIN;
INSERT INTO aviso_mora (id_prestamo, mensaje)
SELECT p.id, format('%s: "%s" lleva %s días de mora. Escribir a %s',
                    l.nombres, b.titulo, CURRENT_DATE - p.fecha_esperada, l.correo)
FROM   prestamo p
JOIN   lector   l USING (documento)
JOIN   ejemplar e USING (id_ejemplar)
JOIN   libro    b USING (isbn)
WHERE  p.fecha_devolucion IS NULL
  AND  p.fecha_esperada < CURRENT_DATE;
SELECT count(*) AS avisos_con_la_version_de_conjunto FROM aviso_mora;  -- 2 (el del ciclo + este)
ROLLBACK;

------------------------------------------------------------------------
\echo '=== Estado final'
------------------------------------------------------------------------
SELECT isbn, titulo, disponibles FROM libro ORDER BY isbn;
SELECT * FROM descuadre;                                              -- 0 filas
\dS prestamo
