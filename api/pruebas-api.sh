#!/usr/bin/env bash
# Batería de pruebas de la API del proyecto (Hito 5): para cada perfil,
# peticiones que deben pasar y que deben fallar con 400, 401, 403, 404, 409
# o 422. Cada línea dice "ok" si el código HTTP es el esperado.
#
# Antes de correrla, base lista (ver README, sección "API"):
#   docker compose exec postgres psql -U curso -d curso -f /scripts/datos-api.sql
# y la API corriendo en localhost:3000.
#
# Uso (desde la raíz del repositorio):  bash api/pruebas-api.sh
API=${API:-http://localhost:3000}
CUERPO=$(mktemp)
BIEN=0; MAL=0

# peticion "descripción" esperado MÉTODO RUTA TOKEN [CUERPO_JSON]
# El cuerpo va por stdin (--data-binary @-) para que las tildes lleguen en UTF-8.
peticion() {
  local desc=$1 esperado=$2 metodo=$3 ruta=$4 token=$5 cuerpo=$6
  local args=(-s -o "$CUERPO" -w '%{http_code}' -X "$metodo" "$API$ruta")
  [ -n "$token" ] && args+=(-H "Authorization: Bearer $token")
  local codigo
  if [ -n "$cuerpo" ]; then
    codigo=$(printf '%s' "$cuerpo" | curl "${args[@]}" -H 'Content-Type: application/json' --data-binary @-)
  else
    codigo=$(curl "${args[@]}")
  fi
  local marca='ok '
  if [ "$codigo" = "$esperado" ]; then BIEN=$((BIEN + 1)); else marca='MAL'; MAL=$((MAL + 1)); fi
  printf '%s [%s, esperado %s] %s %s · %s\n      %s\n' "$marca" "$codigo" "$esperado" \
    "$metodo" "$ruta" "$desc" "$(head -c 300 "$CUERPO")"
}

# Valor de un campo de la última respuesta (JSON plano)
campo() { sed -n "s/.*\"$1\":\"\{0,1\}\([^\",}]*\).*/\1/p" "$CUERPO" | head -1; }

token() {
  printf '{"usuario":"%s","contrasena":"%s"}' "$1" "$2" |
    curl -s "$API/login" -H 'Content-Type: application/json' --data-binary @- |
    sed -n 's/.*"token":"\([^"]*\)".*/\1/p'
}

MARTA=$(token marta biblioteca2026)          # bibliotecario
JORGE=$(token jorge biblioteca2026)          # administrador
LUCIA=$(token lucia biblioteca2026)          # auditor
VALENTINA=$(token 1000000003 1000000003)     # lector (Valentina)
CAMILA=$(token 1000000005 1000000005)        # lector (Camila)

echo '================================ Sesión'
peticion 'Contraseña equivocada'                      401 POST /login '' '{"usuario":"marta","contrasena":"otra"}'
peticion 'Usuario que no existe (mismo mensaje)'      401 POST /login '' '{"usuario":"nadie","contrasena":"otra"}'
peticion 'Falta la contraseña'                        400 POST /login '' '{"usuario":"marta"}'
peticion 'JSON mal formado'                           400 POST /login '' '{"usuario":'
peticion 'Login de una lectora (documento/documento)' 200 POST /login '' '{"usuario":"1000000003","contrasena":"1000000003"}'
peticion 'Quién soy'                                  200 GET /sesion "$MARTA"
peticion 'Catálogo sin token'                         401 GET /libros ''
peticion 'Token inventado'                            401 GET /libros 'no-es-un-token'
peticion 'Ruta que no existe'                         404 GET /nada "$MARTA"

echo '================================ Libros'
LIBRO='{"isbn":"9789580000001","titulo":"La vorágine","autores":["Autora de Prueba","Gabriel García Márquez"],"categoria":"Novela","anio_publicacion":1924,"ejemplares":2}'
peticion 'Lectora busca "borges"'                     200 GET '/libros?q=borges' "$VALENTINA"
peticion 'Un libro'                                   200 GET /libros/9780000000007 "$VALENTINA"
peticion 'Libro que no existe'                        404 GET /libros/9780000000099 "$VALENTINA"
peticion 'Auditora no ve el catálogo'                 403 GET /libros "$LUCIA"
peticion 'Lectora intenta crear un libro'             403 POST /libros "$VALENTINA" "$LIBRO"
peticion 'Bibliotecaria crea un libro con 2 copias'   201 POST /libros "$MARTA" "$LIBRO"
peticion 'El mismo ISBN otra vez'                     409 POST /libros "$MARTA" "$LIBRO"
peticion 'ISBN de 5 dígitos (CHECK)'                  400 POST /libros "$MARTA" '{"isbn":"97800","titulo":"X","autores":["Y"],"categoria":"Novela","anio_publicacion":2000}'
peticion 'Sin autores'                                400 POST /libros "$MARTA" '{"isbn":"9789580000002","titulo":"X","autores":[],"categoria":"Novela","anio_publicacion":2000}'
peticion 'Año que no es número'                       400 POST /libros "$MARTA" '{"isbn":"9789580000002","titulo":"X","autores":["Y"],"categoria":"Novela","anio_publicacion":"mil"}'
peticion 'Año fuera de rango (CHECK)'                 400 POST /libros "$MARTA" '{"isbn":"9789580000002","titulo":"X","autores":["Y"],"categoria":"Novela","anio_publicacion":1200}'
peticion 'Sin título (NOT NULL)'                      400 POST /libros "$MARTA" '{"isbn":"9789580000002","autores":["Y"],"categoria":"Novela","anio_publicacion":2000}'
peticion 'Modificar el libro (un solo autor)'         200 PUT /libros/9789580000001 "$MARTA" '{"titulo":"La vorágine (edición crítica)","autores":["Autora de Prueba"],"categoria":"Novela","anio_publicacion":1924}'
peticion 'Modificar un libro que no existe'           404 PUT /libros/9780000000099 "$MARTA" '{"titulo":"X","autores":["Y"],"categoria":"Novela","anio_publicacion":2000}'
peticion 'Agregar un ejemplar'                        201 POST /libros/9789580000001/ejemplares "$MARTA" '{"cantidad":1}'
peticion 'Cantidad inválida'                          400 POST /libros/9789580000001/ejemplares "$MARTA" '{"cantidad":0}'
peticion 'Dar de baja el libro'                       204 DELETE /libros/9789580000001 "$MARTA"
peticion 'Darlo de baja otra vez'                     404 DELETE /libros/9789580000001 "$MARTA"
peticion 'Ya no aparece en el catálogo'               404 GET /libros/9789580000001 "$MARTA"

echo '================================ Préstamos'
peticion 'Préstamo a Sebastián'                       201 POST /prestamos "$MARTA" '{"documento":"1000000006","isbn":"9780000000001"}'
ID_PRESTAMO=$(campo id_prestamo)
peticion 'Otra copia del mismo libro (TRIGGER)'       422 POST /prestamos "$MARTA" '{"documento":"1000000006","isbn":"9780000000001"}'
peticion 'Segundo préstamo de Sebastián'              201 POST /prestamos "$MARTA" '{"documento":"1000000006","isbn":"9780000000002"}'
peticion 'Tercero'                                    201 POST /prestamos "$MARTA" '{"documento":"1000000006","isbn":"9780000000006"}'
peticion 'Cuarto: ya tiene 3 abiertos'                422 POST /prestamos "$MARTA" '{"documento":"1000000006","isbn":"9780000000008"}'
peticion 'Camila está en mora'                        422 POST /prestamos "$MARTA" '{"documento":"1000000005","isbn":"9780000000002"}'
peticion 'Lector que no existe'                       422 POST /prestamos "$MARTA" '{"documento":"1000000099","isbn":"9780000000002"}'
peticion 'Libro dado de baja'                         422 POST /prestamos "$MARTA" '{"documento":"1000000001","isbn":"9789580000001"}'
peticion 'Falta el ISBN'                              400 POST /prestamos "$MARTA" '{"documento":"1000000001"}'
peticion 'La lectora no puede prestar'                403 POST /prestamos "$VALENTINA" '{"documento":"1000000003","isbn":"9780000000002"}'
peticion 'Préstamos vencidos'                         200 GET '/prestamos?estado=vencido' "$MARTA"
peticion 'Préstamos abiertos de Sebastián'            200 GET '/prestamos?abiertos=true&documento=1000000006' "$MARTA"
peticion 'Estado que no existe'                       400 GET '/prestamos?estado=perdido' "$MARTA"
peticion 'Un préstamo'                                200 GET "/prestamos/$ID_PRESTAMO" "$MARTA"
peticion 'Id que no es número'                        400 GET /prestamos/abc "$MARTA"
peticion 'Préstamo que no existe'                     404 GET /prestamos/9999 "$MARTA"
peticion 'Devolución'                                 200 POST "/prestamos/$ID_PRESTAMO/devolucion" "$MARTA"
peticion 'La misma devolución otra vez'               422 POST "/prestamos/$ID_PRESTAMO/devolucion" "$MARTA"
peticion 'Devolución con id inválido'                 400 POST /prestamos/abc/devolucion "$MARTA"
peticion 'La lectora no puede recibir devoluciones'   403 POST /prestamos/9/devolucion "$VALENTINA"
peticion 'Historial de Valentina (sesión)'            200 GET /mis-prestamos "$VALENTINA"
peticion 'Historial de Camila (sesión)'               200 GET /mis-prestamos "$CAMILA"
peticion 'La bibliotecaria no tiene préstamos propios' 403 GET /mis-prestamos "$MARTA"

echo '================================ Cuentas'
peticion 'Listar bibliotecarios'                      200 GET '/cuentas?rol=bibliotecario' "$JORGE"
peticion 'Contraseña corta'                           400 POST /cuentas "$JORGE" '{"usuario":"pedro","contrasena":"corta"}'
peticion 'Perfil que no existe'                       400 POST /cuentas "$JORGE" '{"usuario":"pedro","contrasena":"pedro-segura-1","rol":"jefe"}'
peticion 'Crear a pedro (bibliotecario)'              201 POST /cuentas "$JORGE" '{"usuario":"pedro","contrasena":"pedro-segura-1"}'
ID_PEDRO=$(campo id_usuario)
peticion 'Pedro otra vez'                             409 POST /cuentas "$JORGE" '{"usuario":"pedro","contrasena":"pedro-segura-1"}'
peticion 'Login de pedro'                             200 POST /login '' '{"usuario":"pedro","contrasena":"pedro-segura-1"}'
peticion 'Desactivar a pedro'                         200 PATCH "/cuentas/$ID_PEDRO" "$JORGE" '{"activo":false}'
peticion 'Login de pedro desactivado'                 401 POST /login '' '{"usuario":"pedro","contrasena":"pedro-segura-1"}'
peticion 'Reactivarlo con contraseña nueva'           200 PATCH "/cuentas/$ID_PEDRO" "$JORGE" '{"activo":true,"contrasena":"otra-clave-22"}'
peticion 'Login con la contraseña nueva'              200 POST /login '' '{"usuario":"pedro","contrasena":"otra-clave-22"}'
peticion 'PATCH sin nada que cambiar'                 400 PATCH "/cuentas/$ID_PEDRO" "$JORGE" '{}'
peticion 'Cuenta que no existe'                       404 PATCH /cuentas/99999 "$JORGE" '{"activo":false}'
peticion 'Cuenta de lector para Laura'                201 POST /cuentas "$JORGE" '{"usuario":"lector.prueba","contrasena":"laura-2026-x","rol":"lector"}'
peticion 'La bibliotecaria no crea cuentas'           403 POST /cuentas "$MARTA" '{"usuario":"x","contrasena":"xxxxxxxxxx"}'

echo '================================ Lectores'
LAURA='{"usuario":"lector.prueba","documento":"1000000099","nombres":"Laura","apellidos":"Ríos Castaño","correo":"laura.rios@correo-ejemplo.edu.co","telefono":"3001000099"}'
peticion 'Buscar "gomez"'                             200 GET '/lectores?q=gomez' "$MARTA"
peticion 'Un lector (con mora y abiertos)'            200 GET /lectores/1000000004 "$MARTA"
peticion 'Lector que no existe'                       404 GET /lectores/1000000099 "$MARTA"
peticion 'La lectora no ve a los lectores'            403 GET /lectores "$VALENTINA"
peticion 'Registrar a Laura'                          201 POST /lectores "$MARTA" "$LAURA"
peticion 'La misma cuenta para otro lector'           409 POST /lectores "$MARTA" "${LAURA/1000000099/1000000098}"
peticion 'Cuenta que no es de lector'                 422 POST /lectores "$MARTA" '{"usuario":"marta","documento":"1000000098","nombres":"X","apellidos":"Y","correo":"x@correo-ejemplo.edu.co"}'
peticion 'Correo inválido (CHECK)'                    400 PUT /lectores/1000000099 "$MARTA" '{"nombres":"Laura","apellidos":"Ríos","correo":"no-es-correo"}'
peticion 'Correo de otra lectora'                     409 PUT /lectores/1000000099 "$MARTA" '{"nombres":"Laura","apellidos":"Ríos","correo":"MARIANA.GOMEZ@correo-ejemplo.edu.co"}'
peticion 'Modificar a Laura'                          200 PUT /lectores/1000000099 "$MARTA" '{"nombres":"Laura","apellidos":"Ríos Castaño","correo":"laura.rios@correo-ejemplo.edu.co","telefono":"3009999999"}'
peticion 'Modificar un lector que no existe'          404 PUT /lectores/1000000098 "$MARTA" '{"nombres":"X","apellidos":"Y","correo":"x@correo-ejemplo.edu.co"}'
peticion 'Dar de baja a Laura'                        204 DELETE /lectores/1000000099 "$MARTA"
peticion 'Darla de baja otra vez'                     404 DELETE /lectores/1000000099 "$MARTA"
peticion 'Prestarle a Laura inactiva'                 422 POST /prestamos "$MARTA" '{"documento":"1000000099","isbn":"9780000000002"}'
peticion 'Historial de Camila (bibliotecaria)'        200 GET /lectores/1000000005/prestamos "$MARTA"

echo '================================ Reportes'
peticion 'Lista de reportes'                          200 GET /reportes "$LUCIA"
peticion 'Libros de auditoría por página'             200 GET '/tablas/auditoria-libros?pagina=2&limite=6' "$LUCIA"
peticion 'Usuarios y fichas de auditoría'             200 GET '/tablas/auditoria-usuarios?limite=20' "$LUCIA"
if grep -Eiq '"(contrasena|contrasena_hash|password)"[[:space:]]*:' "$CUERPO"; then
  echo 'MAL La respuesta incluye credenciales'
  MAL=$((MAL + 1))
fi
peticion 'Mínimo de seis filas'                       400 GET '/tablas/auditoria-libros?limite=5' "$LUCIA"
peticion 'Máximo de veinte filas'                     400 GET '/tablas/auditoria-usuarios?limite=21' "$LUCIA"
peticion 'La auditora no gestiona cuentas'            403 GET /tablas/cuentas "$LUCIA"
peticion 'El lector no accede al directorio'          403 GET /tablas/auditoria-usuarios "$VALENTINA"
peticion 'Libros más prestados'                       200 GET /reportes/top-libros "$LUCIA"
peticion 'Lectores que más leen'                      200 GET /reportes/lectores-que-mas-leen "$LUCIA"
peticion 'Morosos'                                    200 GET /reportes/morosos "$LUCIA"
peticion 'Avisos de mora'                             200 GET /reportes/avisos-mora "$LUCIA"
peticion 'Reporte que no existe'                      404 GET /reportes/libros "$LUCIA"
peticion 'Nombre de una tabla (lista blanca)'         404 GET /reportes/usuario "$LUCIA"
peticion 'La bibliotecaria no ve reportes'            403 GET /reportes/morosos "$MARTA"

echo
echo "Resultado: $BIEN como se esperaba, $MAL distintas"
rm -f "$CUERPO"
[ "$MAL" -eq 0 ]
