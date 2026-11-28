-- Evidencia 2: los triggers rechazan INSERT y UPDATE directos que violan
-- las reglas. ON_ERROR_ROLLBACK deja seguir después de cada error.
-- Todo se deshace al final (ROLLBACK).
\set QUIET on
\set ON_ERROR_ROLLBACK on
SET search_path TO biblioteca;
BEGIN;
INSERT INTO usuario (nombre_usuario, contrasena_hash, rol)
VALUES ('bibliotecario.prueba', 'hash-de-prueba', 'bibliotecario');
SELECT id_usuario AS bib FROM usuario WHERE nombre_usuario = 'bibliotecario.prueba' \gset
SET client_min_messages = warning;
CALL registrar_prestamo('1000000001', '9780000000003', :bib);
RESET client_min_messages;
\set QUIET off
\set ECHO queries
\echo '=== EVIDENCIA 2: triggers rechazando operaciones directas ==='
-- Una cuenta de rol lector (no bibliotecario) intenta registrar un préstamo
SELECT id_usuario, nombre_usuario, rol FROM usuario WHERE nombre_usuario = '1000000005';
INSERT INTO prestamo (id_lector, id_ejemplar, registrado_por, fecha_prestamo, fecha_vencimiento)
SELECT id_lector, 1, id_usuario, CURRENT_DATE, CURRENT_DATE + 14
FROM   lector WHERE documento = '1000000005';
-- Mariana ya tiene Crónica: un bibliotecario intenta darle la otra copia
INSERT INTO prestamo (id_lector, id_ejemplar, registrado_por, fecha_prestamo, fecha_vencimiento)
SELECT l.id_lector, max(e.id_ejemplar), :bib, CURRENT_DATE, CURRENT_DATE + 14
FROM   lector l, ejemplar e
WHERE  l.documento = '1000000001' AND e.isbn = '9780000000003'
GROUP BY l.id_lector;
-- Una cuenta de lector intenta marcar la devolución
UPDATE prestamo SET fecha_devolucion = CURRENT_DATE,
       devuelto_por = (SELECT id_usuario FROM usuario WHERE nombre_usuario = '1000000005')
WHERE  fecha_devolucion IS NULL;
ROLLBACK;
