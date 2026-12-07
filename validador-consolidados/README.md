# Validador de consolidados

Micro app de una sola función: revisa los Excel de facturación logística antes de enviarlos y marca lo que cambia el total facturable sin que se vea a simple vista.

Corre entera en el navegador. Los archivos no salen del equipo: no hay servidor, ni base de datos, ni llamadas de red con datos.

## Qué revisa

| Hallazgo | Severidad | Qué significa |
|---|---|---|
| Fila oculta | Alta si tiene monto | Fila escondida a mano o por el autofiltro. Se informa el monto que esconde. |
| Código solo en filas ocultas | Alta | Una PO, guía o servicio que existe solo en filas ocultas. |
| Duplicado en la misma hoja | Alta si tiene monto | Fila idéntica a otra, sin contar MES, QUINCENA, PERIODO ni SEMANA. |
| Repetida en otra hoja o archivo | Alta si tiene monto | La misma fila en otra hoja con las mismas columnas (por ejemplo, un viaje cobrado en 1Q y otra vez en 2Q). |
| Hoja copiada de otro archivo | Media | Casi toda la hoja (90% o más) coincide con otra. Suele ser una tabla de parámetros; si es facturación, se cobró dos veces. Su monto se muestra aparte ("En hojas copiadas"), no dentro del monto en riesgo. |
| Fecha fuera de la quincena | Media | La fecha no cae en la quincena declarada, está a más de un mes del mes declarado (con el año, si el nombre del archivo lo trae) o está en cero (Excel la muestra como 1899). Un hallazgo por hoja, agrupado. |
| Filas sin monto | Media | Filas con datos pero sin número en la columna de monto. |
| Autofiltro activo | Media (baja si no esconde nada) | La hoja tiene un filtro aplicado. |
| Filas vacías | Baja | Vacías entre los datos o al final del rango usado. |
| Hoja oculta | Media si tiene montos; si no, baja | Se informa una vez, con cuántas filas tiene y cuánto suman. No se revisa fila por fila. |

El **monto en riesgo** suma cada fila con hallazgo alto una sola vez: lo oculto más lo cobrado dos veces.

Los duplicados se marcan, no se borran: el Excel revisado los deja en la hoja LIMPIO con la columna REVISAR.

## Cómo detecta las columnas

- **Encabezado:** la fila con más nombres de columna entre las primeras 20. Así se saltan las filas de título.
- **Monto:** por nombre, en este orden: TOTAL OC, TOTAL ADIDAS, TOTAL FLETE, TOTAL FETE, VENTA, TOTAL, MONTO, IMPORTE. Si no encuentra ninguno, usa la última columna que empiece con TOTAL o mencione venta, flete, importe o monto. **Se puede corregir por hoja desde la tabla del semáforo.**
- **Fecha:** FECHA DE ENTREGA, FECHA, FECHA DE REPARTO, FECHA DE CARGA… o la primera columna que empiece con FECHA.
- **Código:** PO, OC, N° SERVICIO, GUÍA, DN, PEDIDO.
- **Quincena y mes:** de las columnas QUINCENA y MES. Si la hoja no las tiene, del nombre del archivo ("1C", "2Q", "del 16 al 31", "Abril").

Las filas de total del propio Excel (TOTAL, TOTAL GENERAL, SUBTOTAL) no suman ni se comparan. Las filas sin monto no se comparan como duplicadas. En un consolidado real de 81 mil filas, 22 mil eran líneas de solo código; contarlas habría dado 10 mil duplicados falsos.

## Salidas

- **Semáforo por archivo y hoja**, con el total real, lo oculto y los hallazgos.
- **Excel revisado:** RESUMEN, HALLAZGOS y una hoja LIMPIO por cada tipo de tabla. Las hojas con las mismas columnas (Resguardos 1Q y 2Q) van juntas. LIMPIO deja solo las filas visibles y con datos, y no incluye las hojas ocultas.
- **CSV** con todos los hallazgos (no depende del filtro de pantalla), separado por punto y coma, con protección contra fórmulas.
- **PDF**, con la impresión del navegador.

## Uso

Abra `index.html` desde un servidor local (por ejemplo, `python -m http.server` en la carpeta `doragon`). Con `?demo=1` se cargan los datos de ejemplo.

Un consolidado de 80 mil filas tarda unos 25 segundos en leerse: SheetJS tiene que leer los estilos para saber qué filas están ocultas.

## Límites conocidos

- Un cargo fijo idéntico cada quincena (sin fecha ni código que lo distinga) aparece como repetido entre archivos. Revise esos casos antes de reclamar.
- Un monto escrito como texto "1.250" se lee como 1,25 (igual que en el auditor de fletes). Los montos guardados como número no tienen este problema.
- El encabezado se elige por cantidad de nombres de columna. Si una fila de título tiene más textos que el encabezado real, corrija la columna de monto en el semáforo o quite la fila de título.

## Desarrollo

```bash
npm test                # 36 tests con node --test
npm run test:coverage   # cobertura de lectura, validaciones y exportar
npm run ejemplo         # escribe los 3 Excel de ejemplo en datos-ejemplo/
```

- `js/lectura.js`: abre el libro y detecta el encabezado, las columnas y las filas ocultas. Funciona en el navegador y en Node.
- `js/validaciones.js`: reglas puras, el resumen y el CSV.
- `js/exportar.js`: arma el Excel revisado.
- `js/datos-ejemplo.js`: los libros ficticios con problemas sembrados. Los usan la demo, los tests y el script.
- `js/app.js`: interfaz.
- `vendor/xlsx.full.min.js`: SheetJS 0.20.3, copiado de `auditor-fletes/vendor/` para que la carpeta funcione sola.

Los datos de ejemplo son ficticios: la cuenta, las PO, las placas y los conductores son inventados.
