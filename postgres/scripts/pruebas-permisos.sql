-- =====================================================================
-- Hito 5 (S25): batería de pruebas de roles.sql
-- Grupo 1 - Proyecto Biblioteca
--
-- Para cada rol, operaciones que DEBEN PASAR y que DEBEN FALLAR, con el
-- resultado esperado en el \echo que va antes. Los "falla: permiso" deben
-- fallar con "permission denied", no con otro error.
--
-- Requiere el esquema, las cargas de S14 (32 libros, 20 lectores),
-- programacion.sql, vistas-api.sql, roles.sql y 06_solicitudes.sql.
--
-- Uso:
--   docker compose exec postgres psql -U curso -d curso -f /scripts/pruebas-permisos.sql
--
-- Todo va en BEGIN ... ROLLBACK: la base queda como estaba.
-- ON_ERROR_ROLLBACK deshace solo la sentencia que falla, para que un error
-- esperado no aborte la transacción y la batería siga.
-- =====================================================================

\set ON_ERROR_STOP off
\set ON_ERROR_ROLLBACK on
\pset footer off
SET search_path TO biblioteca;

BEGIN;

-- ---------------------------------------------------------------------
-- Datos de la prueba (como curso): un bibliotecario, un préstamo devuelto
-- y uno en mora para que los reportes tengan algo que mostrar.
-- ---------------------------------------------------------------------
INSERT INTO usuario (nombre_usuario, contrasena_hash, rol)
VALUES ('bibliotecario.prueba',
        '$2b$10$oln5Mx5EapCZh5zPj663gelRihdpu/JZho74RG0ulGnk7kP.cYtEO',
        'bibliotecario')
RETURNING id_usuario AS bib \gset

SELECT id_usuario AS usuario_valentina FROM lector WHERE documento = '1000000003' \gset

-- Mariana devolvió Rayuela; Camila tiene Pedro Páramo vencido hace 5 días.
INSERT INTO prestamo (id_lector, id_ejemplar, registrado_por, devuelto_por,
                      fecha_prestamo, fecha_vencimiento, fecha_devolucion)
SELECT l.id_lector, (SELECT min(id_ejemplar) FROM ejemplar WHERE isbn = v.isbn),
       :bib, CASE WHEN v.d IS NOT NULL THEN :bib END,
       CURRENT_DATE - v.p, CURRENT_DATE - v.p + 14, CURRENT_DATE - v.d
FROM (VALUES ('1000000001', '9780000000004', 40, 35),
             ('1000000005', '9780000000005', 19, NULL)) AS v (documento, isbn, p, d)
JOIN lector l ON l.documento = v.documento;


\echo
\echo '############################## BIBLIOTECARIO ##############################'
SET ROLE g1_bibliotecario;

\echo '[debe pasar] crear un libro y un ejemplar'
INSERT INTO libro (isbn, titulo, id_categoria, anio_publicacion)
VALUES ('9789999999999', 'Libro de prueba', (SELECT min(id_categoria) FROM categoria), 2024);
INSERT INTO ejemplar (isbn) VALUES ('9789999999999');

\echo '[debe pasar] dar de baja el libro (inactivar)'
UPDATE libro SET activo = false WHERE isbn = '9789999999999';

\echo '[debe fallar: permiso] borrar el libro'
DELETE FROM libro WHERE isbn = '9789999999999';

\echo '[debe pasar] préstamo por procedimiento a Valentina (NOTICE con el número)'
CALL registrar_prestamo('1000000003', '9780000000001', :bib);

\echo '[debe fallar: TRIGGER prestamo_un_libro_abierto] otra copia del mismo libro a Valentina'
-- El procedimiento encuentra un ejemplar libre e inserta; el trigger del
-- Hito 4 lo rechaza. La sentencia la empezó g1_bibliotecario.
CALL registrar_prestamo('1000000003', '9780000000001', :bib);

\echo '[debe fallar: regla del procedimiento] Camila está en mora'
CALL registrar_prestamo('1000000005', '9780000000002', :bib);

\echo '[debe fallar: permiso] insertar un préstamo directo, saltándose el procedimiento'
INSERT INTO prestamo (id_lector, id_ejemplar, registrado_por, fecha_prestamo, fecha_vencimiento)
VALUES (1, 1, :bib, CURRENT_DATE, CURRENT_DATE + 14);

\echo '[debe fallar: permiso] cerrar un préstamo con UPDATE directo'
UPDATE prestamo SET fecha_devolucion = CURRENT_DATE, devuelto_por = :bib;

\echo '[debe pasar] devolución por procedimiento del préstamo de Valentina'
SELECT max(id_prestamo) AS ultimo FROM prestamo \gset
CALL registrar_devolucion(:ultimo, :bib);

\echo '[debe fallar: permiso] leer los hashes de las cuentas'
SELECT contrasena_hash FROM usuario;

