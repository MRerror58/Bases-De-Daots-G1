#!/usr/bin/env bash
# S26, parte A: pruebas de las rutas de lab.js contra la API de ejemplo.
# Requiere la API corriendo en localhost:3000 sobre la base de S24 recién
# cargada (S24-biblioteca-segura.sql y luego S24-roles-biblioteca.sql) y la
# ruta temporal /inseguro/libros de A6.
#
# Uso: bash docs-S26/parte-A/pruebas-parte-A.sh
API=${API:-http://localhost:3000}

# peticion "descripción" "esperado" MÉTODO RUTA TOKEN [CUERPO]
peticion() {
  local desc=$1 esperado=$2 metodo=$3 ruta=$4 token=$5 cuerpo=$6
  local args=(-s -o /tmp/s26_cuerpo -w '%{http_code}' -X "$metodo" "$API$ruta")
  [ -n "$token" ] && args+=(-H "Authorization: Bearer $token")
  [ -n "$cuerpo" ] && args+=(-H 'Content-Type: application/json' -d "$cuerpo")
  local codigo; codigo=$(curl "${args[@]}")
  local marca='ok '; [ "$codigo" = "$esperado" ] || marca='MAL'
  printf '%s [%s, esperado %s] %s\n      %s\n' "$marca" "$codigo" "$esperado" "$desc" \
    "$(head -c 400 /tmp/s26_cuerpo)"
}

token() {
  curl -s "$API/login" -H 'Content-Type: application/json' \
       -d "{\"usuario\":\"$1\",\"contrasena\":\"${2:-biblioteca2026}\"}" |
    sed -n 's/.*"token":"\([^"]*\)".*/\1/p'
}

MARTA=$(token marta); VALENTINA=$(token valentina); CAMILA=$(token camila)
JORGE=$(token jorge); LUCIA=$(token lucia)

echo '== A1. Devolución'
peticion 'Devolver el préstamo 7 como marta'        200 POST /prestamos/7/devolucion "$MARTA"
peticion 'La misma devolución otra vez'             422 POST /prestamos/7/devolucion "$MARTA"
peticion 'Id que no es número'                      400 POST /prestamos/abc/devolucion "$MARTA"
peticion 'Devolver como valentina (lector)'         403 POST /prestamos/3/devolucion "$VALENTINA"

echo '== A2. Historial del lector'
peticion 'valentina: Rayuela'                       200 GET /mis-prestamos "$VALENTINA"
peticion 'camila: El Aleph, en mora'                200 GET /mis-prestamos "$CAMILA"
peticion 'marta no es lectora'                      403 GET /mis-prestamos "$MARTA"

echo '== A3. Reportes'
peticion 'avisos-mora como lucia'                   200 GET /reportes/avisos-mora "$LUCIA"
peticion 'lectores-que-mas-leen como lucia'         200 GET /reportes/lectores-que-mas-leen "$LUCIA"
peticion 'Reporte que no existe'                    404 GET /reportes/libros "$LUCIA"
peticion 'Nombre que no es de la lista (tabla)'     404 GET /reportes/cuenta "$LUCIA"
peticion 'morosos como marta'                       403 GET /reportes/morosos "$MARTA"

echo '== A4. Lectores'
LAURA='{"documento":"1000000007","nombres":"Laura","apellidos":"Ríos Castaño","correo":"laura.rios@correo-ejemplo.edu.co","telefono":"3001000007"}'
OTRO='{"documento":"1000000008","nombres":"Otro","apellidos":"Lector","correo":"laura.rios@correo-ejemplo.edu.co"}'
peticion 'Crear a Laura'                            201 POST /lectores "$MARTA" "$LAURA"
peticion 'Otro lector con el mismo correo'          409 POST /lectores "$MARTA" "$OTRO"
peticion 'Modificar a Laura'                        200 PUT /lectores/1000000007 "$MARTA" "${LAURA/3001000007/3009999999}"
peticion 'Listar lectores (con en_mora)'            200 GET /lectores "$MARTA"
peticion 'Dar de baja a Laura'                      204 DELETE /lectores/1000000007 "$MARTA"
peticion 'Prestarle un libro a Laura inactiva'      422 POST /prestamos "$MARTA" '{"documento":"1000000007","id_ejemplar":10}'
peticion 'Lector que no existe'                     404 PUT /lectores/1000000099 "$MARTA" "$LAURA"

echo '== A5. Cuentas'
peticion 'Contraseña corta'                         400 POST /cuentas "$JORGE" '{"usuario":"pedro","contrasena":"corta"}'
peticion 'Crear a pedro'                            201 POST /cuentas "$JORGE" '{"usuario":"pedro","contrasena":"pedro-segura-1"}'
peticion 'Login de pedro'                           200 POST /login '' '{"usuario":"pedro","contrasena":"pedro-segura-1"}'
peticion 'Desactivar la cuenta 6 (pedro)'           200 PATCH /cuentas/6 "$JORGE" '{"activa":false}'
peticion 'Login de pedro desactivado'               401 POST /login '' '{"usuario":"pedro","contrasena":"pedro-segura-1"}'
peticion 'Cuenta 1 es lectora: no se toca'          404 PATCH /cuentas/1 "$JORGE" '{"activa":false}'
peticion 'Crear cuenta como marta'                  403 POST /cuentas "$MARTA" '{"usuario":"x","contrasena":"xxxxxxxxxx"}'
peticion 'Listar cuentas (sin hashes)'              200 GET /cuentas "$JORGE"

echo '== A6. Inyección SQL por HTTP (ruta temporal /inseguro/libros)'
inseguro() {  # inseguro "desc" esperado token q
  local codigo
  codigo=$(curl -s -o /tmp/s26_cuerpo -w '%{http_code}' -G "$API/inseguro/libros" \
           -H "Authorization: Bearer $3" --data-urlencode "q=$4")
  local marca='ok '; [ "$codigo" = "$2" ] || marca='MAL'
  printf '%s [%s, esperado %s] %s\n      %s\n' "$marca" "$codigo" "$2" "$1" "$(head -c 400 /tmp/s26_cuerpo)"
}
HACK="'; UPDATE libro SET titulo = 'HACKEADO' --"
inseguro '1. lector, q=ra: 2 libros'                         200 "$VALENTINA" 'ra'
inseguro "2. lector, q=' OR true --: los 6 libros"          200 "$VALENTINA" "' OR true --"
inseguro '3. lector, UPDATE inyectado: permiso denegado'     403 "$VALENTINA" "$HACK"
inseguro '4. bibliotecario, UPDATE inyectado: pasa'          200 "$MARTA" "$HACK"
echo '   títulos después de la fila 4:'
curl -s "$API/libros" -H "Authorization: Bearer $MARTA" | head -c 300; echo
peticion '5. bibliotecario, el mismo texto en GET /libros?q= (parametrizada)' 200 GET \
  "/libros?q=%27%3B%20UPDATE%20libro%20SET%20titulo%20%3D%20%27HACKEADO%27%20--" "$MARTA"
