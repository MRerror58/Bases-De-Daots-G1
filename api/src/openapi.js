// Documentación OpenAPI 3: swagger-jsdoc arma el documento con esta definición
// general y los comentarios @openapi de cada ruta. Scalar lo muestra en /docs.
import swaggerJSDoc from 'swagger-jsdoc';
import { fileURLToPath } from 'node:url';

const archivos = [
  fileURLToPath(new URL('./auth.js', import.meta.url)),
  fileURLToPath(new URL('./rutas/*.js', import.meta.url)),
];

function respuesta(descripcion) {
  return {
    description: descripcion,
    content: { 'application/json': { schema: { $ref: '#/components/schemas/Error' } } },
  };
}

export const especificacion = swaggerJSDoc({
  definition: {
    openapi: '3.0.3',
    info: {
      title: 'API del Proyecto Biblioteca (Grupo 1)',
      version: '1.0.0',
      description:
        'Hito 5. Para probar: `POST /login` y usar el token como *Bearer*. Cuentas de prueba ' +
        '(después de correr `datos-api.sql`): `marta` (bibliotecario), `jorge` (administrador) y ' +
        '`lucia` (auditor), contraseña `biblioteca2026`; los lectores entran con su documento ' +
        'como usuario y como contraseña, por ejemplo `1000000003` / `1000000003`.',
    },
    servers: [{ url: '/' }],
    security: [{ token: [] }],
    tags: [
      { name: 'Sesión' }, { name: 'Libros' }, { name: 'Lectores' },
      { name: 'Préstamos' }, { name: 'Reportes' }, { name: 'Cuentas' },
    ],
    components: {
      securitySchemes: {
        token: { type: 'http', scheme: 'bearer' },
      },
      parameters: {
        Isbn: {
          in: 'path', name: 'isbn', required: true,
          schema: { type: 'string', pattern: '^[0-9]{13}$' }, example: '9780000000007',
        },
        Documento: {
          in: 'path', name: 'documento', required: true,
          schema: { type: 'string', pattern: '^[0-9]{6,15}$' }, example: '1000000006',
        },
        Id: {
          in: 'path', name: 'id', required: true,
          schema: { type: 'integer' }, example: 9,
        },
      },
      schemas: {
        Error: {
          type: 'object',
          properties: {
            error: { type: 'string' },
            detalle: { type: 'string' },
          },
        },
        LibroCatalogo: {
          type: 'object',
          properties: {
            isbn: { type: 'string', example: '9780000000007' },
            titulo: { type: 'string', example: 'Ficciones' },
            autores: { type: 'string', example: 'Jorge Luis Borges' },
            categoria: { type: 'string', example: 'Cuento' },
            editorial: { type: 'string', nullable: true },
            anio_publicacion: { type: 'integer', example: 1944 },
            ejemplares: { type: 'integer', example: 3 },
            disponibles: { type: 'integer', example: 2 },
          },
        },
        LibroNuevo: {
          type: 'object',
          required: ['isbn', 'titulo', 'autores', 'categoria', 'anio_publicacion'],
          properties: {
            isbn: { type: 'string', pattern: '^[0-9]{13}$', example: '9789580000001' },
            titulo: { type: 'string', example: 'La vorágine' },
            autores: {
              type: 'array', minItems: 1, items: { type: 'string' },
              example: ['José Eustasio Rivera'],
              description: 'Nombres de los autores; los que no existen se crean',
            },
            categoria: { type: 'string', example: 'Novela', description: 'Se crea si no existe' },
            editorial: { type: 'string', nullable: true, example: 'Editorial Panamericana' },
            anio_publicacion: { type: 'integer', example: 1924 },
            ejemplares: { type: 'integer', minimum: 0, maximum: 50, default: 1, example: 2 },
          },
        },
        LibroCambio: {
          type: 'object',
          required: ['titulo', 'autores', 'categoria', 'anio_publicacion'],
          properties: {
            titulo: { type: 'string', example: 'La vorágine (edición crítica)' },
            autores: { type: 'array', minItems: 1, items: { type: 'string' }, example: ['José Eustasio Rivera'] },
            categoria: { type: 'string', example: 'Novela' },
            editorial: { type: 'string', nullable: true },
            anio_publicacion: { type: 'integer', example: 1924 },
          },
        },
        Lector: {
          type: 'object',
          properties: {
            documento: { type: 'string', example: '1000000006' },
            nombres: { type: 'string', example: 'Sebastián' },
            apellidos: { type: 'string', example: 'González Morales' },
            correo: { type: 'string', example: 'sebastian.gonzalez@correo-ejemplo.edu.co' },
            telefono: { type: 'string', nullable: true },
            direccion: { type: 'string', nullable: true },
            activo: { type: 'boolean' },
            en_mora: { type: 'boolean' },
            prestamos_abiertos: { type: 'integer' },
          },
        },
        LectorNuevo: {
          type: 'object',
          required: ['usuario', 'documento', 'nombres', 'apellidos', 'correo'],
          properties: {
            usuario: {
              type: 'string', example: 'lector.prueba',
              description: 'Cuenta de perfil lector ya creada por el administrador (POST /cuentas)',
            },
            documento: { type: 'string', example: '1000000099' },
            nombres: { type: 'string', example: 'Laura' },
            apellidos: { type: 'string', example: 'Rios Castano' },
            correo: { type: 'string', example: 'laura.rios@correo-ejemplo.edu.co' },
            telefono: { type: 'string', nullable: true, example: '3001000099' },
            direccion: { type: 'string', nullable: true },
          },
        },
        LectorCambio: {
          type: 'object',
          required: ['nombres', 'apellidos', 'correo'],
          properties: {
            nombres: { type: 'string', example: 'Laura' },
            apellidos: { type: 'string', example: 'Rios Castano' },
            correo: { type: 'string', example: 'laura.rios@correo-ejemplo.edu.co' },
            telefono: { type: 'string', nullable: true, example: '3009999999' },
            direccion: { type: 'string', nullable: true },
          },
        },
        Prestamo: {
          type: 'object',
          properties: {
            id_prestamo: { type: 'integer' },
            documento: { type: 'string' },
            lector: { type: 'string' },
            isbn: { type: 'string' },
            titulo: { type: 'string' },
            id_ejemplar: { type: 'integer' },
            fecha_prestamo: { type: 'string', format: 'date' },
            fecha_vencimiento: { type: 'string', format: 'date' },
            fecha_devolucion: { type: 'string', format: 'date', nullable: true },
            estado: { type: 'string', enum: ['activo', 'vencido', 'devuelto'] },
          },
        },
        Cuenta: {
          type: 'object',
          properties: {
            id_usuario: { type: 'integer' },
            nombre_usuario: { type: 'string' },
            rol: { type: 'string', enum: ['lector', 'bibliotecario', 'administrador', 'auditor'] },
            activo: { type: 'boolean' },
            fecha_creacion: { type: 'string', format: 'date-time' },
          },
        },
      },
      responses: {
        Invalido: respuesta('Datos inválidos (400)'),
        NoAutenticado: respuesta('Falta iniciar sesión o las credenciales no son válidas (401)'),
        Prohibido: respuesta('El perfil no puede hacer esta operación (403)'),
        NoEncontrado: respuesta('No existe (404)'),
        Conflicto: respuesta('Choca con datos existentes: clave repetida o en uso (409)'),
        ReglaNegocio: respuesta('Viola una regla de negocio de la base de datos (422)'),
      },
    },
  },
  apis: archivos,
});
