-- =====================================================================
-- Hito 4 (S22): pruebas de programacion.sql
-- Grupo 1 - Proyecto Biblioteca
--
-- Requiere el esquema (01_esquema.sql), las cargas de S14 y programacion.sql.
-- Todo va dentro de BEGIN ... ROLLBACK: la base queda como estaba.
--
-- Uso:
--   docker compose exec postgres psql -U curso -d curso -f /scripts/pruebas-programacion.sql
--
-- Cada caso dice si DEBE pasar o fallar. intentar() ejecuta la sentencia,
-- atrapa el error y lo muestra; la columna "ok" compara con lo esperado.
-- La disponibilidad se mira en la vista libro_disponibilidad (Hito 3)
-- antes y después de cada operación que la cambia.
-- =====================================================================

\set ON_ERROR_STOP on
SET search_path TO biblioteca, public;

BEGIN;

CREATE FUNCTION pg_temp.intentar(prueba text, esperado text, sentencia text)
RETURNS TABLE (caso text, debe text, resultado text, ok boolean)
LANGUAGE plpgsql AS $$
BEGIN
    caso := prueba;
    debe := esperado;
    BEGIN
        EXECUTE sentencia;
        resultado := 'PASA';
    EXCEPTION WHEN others THEN
        resultado := 'FALLA: ' || SQLERRM;
    END;
    ok := (esperado = 'pasa') = (resultado = 'PASA');
    RETURN NEXT;
END;
$$;

CREATE FUNCTION pg_temp.disponibles(p_isbn varchar) RETURNS bigint
LANGUAGE sql AS $$
    SELECT disponibles FROM biblioteca.libro_disponibilidad WHERE isbn = p_isbn
$$;

-- Personal de prueba: un bibliotecario activo y uno inactivo. Como
-- "no bibliotecario" se usa la cuenta de lectora de Mariana (rol lector).
INSERT INTO usuario (nombre_usuario, contrasena_hash, rol) VALUES
    ('bibliotecario.prueba', 'hash-de-prueba', 'bibliotecario');
INSERT INTO usuario (nombre_usuario, contrasena_hash, rol, activo) VALUES
    ('bibliotecario.retirado', 'hash-de-prueba', 'bibliotecario', false);

SELECT (SELECT id_usuario FROM usuario WHERE nombre_usuario = 'bibliotecario.prueba')   AS bib,
       (SELECT id_usuario FROM usuario WHERE nombre_usuario = 'bibliotecario.retirado') AS retirado,
       (SELECT id_usuario FROM lector  WHERE documento = '1000000001')                 AS no_bib,
       (SELECT id_lector  FROM lector  WHERE documento = '1000000001')                 AS mariana
\gset

-- Crónica de una muerte anunciada: 2 ejemplares
\set cronica '9780000000003'

\echo
\echo '== 1. Procedimiento registrar_prestamo y trigger prestamo_un_libro_abierto =='

SELECT pg_temp.disponibles(:'cronica') AS disponibles_antes;            -- 2

SELECT * FROM pg_temp.intentar(
  '1.1 Mariana pide Crónica (caso válido)', 'pasa',
  format('CALL registrar_prestamo(%L, %L, %s)', '1000000001', :'cronica', :bib));

SELECT pg_temp.disponibles(:'cronica') AS disponibles_despues;          -- 1

SELECT * FROM pg_temp.intentar(
  '1.2 Mariana pide otra copia de Crónica (trigger un_libro_abierto)', 'falla',
  format('CALL registrar_prestamo(%L, %L, %s)', '1000000001', :'cronica', :bib))
UNION ALL
SELECT * FROM pg_temp.intentar(
  '1.3 Lo mismo con un INSERT directo, saltándose el procedimiento', 'falla',
  format($q$INSERT INTO prestamo (id_lector, id_ejemplar, registrado_por, fecha_prestamo, fecha_vencimiento)
            SELECT %s, max(id_ejemplar), %s, CURRENT_DATE, CURRENT_DATE + 14
            FROM ejemplar WHERE isbn = %L$q$, :mariana, :bib, :'cronica'))
UNION ALL
SELECT * FROM pg_temp.intentar(
  '1.4 Santiago pide Crónica (la segunda copia)', 'pasa',
  format('CALL registrar_prestamo(%L, %L, %s)', '1000000002', :'cronica', :bib));

SELECT pg_temp.disponibles(:'cronica') AS disponibles_despues;          -- 0

