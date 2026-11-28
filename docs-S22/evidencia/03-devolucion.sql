-- Evidencia 3: registrar_devolucion cierra el préstamo y la disponibilidad
-- vuelve a subir. Todo se deshace al final (ROLLBACK).
\set QUIET on
\set ON_ERROR_ROLLBACK on
SET search_path TO biblioteca;
BEGIN;
INSERT INTO usuario (nombre_usuario, contrasena_hash, rol)
VALUES ('bibliotecario.prueba', 'hash-de-prueba', 'bibliotecario');
SELECT id_usuario AS bib FROM usuario WHERE nombre_usuario = 'bibliotecario.prueba' \gset
SELECT id_usuario AS cuenta_lector FROM usuario WHERE nombre_usuario = '1000000005' \gset
SET client_min_messages = warning;
CALL registrar_prestamo('1000000001', '9780000000003', :bib);
CALL registrar_prestamo('1000000002', '9780000000003', :bib);
SELECT id_prestamo AS p FROM prestamo p JOIN lector l USING (id_lector)
WHERE l.documento = '1000000001' \gset
RESET client_min_messages;
\set QUIET off
\set ECHO queries
\echo '=== EVIDENCIA 3: procedimiento registrar_devolucion ==='
SELECT * FROM libro_disponibilidad WHERE isbn = '9780000000003';
-- La cuenta :cuenta_lector es de rol lector: no puede recibir devoluciones
CALL registrar_devolucion(:p, :cuenta_lector);
CALL registrar_devolucion(:p, :bib);
CALL registrar_devolucion(:p, :bib);
SELECT * FROM libro_disponibilidad WHERE isbn = '9780000000003';
ROLLBACK;
