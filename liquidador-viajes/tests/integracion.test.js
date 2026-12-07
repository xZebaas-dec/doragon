'use strict';
/* Flujo completo: libro .xlsx en memoria → lectura → liquidación → libro de resultado. */
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const lectura = require('../js/lectura.js');
const liquidacion = require('../js/liquidacion.js');
const exportar = require('../js/exportar.js');
const { crearArchivosDeEjemplo, ANOMALIAS_SEMBRADAS, FECHA_DE_CORTE } = require('../js/datos-ejemplo.js');

const XLSX = require(path.join(__dirname, '..', 'vendor', 'xlsx.full.min.js'));

function ejecutar() {
  const [archivo] = crearArchivosDeEjemplo(XLSX);
  const libro = lectura.leerLibro(XLSX, archivo.contenido, archivo.nombre);
  return liquidacion.liquidar(libro, { fechaDeCorte: FECHA_DE_CORTE });
}

function releer(libroDeResultado) {
  return XLSX.read(XLSX.write(libroDeResultado, { type: 'array', bookType: 'xlsx' }), { type: 'array' });
}

test('el Excel exportado trae RESUMEN, POR_UNIDAD, POR_CONDUCTOR, A_FACTURAR y HALLAZGOS', () => {
  const resultado = ejecutar();
  const salida = releer(exportar.crearLibroDeResultado(XLSX, resultado));
  assert.deepEqual(salida.SheetNames, ['RESUMEN', 'POR_UNIDAD', 'POR_CONDUCTOR', 'A_FACTURAR', 'HALLAZGOS']);
  const unidades = XLSX.utils.sheet_to_json(salida.Sheets.POR_UNIDAD);
  assert.equal(unidades.length, ANOMALIAS_SEMBRADAS.unidades + 1); // más la fila TOTAL
  assert.equal(unidades.at(-1).Placa, 'TOTAL');
  assert.equal(unidades.at(-1).Margen, ANOMALIAS_SEMBRADAS.margenNeto);
  assert.equal(XLSX.utils.sheet_to_json(salida.Sheets.A_FACTURAR).length, ANOMALIAS_SEMBRADAS.viajes - 1); // el viaje sin flete no se factura
  assert.equal(XLSX.utils.sheet_to_json(salida.Sheets.HALLAZGOS).length, resultado.hallazgos.length);
});
