// Conexión a PostgreSQL: un pool por perfil, cada uno con su propio rol
// (postgres/scripts/roles.sql). Ninguno es superusuario.
//
// El contenedor "node" del entorno trae PGUSER=curso, que ES superusuario.
// Por eso usuario y contraseña se pasan explícitos a cada pool; del entorno
// solo se toman servidor, puerto y base. Las contraseñas por defecto son las
// de desarrollo documentadas en el README; en un servidor real vienen de las
// variables DB_CLAVE_<PERFIL>.
import pg from 'pg';

// Las columnas DATE llegan como texto 'AAAA-MM-DD' y no como un Date de
// JavaScript corrido por la zona horaria (1082 es el código del tipo date).
pg.types.setTypeParser(1082, (valor) => valor);
// count(*) y otros bigint llegan como número y no como texto (20 = int8).
pg.types.setTypeParser(20, (valor) => Number(valor));

const comun = {
  host: process.env.PGHOST ?? 'localhost',
  port: Number(process.env.PGPORT ?? 5432),
  database: process.env.PGDATABASE ?? 'curso',
  max: 5,
  options: '-c search_path=biblioteca',
};

function pool(perfil, usuario, clave) {
  const p = new pg.Pool({
    ...comun,
    user: process.env[`DB_USUARIO_${perfil}`] ?? usuario,
    password: process.env[`DB_CLAVE_${perfil}`] ?? clave,
  });
  // Un error en una conexión ociosa no debe tumbar el servidor
  p.on('error', (err) => console.error(`[pool ${perfil}]`, err.message));
  return p;
}

export const pools = {
  autenticador:  pool('AUTENTICADOR',  'g1_autenticador',  'autenticador_dev'),
  lector:        pool('LECTOR',        'g1_lector',        'lector_dev'),
  bibliotecario: pool('BIBLIOTECARIO', 'g1_bibliotecario', 'bibliotecario_dev'),
  administrador: pool('ADMINISTRADOR', 'g1_administrador', 'administrador_dev'),
  auditor:       pool('AUDITOR',       'g1_auditor',       'auditor_dev'),
};

// Al arrancar: cada rol entra y ninguno es superusuario
export async function verificarConexiones() {
  for (const [perfil, p] of Object.entries(pools)) {
    const { rows } = await p.query(
      'SELECT current_user AS rol, rolsuper FROM pg_roles WHERE rolname = current_user');
    const { rol, rolsuper } = rows[0];
    if (rolsuper) {
      throw new Error(`El perfil ${perfil} se conecta como ${rol}, que es superusuario`);
    }
    console.log(`  ${perfil.padEnd(13)} → rol ${rol}`);
  }
}

// Varias sentencias que deben pasar todas o ninguna: una sola conexión del
// pool, BEGIN ... COMMIT, y ROLLBACK si algo falla (S24, sección 8.3).
export async function enTransaccion(pool, trabajo) {
  const cliente = await pool.connect();
  try {
    await cliente.query('BEGIN');
    const resultado = await trabajo(cliente);
    await cliente.query('COMMIT');
    return resultado;
  } catch (err) {
    await cliente.query('ROLLBACK');
    throw err;
  } finally {
    cliente.release();
  }
}
