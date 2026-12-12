-- S25, parte A (A1 a A3): roles y permisos de las salas de estudio
-- Grupo 1 - Proyecto Biblioteca
--
-- Requiere S25-salas.sql. Se puede correr varias veces: primero borra los
-- roles s25_*. Si se vuelve a correr S25-salas.sql, hay que correr este
-- también (al recrear el esquema se pierden los permisos).
--
-- Uso (desde entorno-docker/):
--   docker compose exec postgres psql -U curso -d curso -f /scripts/S25-permisos.sql

\set ON_ERROR_STOP on
SET search_path TO salas;

-- Borrar los roles si ya existen (DROP OWNED BY quita sus permisos en esta base)
DO $$
DECLARE
    r  text;
BEGIN
    FOREACH r IN ARRAY ARRAY['s25_estudiante', 's25_coordinacion', 's25_auditor',
                             's25_juan', 's25_sofia', 's25_monitores']
    LOOP
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
            EXECUTE format('DROP OWNED BY %I', r);
            EXECUTE format('DROP ROLE %I', r);
        END IF;
    END LOOP;
END;
$$;

-- A1. Roles, USAGE en el esquema, y ninguna rutina ejecutable por PUBLIC
CREATE ROLE s25_estudiante   LOGIN PASSWORD 'estudiante2026';
CREATE ROLE s25_coordinacion LOGIN PASSWORD 'coordinacion2026';
CREATE ROLE s25_auditor      LOGIN PASSWORD 'auditor2026';

GRANT USAGE ON SCHEMA salas TO s25_estudiante, s25_coordinacion, s25_auditor;
REVOKE EXECUTE ON ALL ROUTINES IN SCHEMA salas FROM PUBLIC;

-- A2. reservar y cancelar: la única puerta a reserva
ALTER PROCEDURE reservar(varchar, integer, timestamp, timestamp, integer)
    SECURITY DEFINER SET search_path = salas, pg_temp;
ALTER PROCEDURE cancelar(integer)
    SECURITY DEFINER SET search_path = salas, pg_temp;

-- Estudiante: ve salas, recursos y agenda; reserva y cancela por procedimiento.
-- dia() la usa la batería: el REVOKE de A1 se la quitó a PUBLIC.
GRANT SELECT ON sala, sala_recurso, agenda TO s25_estudiante;
GRANT EXECUTE ON PROCEDURE reservar(varchar, integer, timestamp, timestamp, integer),
                           cancelar(integer) TO s25_estudiante;
GRANT EXECUTE ON FUNCTION dia(integer), horas_semana(varchar, date) TO s25_estudiante;

-- Coordinación: salas sin DELETE, recursos con DELETE, solo el estado de una
-- reserva y solo sancionado_hasta de un estudiante (permisos por columna).
-- SELECT en reserva hace falta para el WHERE id = ... del UPDATE.
-- sala_libre la llama el trigger reserva_validar cuando la coordinación
-- pone una reserva en 'activa' (el trigger corre con sus permisos).
GRANT SELECT, INSERT, UPDATE ON sala TO s25_coordinacion;
GRANT SELECT, INSERT, DELETE ON sala_recurso TO s25_coordinacion;
GRANT SELECT ON estudiante, reserva, agenda, uso_salas TO s25_coordinacion;
GRANT UPDATE (estado) ON reserva TO s25_coordinacion;
GRANT UPDATE (sancionado_hasta) ON estudiante TO s25_coordinacion;
GRANT EXECUTE ON PROCEDURE reservar(varchar, integer, timestamp, timestamp, integer),
                           cancelar(integer) TO s25_coordinacion;
GRANT EXECUTE ON FUNCTION dia(integer), sala_libre(integer, timestamp, timestamp, integer),
                          horas_semana(varchar, date) TO s25_coordinacion;

-- Auditor: solo el uso de las salas (no tiene datos de personas)
GRANT SELECT ON uso_salas TO s25_auditor;

-- A3. Monitores: un rol de grupo sin LOGIN y dos personas que heredan de él
CREATE ROLE s25_monitores NOLOGIN;
GRANT USAGE ON SCHEMA salas TO s25_monitores;
GRANT SELECT ON agenda TO s25_monitores;
CREATE ROLE s25_juan  LOGIN PASSWORD 'juan2026'  IN ROLE s25_monitores;
CREATE ROLE s25_sofia LOGIN PASSWORD 'sofia2026' IN ROLE s25_monitores;
