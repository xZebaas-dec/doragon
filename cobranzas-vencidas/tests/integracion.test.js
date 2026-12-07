'use strict';
/* Flujo completo: libro .xlsx en memoria → lectura → antigüedad → libro de resultado. */
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const lectura = require('../js/lectura.js');
const antiguedad = require('../js/antiguedad.js');
const exportar = require('../js/exportar.js');
const { crearArchivosDeEjemplo, ANOMALIAS_SEMBRADAS, FECHA_DE_CORTE } = require('../js/datos-ejemplo.js');

const XLSX = require(path.join(__dirname, '..', 'vendor', 'xlsx.full.min.js'));

function ejecutar() {
  const [archivo] = crearArchivosDeEjemplo(XLSX);
  const libro = lectura.leerLibro(XLSX, archivo.contenido, archivo.nombre);
  return { libro, resultado: antiguedad.analizar(libro, { fechaDeCorte: FECHA_DE_CORTE }) };
}

function releer(libroDeResultado) {
  return XLSX.read(XLSX.write(libroDeResultado, { type: 'array', bookType: 'xlsx' }), { type: 'array' });
}

test('el Excel exportado trae RESUMEN, ANTIGUEDAD, PRIORIDAD, HALLAZGOS y RECORDATORIOS', () => {
  const { resultado } = ejecutar();
  const salida = releer(exportar.crearLibroDeResultado(XLSX, resultado, { empresa: 'Demo' }));
  assert.deepEqual(salida.SheetNames, ['RESUMEN', 'ANTIGUEDAD', 'PRIORIDAD', 'HALLAZGOS', 'RECORDATORIOS']);
  const antig = XLSX.utils.sheet_to_json(salida.Sheets.ANTIGUEDAD);
  assert.equal(antig.length, ANOMALIAS_SEMBRADAS.clientes + 1); // una fila por cliente más el total
  assert.equal(antig.at(-1).Cliente, 'TOTAL');
  assert.equal(antig.at(-1).Vencido, ANOMALIAS_SEMBRADAS.carteraVencida);
  assert.equal(XLSX.utils.sheet_to_json(salida.Sheets.HALLAZGOS).length, resultado.hallazgos.length);
  const recordatorios = XLSX.utils.sheet_to_json(salida.Sheets.RECORDATORIOS);
  assert.ok(recordatorios.length > 0);
  assert.ok(recordatorios.every((r) => /Demo/.test(r.Mensaje)));
});

test('las filas descartadas en la lectura aparecen como avisos del análisis', () => {
  const libro = XLSX.utils.book_new();
  const hoja = XLSX.utils.aoa_to_sheet([
    ['RUC', 'CLIENTE', 'COMPROBANTE', 'EMISION', 'VENCIMIENTO', 'TOTAL'],
    ['20100000009', 'A', 'F001-1', '01/10/2026', '31/10/2026', 'x'],
    ['20100000009', 'A', 'F001-2', '01/10/2026', '31/10/2026', 200],
  ]);
  XLSX.utils.book_append_sheet(libro, hoja, 'FACTURAS');
  const bytes = new Uint8Array(XLSX.write(libro, { type: 'array', bookType: 'xlsx' }));
  const resultado = antiguedad.analizar(lectura.leerLibro(XLSX, bytes, 'f.xlsx'), { fechaDeCorte: FECHA_DE_CORTE });
  assert.equal(resultado.avisos.length, 1);
  assert.match(resultado.avisos[0], /Fila 2/);
});
