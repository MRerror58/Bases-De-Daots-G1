\set ON_ERROR_STOP on
BEGIN;
SET LOCAL search_path = biblioteca;

-- Incluye las bajas. El auditor consulta las vistas sin leer las tablas base.
CREATE OR REPLACE VIEW auditoria_libros AS
SELECT d.isbn, d.titulo, d.autores, d.categoria, d.editorial, d.anio_publicacion,
       d.activo, x.ejemplares, x.disponibles
FROM libro_detalle d JOIN libro_disponibilidad x USING (isbn);

CREATE OR REPLACE VIEW auditoria_usuarios AS
SELECT u.id_usuario, u.nombre_usuario, u.rol, u.activo, u.fecha_creacion,
       l.id_lector, l.documento, l.nombres, l.apellidos, l.correo, l.telefono,
       l.direccion, l.fecha_registro, l.activo AS lector_activo
FROM usuario u LEFT JOIN lector l USING (id_usuario);

GRANT SELECT ON auditoria_libros, auditoria_usuarios TO g1_auditor;
COMMIT;