SELECT * FROM pg_temp.intentar(
  '1.5 Valentina pide Crónica: no quedan ejemplares', 'falla',
  format('CALL registrar_prestamo(%L, %L, %s)', '1000000003', :'cronica', :bib))
UNION ALL
SELECT * FROM pg_temp.intentar(
  '1.6 Lector que no existe', 'falla',
  format('CALL registrar_prestamo(%L, %L, %s)', '1000000099', '9780000000001', :bib))
UNION ALL
SELECT * FROM pg_temp.intentar(
  '1.7 Libro que no existe', 'falla',
  format('CALL registrar_prestamo(%L, %L, %s)', '1000000003', '9789999999999', :bib));

\echo
\echo '== 2. Mora y máximo de 3 préstamos abiertos (procedimiento) =='

-- Valentina tiene un préstamo de hace 20 días que venció hace 6.
INSERT INTO prestamo (id_lector, id_ejemplar, registrado_por, fecha_prestamo, fecha_vencimiento)
SELECT l.id_lector, (SELECT min(id_ejemplar) FROM ejemplar WHERE isbn = '9780000000004'),
       :bib, CURRENT_DATE - 20, CURRENT_DATE - 6
FROM   lector l WHERE l.documento = '1000000003';

SELECT * FROM pg_temp.intentar(
  '2.1 Valentina está en mora', 'falla',
  format('CALL registrar_prestamo(%L, %L, %s)', '1000000003', '9780000000001', :bib))
UNION ALL
SELECT * FROM pg_temp.intentar(
  '2.2 Juan David, préstamo 1 de 3', 'pasa',
  format('CALL registrar_prestamo(%L, %L, %s)', '1000000004', '9780000000001', :bib))
UNION ALL
SELECT * FROM pg_temp.intentar(
  '2.3 Juan David, préstamo 2 de 3', 'pasa',
  format('CALL registrar_prestamo(%L, %L, %s)', '1000000004', '9780000000002', :bib))
UNION ALL
SELECT * FROM pg_temp.intentar(
  '2.4 Juan David, préstamo 3 de 3', 'pasa',
  format('CALL registrar_prestamo(%L, %L, %s)', '1000000004', '9780000000005', :bib))
UNION ALL
SELECT * FROM pg_temp.intentar(
  '2.5 Juan David, un cuarto préstamo', 'falla',
  format('CALL registrar_prestamo(%L, %L, %s)', '1000000004', '9780000000006', :bib));

\echo
\echo '== 3. Trigger prestamo_validar_personal =='

SELECT * FROM pg_temp.intentar(
  '3.1 Una cuenta de lector registra un préstamo con INSERT directo', 'falla',
  format($q$INSERT INTO prestamo (id_lector, id_ejemplar, registrado_por, fecha_prestamo, fecha_vencimiento)
            SELECT l.id_lector, (SELECT min(id_ejemplar) FROM ejemplar WHERE isbn = '9780000000001'),
                   %s, CURRENT_DATE, CURRENT_DATE + 14
            FROM lector l WHERE l.documento = '1000000005'$q$, :no_bib))
UNION ALL
SELECT * FROM pg_temp.intentar(
  '3.2 Un bibliotecario inactivo, con INSERT directo', 'falla',
  format($q$INSERT INTO prestamo (id_lector, id_ejemplar, registrado_por, fecha_prestamo, fecha_vencimiento)
            SELECT l.id_lector, (SELECT min(id_ejemplar) FROM ejemplar WHERE isbn = '9780000000001'),
                   %s, CURRENT_DATE, CURRENT_DATE + 14
            FROM lector l WHERE l.documento = '1000000005'$q$, :retirado))
UNION ALL
SELECT * FROM pg_temp.intentar(
  '3.3 Un bibliotecario inactivo, con el procedimiento', 'falla',
  format('CALL registrar_prestamo(%L, %L, %s)', '1000000005', '9780000000001', :retirado))
UNION ALL
SELECT * FROM pg_temp.intentar(
  '3.4 Cambiar a mano quién registró un préstamo, por una cuenta de lector', 'falla',
  format($q$UPDATE prestamo SET registrado_por = %s
            WHERE id_lector = %s AND fecha_devolucion IS NULL$q$, :no_bib, :mariana))