\echo '[debe fallar: permiso] leer un reporte del auditor'
SELECT * FROM morosos;
RESET ROLE;


\echo
\echo '################################# LECTOR #################################'
SET ROLE g1_lector;

\echo '[debe pasar] buscar en el catálogo (32 libros activos)'
SELECT count(*) AS libros FROM catalogo;

\echo '[debe pasar] su historial (Valentina: el préstamo devuelto de arriba)'
SELECT titulo, estado FROM mis_prestamos(:usuario_valentina);

\echo '[debe fallar: permiso] leer la tabla de préstamos de todos'
SELECT * FROM prestamo;

\echo '[debe fallar: permiso] leer los datos de los lectores'
SELECT correo FROM lector;

\echo '[debe fallar: permiso] prestarse un libro a sí mismo'
CALL registrar_prestamo('1000000003', '9780000000002', :bib);

\echo '[debe fallar: permiso] pedir el hash de una cuenta'
SELECT * FROM cuenta_para_login('bibliotecario.prueba');
RESET ROLE;


\echo
\echo '############################## ADMINISTRADOR ##############################'
SET ROLE g1_administrador;

\echo '[debe pasar] listar cuentas sin el hash'
SELECT id_usuario, nombre_usuario, rol, activo FROM usuario WHERE rol <> 'lector';

\echo '[debe pasar] crear una cuenta de auditor y desactivarla'
INSERT INTO usuario (nombre_usuario, contrasena_hash, rol)
VALUES ('auditor.prueba', '$2b$10$oln5Mx5EapCZh5zPj663gelRihdpu/JZho74RG0ulGnk7kP.cYtEO', 'auditor');
UPDATE usuario SET activo = false WHERE nombre_usuario = 'auditor.prueba';

\echo '[debe fallar: permiso (columna)] SELECT * pide también el hash'
SELECT * FROM usuario;

\echo '[debe pasar] cambiarle el rol a una cuenta'
UPDATE usuario SET rol = 'administrador' WHERE nombre_usuario = 'auditor.prueba';

\echo '[debe fallar: permiso] borrar una cuenta'
DELETE FROM usuario WHERE nombre_usuario = 'auditor.prueba';

\echo '[debe pasar] editar el catálogo como bibliotecario'
UPDATE libro SET titulo = titulo WHERE isbn = (SELECT min(isbn) FROM libro);
RESET ROLE;


\echo
\echo '################################# AUDITOR ################################'
SET ROLE g1_auditor;

\echo '[debe pasar] los cuatro reportes'
SELECT * FROM top_libros;
SELECT * FROM lectores_que_mas_leen;
SELECT * FROM morosos;
SELECT lector, titulo, dias_mora FROM avisos_mora;

\echo '[debe fallar: permiso] leer las tablas de abajo'
SELECT * FROM prestamo;
SELECT correo FROM lector;

\echo '[debe fallar: permiso] modificar algo'
UPDATE lector SET activo = false;
RESET ROLE;


\echo
\echo '############################### AUTENTICADOR ##############################'
SET ROLE g1_autenticador;

\echo '[debe pasar] login de una cuenta activa: devuelve hash y rol'
SELECT id_usuario, rol, left(contrasena_hash, 7) AS hash_inicio
FROM   cuenta_para_login('bibliotecario.prueba');

\echo '[debe pasar, 0 filas] una cuenta desactivada no inicia sesión'
SELECT * FROM cuenta_para_login('auditor.prueba');

\echo '[debe fallar: permiso] leer la tabla de cuentas'
SELECT nombre_usuario FROM usuario;

\echo '[debe fallar: permiso] leer el catálogo'
SELECT * FROM catalogo;
RESET ROLE;


\echo
\echo '########################## RESUMEN DE LA MATRIZ ##########################'
\echo 'Nadie puede leer los hashes (todo f):'
SELECT r AS rol,
       has_column_privilege(r, 'biblioteca.usuario', 'contrasena_hash', 'SELECT') AS lee_hash
FROM   unnest(ARRAY['g1_lector', 'g1_bibliotecario', 'g1_administrador',
                    'g1_auditor', 'g1_autenticador']) AS r;

\echo 'Quién puede escribir en prestamo sin procedimiento (todo f):'
SELECT r AS rol,
       has_table_privilege(r, 'biblioteca.prestamo', 'INSERT, UPDATE, DELETE') AS escribe
FROM   unnest(ARRAY['g1_lector', 'g1_bibliotecario', 'g1_administrador',
                    'g1_auditor', 'g1_autenticador']) AS r;

\echo 'Tablas que puede leer el auditor (ninguna):'
SELECT count(*) AS tablas
FROM   pg_class c
WHERE  c.relnamespace = 'biblioteca'::regnamespace
  AND  c.relkind = 'r'
  AND  has_table_privilege('g1_auditor', c.oid, 'SELECT');

ROLLBACK;
