-- postgres/init/04_vistas.sql: copia de postgres/scripts/vistas-api.sql.
-- Corre después de 03_programacion.sql cuando la base se crea vacía. Si se
-- cambia, se edita vistas-api.sql y se vuelve a copiar aquí.

-- =====================================================================
-- Hito 5 (S25): lo que la API lee de la base
-- Grupo 1 - Proyecto Biblioteca
--
-- Vistas y funciones sobre las que roles.sql da permisos:
--   catalogo                  lo que ve el lector (sin columnas internas)
--   top_libros, lectores_que_mas_leen, morosos, avisos_mora
--                             los cuatro reportes del Hito 2 (reportes.sql),
--                             ahora como vistas: el auditor los lee sin
--                             tener permiso sobre ninguna tabla
--   mis_prestamos(usuario)    historial de un lector (SECURITY DEFINER)
--   cuenta_para_login(login)  hash y rol de una cuenta activa (SECURITY DEFINER)
--
-- Requiere 01_esquema.sql y programacion.sql. Se puede correr varias veces.
-- Una copia de este archivo está en postgres/init/04_vistas.sql.
--
-- Uso:
--   docker compose exec postgres psql -U curso -d curso -f /scripts/vistas-api.sql
-- =====================================================================

\set ON_ERROR_STOP on
SET search_path TO biblioteca;

-- Catálogo para el lector: libro, autores, categoría y disponibles.
-- Solo libros activos; no muestra quién tiene prestado cada ejemplar.
CREATE OR REPLACE VIEW catalogo AS
SELECT d.isbn, d.titulo, d.autores, d.categoria, d.editorial,
       d.anio_publicacion, x.ejemplares, x.disponibles
FROM   libro_detalle d
JOIN   libro_disponibilidad x USING (isbn)
WHERE  d.activo;

-- Reporte 1. Los libros más prestados (los 3 primeros, con empates)
CREATE OR REPLACE VIEW top_libros AS
SELECT b.isbn, b.titulo, b.autores, count(p.id_prestamo) AS prestamos
FROM   libro_detalle b
LEFT JOIN ejemplar e ON e.isbn = b.isbn
LEFT JOIN prestamo p ON p.id_ejemplar = e.id_ejemplar
WHERE  b.activo
GROUP BY b.isbn, b.titulo, b.autores
ORDER BY prestamos DESC, b.titulo
FETCH FIRST 3 ROWS WITH TIES;

-- Reporte 2. El o los lectores que más libros han leído (préstamos devueltos)
CREATE OR REPLACE VIEW lectores_que_mas_leen AS
WITH leidos AS (
    SELECT id_lector, count(*) AS devueltos
    FROM   prestamo
    WHERE  fecha_devolucion IS NOT NULL
    GROUP BY id_lector
)
SELECT l.documento, l.nombres, l.apellidos, x.devueltos
FROM   leidos x
JOIN   lector l ON l.id_lector = x.id_lector
WHERE  x.devueltos = (SELECT max(devueltos) FROM leidos);

-- Reporte 3. Lectores morosos (al menos un préstamo abierto y vencido)
CREATE OR REPLACE VIEW morosos AS
SELECT l.documento, l.nombres, l.apellidos
FROM   lector l
WHERE  EXISTS (SELECT 1
               FROM   prestamo p
               WHERE  p.id_lector = l.id_lector
                 AND  p.fecha_devolucion IS NULL
                 AND  p.fecha_vencimiento < CURRENT_DATE);

-- Reporte 4. Préstamos en mora (lista de notificación, con correo y teléfono)
CREATE OR REPLACE VIEW avisos_mora AS
SELECT p.id_prestamo,
       l.nombres || ' ' || l.apellidos   AS lector,
       l.correo, l.telefono,
       b.titulo,
       p.fecha_vencimiento,
       CURRENT_DATE - p.fecha_vencimiento AS dias_mora
FROM   prestamo p
JOIN   lector   l ON l.id_lector   = p.id_lector
JOIN   ejemplar e ON e.id_ejemplar = p.id_ejemplar
JOIN   libro    b ON b.isbn        = e.isbn
WHERE  p.fecha_devolucion IS NULL
  AND  p.fecha_vencimiento < CURRENT_DATE;

-- Historial del lector dueño de la cuenta p_id_usuario. La API pasa el
-- id_usuario de la sesión, nunca uno que venga en la URL o el cuerpo: así un
-- lector no puede pedir el historial de otro. SECURITY DEFINER porque el
-- rol del lector no tiene SELECT sobre prestamo.
CREATE OR REPLACE FUNCTION mis_prestamos(p_id_usuario integer)
RETURNS TABLE (id_prestamo integer, isbn varchar, titulo varchar,
               fecha_prestamo date, fecha_vencimiento date,
               fecha_devolucion date, estado text)
LANGUAGE sql STABLE
SECURITY DEFINER SET search_path = biblioteca, pg_temp
AS $$
    SELECT p.id_prestamo, b.isbn, b.titulo, p.fecha_prestamo,
           p.fecha_vencimiento, p.fecha_devolucion, p.estado
    FROM   prestamo_estado p
    JOIN   lector   l ON l.id_lector   = p.id_lector
    JOIN   ejemplar e ON e.id_ejemplar = p.id_ejemplar
    JOIN   libro    b ON b.isbn        = e.isbn
    WHERE  l.id_usuario = p_id_usuario
    ORDER BY p.fecha_prestamo DESC, p.id_prestamo DESC;
$$;

-- Lo único que necesita el login: el hash y el rol de una cuenta activa.
-- Es la única forma de leer contrasena_hash: ningún rol tiene SELECT sobre
-- esa columna. id_lector va NULL si la cuenta no es de un lector.
CREATE OR REPLACE FUNCTION cuenta_para_login(p_nombre_usuario varchar)
RETURNS TABLE (id_usuario integer, contrasena_hash varchar, rol varchar,
               id_lector integer)
LANGUAGE sql STABLE
SECURITY DEFINER SET search_path = biblioteca, pg_temp
AS $$
    SELECT u.id_usuario, u.contrasena_hash, u.rol, l.id_lector
    FROM   usuario u
    LEFT JOIN lector l ON l.id_usuario = u.id_usuario
    WHERE  u.nombre_usuario = p_nombre_usuario
      AND  u.activo;
$$;

-- Toda función nace ejecutable por PUBLIC: a estas dos, que son
-- SECURITY DEFINER, se les quita de una vez (roles.sql da EXECUTE a quien toca).
REVOKE EXECUTE ON FUNCTION mis_prestamos(integer)       FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION cuenta_para_login(varchar)   FROM PUBLIC;
