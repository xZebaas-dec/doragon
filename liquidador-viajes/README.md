# Liquidador de viajes

Micro app de una sola función: a partir del Excel de viajes de una flota de carga, dice cuánto dejó cada viaje, cada unidad y cada conductor, qué facturar con IGV y detracción, y qué revisar antes de cobrar.

Corre entera en el navegador. El archivo no sale del equipo: no hay servidor, ni base de datos, ni llamadas de red con datos.

Sirve a dos lados de la misma operación: al transportista de 1 a 5 unidades que liquida su mes, y al cargador que paga flota propia o tercera y quiere ver qué le cuesta cada viaje.

## Qué necesita

Una hoja con **una fila por viaje**: `FECHA`, `PLACA`, `CONDUCTOR`, `ORIGEN`, `DESTINO`, `CLIENTE`, `GUIA`, `FLETE` (sin IGV), `PEAJES`, `COMBUSTIBLE`, `VIATICOS`, `OTROS` y, si ya los tiene, `COBRADO` y `DETRACCION DEPOSITADA`. Obligatorias solo fecha, placa, origen y destino; los gastos que falten valen cero. Cada columna acepta varios nombres ("Unidad", "Chofer", "Tarifa", "Gasolina", "Guía de remisión"…); la lista está en `ESQUEMA` de `js/lectura.js`.

## Qué calcula

| Resultado | Cómo |
|---|---|
| Margen por viaje | Flete menos peajes, combustible, viáticos y otros. |
| Por unidad y por conductor | Viajes, flete, gastos, margen y % de margen. |
| Qué facturar | Flete, IGV 18 %, total, detracción 4 % sobre el total cuando supera S/ 400, y neto a cobrar. Con el régimen "sin IGV" el total es el flete. |
| Detracción | Esperada contra depositada, en el periodo. |

## Qué revisa

| Hallazgo | Severidad | Qué significa |
|---|---|---|
| Viaje sin flete | Alta | Gastos sin ingreso que los cubra. No entra en el flete, sí en los gastos. |
| Gastos mayores que el flete | Alta | El viaje dio pérdida. |
| Margen bajo | Media | Bajo el mínimo configurable (15 % por defecto). |
| Combustible o viáticos fuera de lo normal | Media | Más de 1,5 veces la mediana de la misma ruta, con al menos 3 viajes en ella. |
| Guía repetida | Alta | La misma guía en dos filas: un viaje cobrado dos veces o una guía mal copiada. |
| Detracción sin depósito / de menos | Alta | Se juzga solo lo ya cobrado. |
| Cobrado menos que el total | Media | Diferencia mayor a S/ 1 entre lo cobrado y flete + IGV. |
| Viaje sin cobrar | Media | Sin cobro registrado pasados los días configurados (30). |
| Fechas fuera del periodo | Baja | Un solo aviso por hoja con las filas cuyo mes no es el del corte. |

## Salidas

- En pantalla: margen neto y % del flete, bloque de facturación, tablas por unidad y por conductor, detalle de hallazgos filtrable por severidad, tipo y placa.
- **Excel**: `RESUMEN`, `POR_UNIDAD`, `POR_CONDUCTOR`, `A_FACTURAR` (flete, IGV, detracción, neto, cobrado y depositado por viaje), `HALLAZGOS`.
- **CSV** de todos los hallazgos, separado por punto y coma, con `sep=;` y protección contra fórmulas.
- **PDF**, con la impresión del navegador.

## Uso

Abra `index.html` desde un servidor local (por ejemplo, `python -m http.server` en la carpeta `doragon`). Con `?demo=1` se cargan los datos de ejemplo, con fecha de corte fija al 30/11/2026.

## Límites conocidos

- Las tasas (IGV 18 %, detracción 4 %, umbral S/ 400) son constantes en `OPCIONES_POR_DEFECTO` de `js/liquidacion.js`. Son las vigentes al escribir la herramienta; confírmelas con el contador. No aplica las tablas de valor referencial del MTC.
- El flete se asume sin IGV. Si su hoja trae el total con IGV, elija el régimen "sin IGV" y lea el total como flete.
- Los gastos atípicos se comparan por ruta exacta (origen y destino normalizados). "LIMA - ICA" y "Lima - Ica" son la misma ruta; "LIMA - ICA" y "CALLAO - ICA" no.
- Un monto escrito como texto "1.250" se lee como 1,25. Los montos guardados como número no tienen este problema.

## Desarrollo

```bash
npm test                # 20 tests con node --test
npm run test:coverage   # cobertura de lectura, liquidacion y exportar
npm run ejemplo         # escribe el Excel de ejemplo en datos-ejemplo/
```

- `js/lectura.js`: abre el libro, mapea alias de columnas, parsea fechas y montos. `parsearNumero` y `normalizarTexto` están copiados de `auditor-fletes`.
- `js/liquidacion.js`: reglas puras, agregados, facturación y CSV. `revisarDetraccion` e `IGV` están portados de `auditor-fletes/js/auditoria.js`.
- `js/exportar.js`: arma el Excel de resultado.
- `js/datos-ejemplo.js`: el libro ficticio con problemas sembrados.
- `js/app.js`: interfaz.
- `vendor/xlsx.full.min.js`: SheetJS 0.20.3, copiado para que la carpeta funcione sola.

Los datos de ejemplo son ficticios: la empresa, las placas, los conductores, los clientes y las guías son inventados.
