\set ON_ERROR_STOP on
BEGIN;
SET LOCAL search_path = biblioteca;

GRANT g1_bibliotecario TO g1_administrador;
GRANT UPDATE (nombre_usuario, rol) ON usuario TO g1_administrador;
GRANT EXECUTE ON FUNCTION mis_prestamos(integer) TO g1_bibliotecario;

CREATE OR REPLACE FUNCTION es_bibliotecario(p_id_usuario integer) RETURNS boolean
LANGUAGE sql STABLE AS $$
    SELECT EXISTS (SELECT 1 FROM usuario
                   WHERE id_usuario = p_id_usuario AND activo
                     AND rol IN ('bibliotecario', 'administrador'));
$$;

-- Solo solicitudes pendientes. El historial definitivo está en prestamo.
CREATE TABLE IF NOT EXISTS solicitud (
    id_solicitud integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    id_usuario integer NOT NULL REFERENCES usuario,
    isbn varchar(13) NOT NULL REFERENCES libro,
    solicitada timestamp NOT NULL DEFAULT now(),
    UNIQUE (id_usuario, isbn)
);
GRANT SELECT, DELETE ON solicitud TO g1_bibliotecario;

CREATE OR REPLACE FUNCTION pedir_libro(cuenta integer, libro_isbn varchar)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = biblioteca, pg_temp AS $$
DECLARE
    persona lector%ROWTYPE;
BEGIN
    SELECT * INTO persona FROM lector WHERE id_usuario = cuenta FOR UPDATE;
    IF NOT FOUND OR NOT persona.activo THEN
        RAISE EXCEPTION 'Se requiere una ficha de lector activa';
    END IF;
    IF en_mora(persona.id_lector) THEN
        RAISE EXCEPTION 'Tienes préstamos en mora';
    END IF;
    IF prestamos_abiertos(persona.id_lector) >= max_prestamos_abiertos() THEN
        RAISE EXCEPTION 'Alcanzaste el límite de préstamos abiertos';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM catalogo WHERE isbn = libro_isbn AND disponibles > 0) THEN
        RAISE EXCEPTION 'No hay ejemplares disponibles';
    END IF;
    IF EXISTS (SELECT 1 FROM mis_prestamos(cuenta) WHERE isbn = libro_isbn AND fecha_devolucion IS NULL) THEN
        RAISE EXCEPTION 'Ya tienes un ejemplar de este libro';
    END IF;
    INSERT INTO solicitud (id_usuario, isbn) VALUES (cuenta, libro_isbn);
END;
$$;

CREATE OR REPLACE FUNCTION mis_solicitudes(cuenta integer)
RETURNS TABLE (id_solicitud integer, isbn varchar, titulo varchar, solicitada timestamp)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = biblioteca, pg_temp AS $$
    SELECT s.id_solicitud, s.isbn, l.titulo, s.solicitada
    FROM solicitud s JOIN libro l USING (isbn)
    WHERE s.id_usuario = cuenta ORDER BY s.solicitada;
$$;

CREATE OR REPLACE FUNCTION cancelar_solicitud(cuenta integer, solicitud_id integer)
RETURNS integer LANGUAGE sql SECURITY DEFINER SET search_path = biblioteca, pg_temp AS $$
    DELETE FROM solicitud WHERE id_usuario = cuenta AND id_solicitud = solicitud_id RETURNING id_solicitud;
$$;

REVOKE ALL ON FUNCTION pedir_libro(integer,varchar), mis_solicitudes(integer), cancelar_solicitud(integer,integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION pedir_libro(integer,varchar), mis_solicitudes(integer), cancelar_solicitud(integer,integer)
TO g1_lector, g1_bibliotecario;
COMMIT;
