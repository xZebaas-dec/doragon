# Auditor de fletes

Micro app de una sola función: cruza las facturas de flete de los transportistas contra el tarifario pactado, el registro de despachos y la detracción, y lista las diferencias para reclamarlas.

**Estado: demo.** Los datos de ejemplo son ficticios (empresas, RUC, guías y facturas inventados). No hay clientes en producción.

## Por qué este stack

HTML y JavaScript sin dependencias ni instalación: el cliente recibe una carpeta y abre `index.html` con doble clic. Los archivos se procesan en su navegador y no salen de su equipo, lo que evita servidores, cuentas y la discusión sobre dónde quedan sus facturas. La lógica vive en dos archivos puros (`js/lectura.js`, `js/auditoria.js`) con pruebas automáticas, así que adaptar reglas a un cliente no obliga a tocar la interfaz.

## Instalación

No requiere instalación.

1. Copie la carpeta `auditor-fletes` al equipo del cliente.
2. Abra `index.html` en Chrome, Edge o Firefox actualizados.

Node.js (versión 20 o superior) solo hace falta para correr las pruebas o regenerar los datos de ejemplo.

## Uso

1. **Tarifario pactado** (obligatorio). Columnas: `origen, destino, tipo_unidad, modalidad, tarifa`. La modalidad es `VIAJE` (monto fijo) o `TONELADA` (monto por tonelada). Tarifas sin IGV.
2. **Facturas de flete** (obligatorio), una fila por guía facturada. Columnas: `n_factura, fecha, ruc, transportista, n_guia, origen, destino, tipo_unidad, peso_tn, importe, igv, total` y, opcional, `detraccion` (monto depositado).
3. **Despachos** (opcional), el registro propio del cliente. Columnas: `n_guia, fecha, origen, destino, peso_tn`.
4. Pulse **Auditar**. Filtre por tipo o transportista, descargue el CSV de hallazgos o imprima a PDF.

Para verlo funcionar sin archivos: botón **Probar con datos de ejemplo**, o abra `index.html?demo=1`. Los mismos datos están en `datos-ejemplo/`.

Detalles de lectura:

- Acepta Excel (`.xlsx`, `.xls`; lee la primera hoja) y CSV separado por coma, punto y coma o tabulador, en UTF-8 o Windows-1252 (el que guarda Excel).
- Las celdas de Excel con formato de fecha se muestran como AAAA-MM-DD.
- Acepta números como `1,250.50`, `1.250,50` y `S/ 1,250.50`.
- Reconoce encabezados alternativos (por ejemplo `Proveedor`, `Guía`, `Subtotal`, `Tipo de Unidad`). La lista está en `ESQUEMAS`, en `js/lectura.js`.
- Rutas y unidades se comparan sin tildes, mayúsculas ni espacios sobrantes.

## Qué revisa

| Hallazgo | Regla | ¿Suma al monto reclamable? |
|---|---|---|
| Sobrecobro contra tarifario | Importe mayor a la tarifa (por viaje, o por tonelada × peso despachado) | Sí, la diferencia |
| Guía facturada más de una vez | La misma guía aparece en otra factura del mismo transportista | Sí, el importe completo |
| Guía cobrada por otro transportista | La misma guía aparece con otro RUC | No (se marca para revisar) |
| Ruta sin tarifa pactada | No existe la combinación origen, destino y unidad | No |
| Guía que no figura en despachos | Solo si se cargaron despachos | No |
| Peso facturado mayor al despachado | Excede la tolerancia de peso | No (ya está en el sobrecobro) |
| IGV distinto al 18% | IGV facturado difiere del 18% del importe | No (el monto reclamable va sin IGV) |
| Total que no cuadra | Importe + IGV distinto del total | No |
| Detracción sin depósito o insuficiente | Total mayor a S/ 400 y depósito menor al 4% del total | No (es riesgo tributario) |
| Cobro menor al tarifario | Informativo | No |

Los montos reclamables se expresan sin IGV. Las tolerancias (S/ 1 y 2% de peso por defecto) se cambian en pantalla.

Avisos que aparecen junto al resultado: filas descartadas (no entran en los totales), montos escritos como `1.250` (se leen como 1.25), pesos mayores a 60 t, y guías o rutas repetidas en despachos o tarifario (se usa la primera fila). Con los datos de ejemplo el resultado esperado es S/ 7,310.00 en 19 hallazgos.

## Pruebas

```bash
npm test
```

```bash
npm run test:coverage
```

Resultado al 13-11-2026: 42 pruebas, las 42 pasan (incluida la que compara Excel contra CSV). Cobertura de la lógica: 98.4% de líneas, 93.4% de ramas, 100% de funciones. La interfaz (`js/app.js`) no tiene pruebas automáticas; se probó a mano en el navegador.

Para regenerar los datos de ejemplo:

```bash
npm run ejemplo
```

## Límites conocidos

1. **Excel: solo la primera hoja.** La lectura de Excel usa SheetJS Community Edition 0.20.3 (licencia Apache 2.0), incluida en `vendor/xlsx.full.min.js` y descargada de cdn.sheetjs.com el 13-11-2026. Si se borra esa carpeta, la app sigue funcionando solo con CSV. No lee archivos protegidos con contraseña ni interpreta celdas combinadas o encabezados en dos filas.
2. **Detracción simplificada.** Calcula 4% del total de la factura cuando supera S/ 400 y redondea a entero. No aplica las tablas de valor referencial del D.S. 020-2021-MTC ni el factor de retorno al vacío, que pueden elevar la base. Verifique el criterio con el contador del cliente.
3. **Una tarifa por ruta y unidad.** No maneja vigencias, tarifas por transportista, recargos (peajes, estiba, falso flete) ni descuentos por volumen. Si el tarifario repite una ruta, usa la primera y lo avisa.
4. **La guía es la llave.** Se asume que `n_guia` es la guía de remisión del remitente, única por despacho. Una factura que agrupa varias guías debe venir con una fila por guía.
5. **No lee XML ni PDF de comprobantes.** Parte de una hoja que el cliente ya lleva o exporta de su sistema.
6. **No valida RUC ni fechas** (la fecha solo se muestra) y no consulta SUNAT.
7. **No guarda nada.** Al cerrar la pestaña se pierde la sesión; el resultado se conserva exportando el CSV o el PDF.
8. **Volumen.** Probado con 62 líneas. Debería manejar algunos miles sin problema, pero no se midió.
9. **Números ambiguos.** Se asume punto decimal y coma de miles (`1,250.50`). Un valor como `1.250` se lee 1.25 y `28,500` se lee 28500; la app avisa en los casos sospechosos, pero no puede adivinar la intención.
10. **Sin notas de crédito.** Las filas con montos negativos se descartan con aviso.
11. **Detracción vacía cuenta como no depositada.** Si la columna existe y la celda está en blanco, se reporta como detracción sin depósito.
12. **Tasas fijas en el código** (IGV 18%, detracción 4%, mínimo S/ 400), vigentes a noviembre de 2026. Están en `OPCIONES_POR_DEFECTO`, en `js/auditoria.js`.

## Estructura

```
index.html            Interfaz
estilos.css
js/lectura.js         CSV, números y validación de columnas
js/auditoria.js       Reglas de auditoría y exportación
js/app.js             Manejo de la página
js/datos-ejemplo.js   Datos de ejemplo embebidos (generado)
datos-ejemplo/        Los mismos datos como CSV y Excel
vendor/               SheetJS (lector de Excel)
scripts/generar-ejemplo.js
tests/
```
