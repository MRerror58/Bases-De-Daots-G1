// Traducción de los errores de PostgreSQL (SQLSTATE en err.code) a HTTP.
//
// La base ya valida (restricciones, procedimientos, triggers y permisos): la
// API no repite esas reglas, solo traduce el error. Ningún error del cliente
// debe terminar en 500.
const porCodigo = {
  '23505': [409, 'Ya existe un registro con ese valor'],              // unique_violation
  '23503': [409, 'El registro se relaciona con otro que no existe o que lo usa'], // foreign_key_violation
  '23514': [400, 'Un valor no cumple una regla de la tabla'],          // check_violation
  '23502': [400, 'Falta un dato obligatorio'],                         // not_null_violation
  '22P02': [400, 'Un valor no tiene el formato esperado'],             // invalid_text_representation
  '22001': [400, 'Un texto es más largo de lo permitido'],             // string_data_right_truncation
  '22003': [400, 'Un número está fuera del rango permitido'],          // numeric_value_out_of_range
  '22007': [400, 'Una fecha no tiene el formato esperado'],            // invalid_datetime_format
  '22008': [400, 'Una fecha está fuera de rango'],                     // datetime_field_overflow
  '42501': [403, 'El rol de la base de datos no tiene permiso'],       // insufficient_privilege
};

export function manejarError(err, req, res, _next) {
  // JSON mal formado en el cuerpo de la petición
  if (err.type === 'entity.parse.failed') {
    return res.status(400).json({ error: 'El cuerpo no es un JSON válido' });
  }
  // RAISE EXCEPTION de un procedimiento o trigger del Hito 4 (P0001): es una
  // regla de negocio y su mensaje ya está escrito para personas.
  if (err.code === 'P0001') {
    return res.status(422).json({ error: err.message });
  }
  const conocido = porCodigo[err.code];
  if (conocido) {
    const [estado, mensaje] = conocido;
    return res.status(estado).json({ error: mensaje, detalle: err.detail ?? err.message });
  }
  // Cualquier otra cosa es un error del servidor: el detalle va a la consola,
  // no al cliente.
  console.error(err);
  res.status(500).json({ error: 'Error interno del servidor' });
}
