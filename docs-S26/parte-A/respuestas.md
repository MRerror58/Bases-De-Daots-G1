# S26, parte A: completar la API de la biblioteca

Grupo 1 · Proyecto Biblioteca

Las rutas nuevas están en [`lab.js`](lab.js). Ese archivo va en `src/rutas/lab.js` de la API de ejemplo y se registra en `src/app.js` antes del 404, con `import { rutasLab } from './rutas/lab.js'` y `app.use(rutasLab)`. Las pruebas son [`pruebas-parte-A.sh`](pruebas-parte-A.sh) y su salida está en [`salida-pruebas-parte-A.txt`](salida-pruebas-parte-A.txt). Las 32 peticiones dieron el código esperado, con la base de S24 recién cargada.

## A1. Devolución

Los resultados fueron 200 con `fecha_devolucion` de hoy, luego 422 (`El préstamo 7 no existe o ya fue devuelto`), 400 con `abc` (SQLSTATE `22P02`) y 403 para la lectora.

**¿Por qué `POST /prestamos/7/devolucion` y no `PUT` ni `DELETE`?** La devolución no reemplaza el préstamo, así que no es un `PUT`. Tampoco lo borra: el préstamo es historia, y el reporte de lectores que más leen cuenta los devueltos, así que no es un `DELETE`. Es una acción con reglas sobre un préstamo que ya existe, y esas acciones se modelan con `POST` sobre una sub-ruta. Como `POST` no es idempotente, repetir la petición no devuelve el libro dos veces: la segunda da 422.

## A2. Historial del lector

`valentina` ve solo *Rayuela*, y `camila` ve *El Aleph* con `en_mora: true`. El documento sale de `req.sesion.documento`.

**¿Qué problema tendría `GET /lectores/:documento/prestamos` abierto al lector?** Todos los lectores usan el mismo rol, `s24_lector`, así que la base no distingue a un lector de otro. Con esa ruta, bastaría cambiar el número de la URL para ver el historial de otra persona. Por eso el historial se pide sin parámetro y la API pone el documento de la sesión.

## A3. Reportes

`avisos-mora` devuelve a Camila con *El Aleph*, 11 días, su correo y su teléfono. `lectores-que-mas-leen` devuelve a Mariana con 2. `/reportes/libros` da 404 y la bibliotecaria recibe 403. El nombre de la vista sale del objeto `reportes` (una lista blanca): lo que manda el cliente solo sirve como llave. Por eso `/reportes/cuenta`, que intenta leer la tabla de cuentas, también da 404, y la consulta ni siquiera llega a la base.

## A4. Lectores

Crear a Laura da 201. Un lector con el mismo correo da 409 (`Key (correo)=… already exists`). La baja da 204, y prestarle un libro después da 422 (`El lector 1000000007 está inactivo`). `GET /lectores` usa `en_mora(documento)`, que `S24-roles-biblioteca.sql` ya le permite al bibliotecario.

## A5. Cuentas

Los resultados fueron 400 con la contraseña corta, 201 sin el hash en la respuesta, login 200, `PATCH` 200, login 401 con la cuenta desactivada y 404 para la cuenta 1, que es de una lectora.

**El hash de `pedro`** empieza por `$2b$10$`: `2b` es la versión de bcrypt y `10` el costo (2^10 rondas). Lo que sigue es el salt de 22 caracteres y luego el hash. **Dos cuentas con la misma contraseña tienen hashes distintos**, porque `bcrypt.hash` genera un salt nuevo cada vez. Se comprobó en el contenedor:

```
$2b$10$3IJlN9FWjqdob1ihbzXIwe9h1X8MMmc6oF3.nJeCGhyzeOGWasXVG
$2b$10$6jHWOKrt.sD8403F1JH6h./yeCrj/JogGfAgKgxVOsYkiUnDOcUS6
iguales: false · bcrypt.compare con cada uno: true, true
```

## A6. Inyección SQL por HTTP

| # | Perfil | `q` | Resultado |
|---|---|---|---|
| 1 | lector | `ra` | 200: *Pedro Páramo* y *Rayuela* |
| 2 | lector | `' OR true --` | 200: los 6 libros |
| 3 | lector | `'; UPDATE libro SET titulo = 'HACKEADO' --` | 403: `permission denied for table libro` |
| 4 | bibliotecario | el mismo | 200, y los 6 títulos quedaron en `HACKEADO` |
| 5 | bibliotecario | el mismo, en `GET /libros?q=` | 200, `[]`, y nada cambia |

- **(a) ¿Por qué se ejecutaron dos sentencias en la fila 4?** La ruta llama `query(texto)` sin parámetros. Así `pg` usa el protocolo simple de PostgreSQL, que acepta varias sentencias separadas por `;` en el mismo texto y devuelve un arreglo de resultados: el `SELECT` y el `UPDATE`. Por eso la respuesta es `[[…], []]`. Con parámetros, `pg` usa el protocolo extendido, que solo acepta una sentencia.
- **(b) ¿Qué barrera detuvo la fila 3 y por qué no basta?** La detuvo el mínimo privilegio: `s24_lector` no tiene `UPDATE` sobre `libro`. Como todo el texto corre en una sola transacción implícita, el error deshizo también el `SELECT` y la respuesta fue 403. Pero no basta: la fila 2 funcionó y dejó expuesto todo lo que el rol sí puede leer, y la fila 4 funcionó con un rol que sí puede escribir. Los permisos limitan el daño, pero no arreglan la ruta.
- **(c) ¿Qué buscó PostgreSQL en la fila 5?** Títulos o autores que contuvieran literalmente el texto `'; UPDATE libro SET titulo = 'HACKEADO' --`. Con `$1`, ese texto es un valor y no código. No hay ningún libro así, por eso devolvió cero filas.

Al terminar se borró la ruta `/inseguro/libros` (ahora responde 404) y se recargaron los dos scripts de S24, en orden.