UNION ALL
SELECT * FROM pg_temp.intentar(
  '3.5 Ampliar el plazo de un préstamo (no toca personal: no se valida)', 'pasa',
  format($q$UPDATE prestamo SET fecha_vencimiento = fecha_vencimiento + 7
            WHERE id_lector = %s AND fecha_devolucion IS NULL$q$, :mariana));

\echo
\echo '== 4. Procedimiento registrar_devolucion =='

SELECT id_prestamo AS prestamo_mariana
FROM   prestamo p JOIN ejemplar e USING (id_ejemplar)
WHERE  p.id_lector = :mariana AND e.isbn = :'cronica' AND p.fecha_devolucion IS NULL
\gset

SELECT pg_temp.disponibles(:'cronica') AS disponibles_antes;            -- 0

SELECT * FROM pg_temp.intentar(
  '4.1 Devolución recibida por una cuenta de lector', 'falla',
  format('CALL registrar_devolucion(%s, %s)', :prestamo_mariana, :no_bib))
UNION ALL
SELECT * FROM pg_temp.intentar(
  '4.2 Lo mismo con un UPDATE directo (trigger)', 'falla',
  format($q$UPDATE prestamo SET fecha_devolucion = CURRENT_DATE, devuelto_por = %s
            WHERE id_prestamo = %s$q$, :no_bib, :prestamo_mariana))
UNION ALL
SELECT * FROM pg_temp.intentar(
  '4.3 Mariana devuelve Crónica a un bibliotecario (caso válido)', 'pasa',
  format('CALL registrar_devolucion(%s, %s)', :prestamo_mariana, :bib))
UNION ALL
SELECT * FROM pg_temp.intentar(
  '4.4 Devolver otra vez el mismo préstamo', 'falla',
  format('CALL registrar_devolucion(%s, %s)', :prestamo_mariana, :bib));

SELECT pg_temp.disponibles(:'cronica') AS disponibles_despues;          -- 1

\echo
\echo '== 5. Reabrir un préstamo devuelto (trigger prestamo_un_libro_abierto) =='

-- Mariana no puede sacar hoy otra vez el mismo ejemplar (uq_prestamo_natural,
-- Hito 3), así que se lleva la copia que devuelve Santiago.
SELECT p.id_prestamo AS prestamo_santiago, p.id_ejemplar AS ejemplar_santiago
FROM   prestamo p JOIN lector l USING (id_lector)
WHERE  l.documento = '1000000002' AND p.fecha_devolucion IS NULL
\gset

SELECT * FROM pg_temp.intentar(
  '5.1 Santiago devuelve su copia de Crónica', 'pasa',
  format('CALL registrar_devolucion(%s, %s)', :prestamo_santiago, :bib))
UNION ALL
SELECT * FROM pg_temp.intentar(
  '5.2 Mariana se lleva esa copia (INSERT directo de un bibliotecario)', 'pasa',
  format($q$INSERT INTO prestamo (id_lector, id_ejemplar, registrado_por, fecha_prestamo, fecha_vencimiento)
            VALUES (%s, %s, %s, CURRENT_DATE, CURRENT_DATE + 14)$q$,
         :mariana, :ejemplar_santiago, :bib))
UNION ALL
SELECT * FROM pg_temp.intentar(
  '5.3 "Deshacer" su devolución anterior: quedaría con dos copias abiertas', 'falla',
  format($q$UPDATE prestamo SET fecha_devolucion = NULL, devuelto_por = NULL
            WHERE id_prestamo = %s$q$, :prestamo_mariana));

SELECT pg_temp.disponibles(:'cronica') AS disponibles_al_final;         -- 1

\echo
\echo '== Estado al final (antes del ROLLBACK) =='

SELECT l.documento, l.nombres, ld.titulo, p.fecha_prestamo, p.fecha_vencimiento,
       p.fecha_devolucion, ur.nombre_usuario AS registro, ud.nombre_usuario AS recibio
FROM   prestamo p
JOIN   lector l          USING (id_lector)
JOIN   ejemplar e        USING (id_ejemplar)
JOIN   libro_detalle ld  ON ld.isbn = e.isbn
JOIN   usuario ur        ON ur.id_usuario = p.registrado_por
LEFT JOIN usuario ud     ON ud.id_usuario = p.devuelto_por
ORDER BY p.id_prestamo;

ROLLBACK;

-- Después del ROLLBACK no queda ningún préstamo de prueba.
SELECT count(*) AS prestamos_que_quedan FROM prestamo;
