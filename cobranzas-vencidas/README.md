# Cobranzas vencidas

Micro app de una sola función: a partir del Excel de facturas y cobros de una distribuidora, dice quién debe, desde cuándo y a quién cobrar primero.

Corre entera en el navegador. El archivo no sale del equipo: no hay servidor, ni base de datos, ni llamadas de red con datos. No envía mensajes: arma el texto del recordatorio y usted lo pega donde quiera.

## Qué necesita

Un libro de Excel con:

- **Hoja de facturas** (obligatoria): `RUC`, `CLIENTE`, `COMPROBANTE` (F001-123), `EMISION`, `VENCIMIENTO` o `DIAS CREDITO`, `TOTAL` y, si quiere, `VENDEDOR` o `ZONA`. Se reconoce por nombre (FACTURAS, VENTAS, CARTERA, CXC…) o, si ninguna coincide, se toma la primera hoja.
- **Hoja de cobros** (opcional): `COMPROBANTE`, `FECHA PAGO`, `MONTO`. Se reconoce por nombre (COBROS, PAGOS, ABONOS…). Los cobros se restan factura por factura.

Cada columna acepta varios nombres (por ejemplo, "Razón social", "N° RUC", "Factura", "Vence", "Importe"); la lista completa está en `ESQUEMAS` de `js/lectura.js`. Las fechas pueden venir como fecha de Excel, número de serie o texto `dd/mm/aaaa`.

## Qué calcula

| Resultado | Cómo |
|---|---|
| Cartera vencida | Suma de saldos con vencimiento anterior a la fecha de corte. |
| Cuatro tramos | Hasta 30, 31 a 60, 61 a 90 y más de 90 días desde el vencimiento. |
| Antigüedad por cliente | Al día, los cuatro tramos y el vencido total. |
| A quién cobrar primero | Suma de saldo × días de cada factura vencida; una deuda vieja y grande sube al tope. |
| Recordatorio | Texto por cliente con sus comprobantes vencidos, saldo y días. Se copia al portapapeles o va en la hoja RECORDATORIOS. |

## Qué revisa

| Hallazgo | Severidad | Qué significa |
|---|---|---|
| Vencida más de 90 / 61 a 90 días | Alta | Saldo con esa antigüedad. |
| Vencida 31 a 60 días | Media | |
| Vencida hasta 30 días | Baja | |
| Comprobante cargado dos veces | Alta | El mismo número con los mismos datos; se cuenta una sola vez. |
| Mismo comprobante, datos distintos | Alta | El número se repite con otro total o cliente; se cuentan los dos para no perder deuda. |
| Total negativo (nota de crédito) | Baja | Se descuenta de las facturas más antiguas del mismo cliente. |
| Cobro mayor que la factura | Media | Sobrepago o cobro mal asignado. |
| Cobro sin factura | Media | El comprobante del cobro no está entre las facturas cargadas. |
| RUC inválido | Media | No pasa el dígito verificador de SUNAT (módulo 11). Una vez por cliente. |
| Cliente concentra la cartera | Media | Más del 40 % de la cartera vencida está en un solo cliente. |
| Sin fecha de vencimiento | Baja | Se asumió el plazo por defecto (30 días, configurable). |

## Salidas

- En pantalla: cartera vencida y % de lo facturado, tramos, prioridad con botón "Copiar recordatorio", antigüedad por cliente y detalle de hallazgos.
- **Excel**: `RESUMEN`, `ANTIGUEDAD` (con fila TOTAL), `PRIORIDAD`, `HALLAZGOS`, `RECORDATORIOS`.
- **CSV** de todos los hallazgos, separado por punto y coma, con protección contra fórmulas.
- **PDF**, con la impresión del navegador.

## Uso

Abra `index.html` desde un servidor local (por ejemplo, `python -m http.server` en la carpeta `doragon`). Con `?demo=1` se cargan los datos de ejemplo, con fecha de corte fija al 30/11/2026 para que las cifras no cambien con el calendario.

## Límites conocidos

- La fecha de corte manda: las facturas emitidas después y los cobros con fecha posterior no entran, y se avisa cuántos quedaron fuera. Un cobro sin fecha sí se aplica.
- Sin hoja de cobros, toda factura cuenta como pendiente. Si lleva los cobros en otro archivo, cópielos a una hoja COBROS del mismo libro.
- Los cobros se asignan por número de comprobante. Un pago "a cuenta" sin comprobante aparece como cobro sin factura.
- Una nota de crédito se carga como factura con total negativo y se neta contra el cliente; si prefiere, cárguela como cobro contra la factura que anula.
- Un monto escrito como texto "1.250" se lee como 1,25. Los montos guardados como número no tienen este problema.
- Solo se valida el dígito verificador de valores de 11 dígitos. Un DNI de 8 dígitos no se marca como RUC inválido.

## Desarrollo

```bash
npm test                # 31 tests con node --test
npm run test:coverage   # cobertura de lectura, antiguedad y exportar
npm run ejemplo         # escribe el Excel de ejemplo en datos-ejemplo/
```

- `js/lectura.js`: abre el libro, encuentra las hojas, mapea alias de columnas, parsea fechas, valida RUC y normaliza comprobantes. Funciona en el navegador y en Node. `parsearNumero` y `normalizarTexto` están copiados de `auditor-fletes`; `validarRuc`, del cotizador.
- `js/antiguedad.js`: reglas puras, agregados por cliente, prioridad, recordatorio y CSV.
- `js/exportar.js`: arma el Excel de resultado.
- `js/datos-ejemplo.js`: el libro ficticio con problemas sembrados. Lo usan la demo, los tests y el script.
- `js/app.js`: interfaz.
- `vendor/xlsx.full.min.js`: SheetJS 0.20.3, copiado para que la carpeta funcione sola.

Los datos de ejemplo son ficticios: la distribuidora, los clientes, los RUC (válidos por módulo 11, salvo uno a propósito) y los comprobantes son inventados.
