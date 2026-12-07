'use strict';
/* Flujo completo: libro .xlsx en memoria → lectura → costeo → libro de resultado. */
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const lectura = require('../js/lectura.js');
const costeo = require('../js/costeo.js');
const exportar = require('../js/exportar.js');
const { crearArchivosDeEjemplo, ANOMALIAS_SEMBRADAS } = require('../js/datos-ejemplo.js');

const XLSX = require(path.join(__dirname, '..', 'vendor', 'xlsx.full.min.js'));

function ejecutar() {
  const [archivo] = crearArchivosDeEjemplo(XLSX);
  return costeo.costear(lectura.leerLibro(XLSX, archivo.contenido, archivo.nombre));
}

function releer(libroDeResultado) {
  return XLSX.read(XLSX.write(libroDeResultado, { type: 'array', bookType: 'xlsx' }), { type: 'array' });
}

test('el Excel exportado trae RESUMEN, POR_ORDEN, POR_PRODUCTO y HALLAZGOS', () => {
  const resultado = ejecutar();
  const salida = releer(exportar.crearLibroDeResultado(XLSX, resultado));
  assert.deepEqual(salida.SheetNames, ['RESUMEN', 'POR_ORDEN', 'POR_PRODUCTO', 'HALLAZGOS']);
  const ordenes = XLSX.utils.sheet_to_json(salida.Sheets.POR_ORDEN);
  assert.equal(ordenes.length, ANOMALIAS_SEMBRADAS.ordenes + 1); // más la fila TOTAL
  assert.equal(ordenes.at(-1).OP, 'TOTAL');
  assert.equal(XLSX.utils.sheet_to_json(salida.Sheets.HALLAZGOS).length, resultado.hallazgos.length);
  const productos = XLSX.utils.sheet_to_json(salida.Sheets.POR_PRODUCTO);
  assert.equal(productos.length, 4); // 3 con estándar + MESA-150 sin estándar
});
