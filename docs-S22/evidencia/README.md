# Evidencia del Hito 4

Pantallazos de una ejecución real contra la base de ensayo `prueba_s22`, con el
esquema del Hito 3, las cargas de S14 y `programacion.sql`. Cada script va
dentro de `BEGIN … ROLLBACK`, así que la base queda como estaba. El `.sql` de
cada imagen está al lado y se puede volver a correr:

```
docker exec -i curso_postgres psql -U curso -d prueba_s22 -f - < docs-S22/evidencia/01-procedimiento.sql
```

| Imagen | Qué se ve |
|---|---|
| [01-procedimiento.png](01-procedimiento.png) | `registrar_prestamo` registra el préstamo de *Crónica de una muerte anunciada* a Mariana (`NOTICE`), y la disponibilidad pasa de 2 a 1 (consulta antes y después) |
| [02-triggers-rechazan.png](02-triggers-rechazan.png) | Los triggers rechazan tres operaciones directas: una cuenta de rol `lector` que registra un préstamo y otra que recibe una devolución (`prestamo_validar_personal`), y una segunda copia del mismo libro para Mariana (`prestamo_un_libro_abierto`) |
| [03-devolucion.png](03-devolucion.png) | `registrar_devolucion` rechaza a una cuenta que no es bibliotecario, registra la devolución con un bibliotecario y rechaza devolverla dos veces; la disponibilidad pasa de 0 a 1 |

La salida completa de las 24 pruebas está en
[../salida-pruebas-programacion.txt](../salida-pruebas-programacion.txt).
