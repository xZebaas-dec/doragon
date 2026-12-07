# Costeo de órdenes

Micro app de una sola función: a partir del Excel de órdenes de producción, consumos y estándar de una planta pequeña, dice qué órdenes costaron más que el estándar, cuánto y por qué: material, horas o merma.

Corre entera en el navegador. El archivo no sale del equipo: no hay servidor, ni base de datos, ni llamadas de red con datos.

## Qué necesita

Un libro de Excel con tres hojas (se reconocen por nombre o, si no, por orden):

- **Órdenes**: `OP`, `PRODUCTO`, `FECHA`, `UNIDADES PLANIFICADAS`, `UNIDADES BUENAS`, `UNIDADES RECHAZADAS`, `HORAS REALES`. Rechazadas y horas pueden faltar (valen 0).
- **Consumos**: `OP`, `MATERIAL`, `CANTIDAD`, `COSTO UNITARIO`. Una fila por material consumido en cada orden. Puede estar vacía.
- **Estándar**: `PRODUCTO`, `MATERIAL`, `CANTIDAD POR UNIDAD`, `COSTO UNITARIO ESTANDAR`, `HORAS POR UNIDAD`, `TARIFA HORA`. Una fila por material de cada producto; las horas y la tarifa se toman de la primera fila del producto que las tenga.

Cada columna acepta varios nombres ("N° OP", "Artículo", "Scrap", "Insumo", "Receta"…); la lista completa está en `ESQUEMAS` de `js/lectura.js`.

## Qué calcula

| Resultado | Cómo |
|---|---|
| Costo estándar de la orden | (material por unidad × costo estándar + horas por unidad × tarifa) × unidades **buenas**. |
| Costo real | Consumos × costo unitario real + horas reales × tarifa del estándar. |
| Variación | Real menos estándar, separada en material y mano de obra. |
| Costo unitario real | Costo real entre unidades buenas: la merma lo encarece. |
| Sobrecosto total | Suma de variaciones de las órdenes con consumos registrados. |

El sobreconsumo de material y las horas excedidas se comparan contra las unidades **fabricadas** (buenas más rechazadas), porque el material se gastó en todas; la merma se juzga aparte.

## Qué revisa

| Hallazgo | Severidad | Qué significa |
|---|---|---|
| Costo unitario real sobre el estándar | Alta | La orden costó más por unidad buena que el estándar. Trae el sobrecosto de la orden. |
| Sobreconsumo de material | Alta | Más cantidad que el estándar para lo fabricado, sobre la tolerancia (5 %). |
| Precio de material distinto al estándar | Media | Se pagó más por unidad de material que el estándar (tolerancia 2 %). |
| Material fuera del estándar | Media | Un insumo que no está en la receta del producto. |
| Horas sobre el estándar | Media | Más horas que las estándar para lo fabricado (tolerancia 5 %). |
| Merma alta | Alta | Rechazadas sobre fabricadas por encima del máximo (3 %). |
| Rendimiento bajo | Media | Buenas sobre planificadas bajo el mínimo (90 %), sin que sea merma. |
| Producto sin estándar | Alta | La orden no se puede costear. |
| Orden sin consumos registrados | Media | Solo tiene mano de obra; su variación no entra en el sobrecosto total. |

## Salidas

- En pantalla: sobrecosto total y % del costo estándar, variación de material y de mano de obra, tabla por orden y por producto, detalle de hallazgos filtrable por severidad, tipo y producto.
- **Excel**: `RESUMEN`, `POR_ORDEN` (material y mano de obra, estándar y real, costo unitario), `POR_PRODUCTO`, `HALLAZGOS`.
- **CSV** de todos los hallazgos, con `sep=;` y protección contra fórmulas.
- **PDF**, con la impresión del navegador.

## Uso

Abra `index.html` desde un servidor local (por ejemplo, `python -m http.server` en la carpeta `doragon`). Con `?demo=1` se cargan los datos de ejemplo.

## Límites conocidos

- No incluye costos indirectos ni depreciación: solo material y mano de obra directa.
- La tarifa por hora se toma del estándar, también para valorar las horas reales. Si su planta paga tarifas distintas por orden, agregue la diferencia como material.
- Una orden sin consumos registrados aparece con variación negativa; se excluye del total porque es falta de registro, no ahorro.
- Los nombres de producto y material se comparan en mayúsculas y sin tildes, pero deben coincidir entre hojas: "TUBO 1"" y "TUBO 1 PULG" son materiales distintos.

## Desarrollo

```bash
npm test                # 17 tests con node --test
npm run test:coverage   # cobertura de lectura, costeo y exportar
npm run ejemplo         # escribe el Excel de ejemplo en datos-ejemplo/
```

- `js/lectura.js`: abre el libro, asigna las tres hojas, mapea alias de columnas. `parsearNumero` y `normalizarTexto` están copiados de `auditor-fletes`.
- `js/costeo.js`: reglas puras, costeo por orden, agregados por producto y CSV.
- `js/exportar.js`: arma el Excel de resultado.
- `js/datos-ejemplo.js`: el libro ficticio con problemas sembrados.
- `js/app.js`: interfaz.
- `vendor/xlsx.full.min.js`: SheetJS 0.20.3, copiado para que la carpeta funcione sola.

Los datos de ejemplo son ficticios: la planta, los productos, los materiales y las órdenes son inventados.
