-- =====================================================================
-- Hito 5 (S26): datos de prueba para la API
-- Grupo 1 - Proyecto Biblioteca
--
-- Deja la base lista para api/pruebas.http y api/pruebas-api.sh:
--   * cuentas del personal (contraseña de prueba: biblioteca2026, bcrypt):
--       marta (bibliotecario), jorge (administrador), lucia (auditor)
--     Las cuentas de los lectores son las de la carga de S14: usuario y
--     contraseña inicial = documento (también bcrypt).
--   * los 15 préstamos de prueba de reportes.sql, registrados por marta
--   * borra lo que crean las pruebas de la API, para poder repetirlas
--
-- Requiere el esquema, las cargas de S14, programacion.sql, vistas-api.sql
-- y roles.sql. Se puede correr cuantas veces se quiera.
--
-- Uso:
--   docker compose exec postgres psql -U curso -d curso -f /scripts/datos-api.sql
-- =====================================================================

\set ON_ERROR_STOP on
SET search_path TO biblioteca, public;   -- crypt() y gen_salt() son de pgcrypto (public)

BEGIN;

-- Lo que crean las pruebas de la API (ver api/pruebas-api.sh)
TRUNCATE prestamo RESTART IDENTITY;
DELETE FROM lector   WHERE documento = '1000000099';
DELETE FROM usuario  WHERE nombre_usuario IN ('pedro', 'lector.prueba');
DELETE FROM libro_autor WHERE isbn = '9789580000001';
DELETE FROM ejemplar    WHERE isbn = '9789580000001';
DELETE FROM libro       WHERE isbn = '9789580000001';
DELETE FROM autor a WHERE a.nombre = 'Autora de Prueba'
   AND NOT EXISTS (SELECT 1 FROM libro_autor la WHERE la.id_autor = a.id_autor);
UPDATE lector SET activo = true WHERE NOT activo;

-- Cuentas del personal. Hash bcrypt de costo 10 hecho por pgcrypto ($2a$):
-- bcryptjs, que usa la API, lo verifica igual que uno suyo ($2b$).
INSERT INTO usuario (nombre_usuario, contrasena_hash, rol)
VALUES ('marta', crypt('biblioteca2026', gen_salt('bf', 10)), 'bibliotecario'),
       ('jorge', crypt('biblioteca2026', gen_salt('bf', 10)), 'administrador'),
       ('lucia', crypt('biblioteca2026', gen_salt('bf', 10)), 'auditor')
ON CONFLICT (nombre_usuario) DO UPDATE
SET contrasena_hash = EXCLUDED.contrasena_hash,
    rol             = EXCLUDED.rol,
    activo          = true;

-- Préstamos de prueba (los mismos de reportes.sql). p y d: días atrás del
-- préstamo y de la devolución (NULL = abierto). Plazo de 14 días.
INSERT INTO prestamo (id_lector, id_ejemplar, registrado_por, devuelto_por,
                      fecha_prestamo, fecha_vencimiento, fecha_devolucion)
SELECT l.id_lector,
       (SELECT min(e.id_ejemplar) FROM ejemplar e WHERE e.isbn = v.isbn),
       b.id_usuario,
       CASE WHEN v.d IS NOT NULL THEN b.id_usuario END,
       CURRENT_DATE - v.p,
       CURRENT_DATE - v.p + 14,
       CURRENT_DATE - v.d
FROM (VALUES
    -- Mariana: 3 devueltos a tiempo
    (1,  '1000000001', '9780000000001', 120, 110),
    (2,  '1000000001', '9780000000004', 100,  90),
    (3,  '1000000001', '9780000000007',  80,  70),
    -- Santiago: 3 devueltos
    (4,  '1000000002', '9780000000001',  95,  85),
    (5,  '1000000002', '9780000000005',  75,  65),
    (6,  '1000000002', '9780000000009',  60,  40),
    -- Valentina: 1 devuelto, 1 abierto en mora y 1 abierto a tiempo
    (7,  '1000000003', '9780000000001',  70,  60),
    (8,  '1000000003', '9780000000010',  30, NULL),
    (9,  '1000000003', '9780000000003',   5, NULL),
    -- Juan David: 3 abiertos (el máximo)
    (10, '1000000004', '9780000000001',  20, NULL),
    (11, '1000000004', '9780000000004',  14, NULL),
    (12, '1000000004', '9780000000007',  40, NULL),
    -- Camila: 2 devueltos y 1 abierto en mora
    (13, '1000000005', '9780000000004',  50,  45),
    (14, '1000000005', '9780000000011',  35,  30),
    (15, '1000000005', '9780000000005',  16, NULL)
    -- Sebastián (1000000006) y los demás: ningún préstamo
) AS v (orden, documento, isbn, p, d)
JOIN lector l ON l.documento = v.documento
CROSS JOIN (SELECT id_usuario FROM usuario WHERE nombre_usuario = 'marta') b
ORDER BY v.orden;

COMMIT;

SELECT nombre_usuario, rol, left(contrasena_hash, 7) AS hash
FROM   usuario WHERE rol <> 'lector' ORDER BY id_usuario;

SELECT estado, count(*) AS prestamos FROM prestamo_estado GROUP BY estado ORDER BY estado;
