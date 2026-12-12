-- S25, parte A4: batería de pruebas de S25-permisos.sql
-- Grupo 1 - Proyecto Biblioteca
--
-- Para volver a correrla desde el principio: S25-salas.sql, luego
-- S25-permisos.sql, luego este archivo. No hace ROLLBACK: deja las reservas
-- 10 (cancelada) y 11, el recurso nuevo y la sanción de Felipe.
--
-- Uso (desde entorno-docker/):
--   docker compose exec postgres psql -U curso -d curso -f /scripts/S25-pruebas.sql

SET search_path TO salas;

-- Estudiante
SET ROLE s25_estudiante;
SELECT count(*) FROM agenda;                                                    -- pasa: 9
SELECT * FROM estudiante;                                                       -- falla: permiso
INSERT INTO reserva (id_sala, codigo, inicio, fin, asistentes)
VALUES (3, '2610005', dia(2) + time '13:00', dia(2) + time '14:00', 2);        -- falla: permiso
CALL reservar('2610005', 3, dia(2) + time '13:00', dia(2) + time '14:00', 2);  -- falla: Elena sancionada
CALL reservar('2610006', 3, dia(2) + time '13:00', dia(2) + time '14:00', 2);  -- pasa: reserva 10
CALL cancelar(10);                                                              -- pasa
CALL reservar('2610004', 2, dia(3) + time '08:00', dia(3) + time '10:00', 4);  -- pasa: reserva 11
UPDATE sala SET activa = true WHERE id_sala = 4;                                -- falla: permiso
SELECT * FROM uso_salas;                                                        -- falla: permiso
RESET ROLE;

-- Coordinación
SET ROLE s25_coordinacion;
UPDATE sala SET activa = true WHERE id_sala = 4;                                -- pasa
INSERT INTO sala_recurso VALUES (4, 'pantalla');                                -- pasa
DELETE FROM sala WHERE id_sala = 4;                                             -- falla: permiso
DELETE FROM reserva WHERE id = 9;                                               -- falla: permiso
UPDATE reserva SET inicio = inicio + interval '1 hour' WHERE id = 6;            -- falla: permiso (columna)
UPDATE reserva SET estado = 'cumplida' WHERE id = 9;                            -- pasa
UPDATE reserva SET estado = 'no_asistio' WHERE id = 7;                          -- pasa, y sanciona a Felipe
SELECT codigo, sancionado_hasta - CURRENT_DATE AS dias
FROM   estudiante WHERE sancionado_hasta IS NOT NULL;                           -- Elena 30, Felipe 7
UPDATE reserva SET estado = 'activa' WHERE id = 5;                              -- falla: la sala ya está reservada (trigger)
UPDATE estudiante SET sancionado_hasta = NULL WHERE codigo = '2610005';         -- pasa
UPDATE estudiante SET correo = 'otro@correo-ejemplo.edu.co' WHERE codigo = '2610005';  -- falla: permiso (columna)
RESET ROLE;

-- Auditor
SET ROLE s25_auditor;
SELECT * FROM uso_salas;                                                        -- pasa: 4 filas
SELECT * FROM agenda;                                                           -- falla: permiso
RESET ROLE;

-- Monitores
SET ROLE s25_juan;
SELECT count(*) FROM agenda;                                                    -- pasa (por el grupo): 11
SELECT * FROM sala;                                                             -- falla: permiso
RESET ROLE;
