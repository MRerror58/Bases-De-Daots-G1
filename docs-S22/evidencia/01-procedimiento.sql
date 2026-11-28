-- Evidencia 1: el procedimiento registrar_prestamo crea un préstamo y la
-- disponibilidad baja. Todo se deshace al final (ROLLBACK).
\set QUIET on
SET search_path TO biblioteca;
BEGIN;
INSERT INTO usuario (nombre_usuario, contrasena_hash, rol)
VALUES ('bibliotecario.prueba', 'hash-de-prueba', 'bibliotecario');
SELECT id_usuario AS bib FROM usuario WHERE nombre_usuario = 'bibliotecario.prueba' \gset
\set QUIET off
\set ECHO queries
\echo '=== EVIDENCIA 1: procedimiento registrar_prestamo ==='
SELECT * FROM libro_disponibilidad WHERE isbn = '9780000000003';
CALL registrar_prestamo('1000000001', '9780000000003', :bib);
SELECT * FROM libro_disponibilidad WHERE isbn = '9780000000003';
SELECT p.id_prestamo, l.nombres, p.id_ejemplar, u.nombre_usuario AS registro,
       p.fecha_prestamo, p.fecha_vencimiento
FROM   prestamo p JOIN lector l USING (id_lector)
JOIN   usuario u ON u.id_usuario = p.registrado_por;
ROLLBACK;
