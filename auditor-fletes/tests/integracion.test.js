'use strict';
/* Flujo completo: archivos de ejemplo en disco → lectura → auditoría → exportación. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { parsearCsv, filasARegistros } = require('../js/lectura.js');
const { auditar, hallazgosACsv, COLUMNAS_CSV } = require('../js/auditoria.js');
const { ANOMALIAS_SEMBRADAS } = require('../scripts/generar-ejemplo.js');

const CARPETA = path.join(__dirname, '..', 'datos-ejemplo');
const RUTA_XLSX = path.join(__dirname, '..', 'vendor', 'xlsx.full.min.js');

function leerCsv(nombre) {
  const texto = fs.readFileSync(path.join(CARPETA, `${nombre}.csv`), 'utf8');
  return filasARegistros(parsearCsv(texto), nombre);
}

function leerXlsx(XLSX, nombre) {
  const libro = XLSX.read(fs.readFileSync(path.join(CARPETA, `${nombre}.xlsx`)), { type: 'buffer' });
  const hoja = libro.Sheets[libro.SheetNames[0]];
  return filasARegistros(XLSX.utils.sheet_to_json(hoja, { header: 1, raw: true, defval: '' }), nombre);
}

function auditarCon(leer) {
  const tarifario = leer('tarifario');
  const facturas = leer('facturas');
  const despachos = leer('despachos');
  assert.equal(tarifario.filasInvalidas.length + facturas.filasInvalidas.length + despachos.filasInvalidas.length, 0);
  return auditar({ tarifario: tarifario.registros, facturas: facturas.registros, despachos: despachos.registros });
}

test('flujo principal con CSV: encuentra exactamente las anomalías sembradas', () => {
  const resultado = auditarCon(leerCsv);
  assert.equal(resultado.resumen.lineas, ANOMALIAS_SEMBRADAS.lineasDeFactura);
  assert.deepEqual(resultado.resumen.porTipo, { ...ANOMALIAS_SEMBRADAS.porTipo });
  assert.equal(resultado.resumen.totalReclamable, ANOMALIAS_SEMBRADAS.totalReclamable);
  assert.deepEqual(resultado.avisos, []);
  assert.equal(resultado.porTransportista.length, 4);
});

test('flujo principal con CSV: el reporte exportado tiene una fila por hallazgo', () => {
  const resultado = auditarCon(leerCsv);
  const lineas = hallazgosACsv(resultado.hallazgos).trim().split('\r\n');
  assert.equal(lineas[0], COLUMNAS_CSV.join(';'));
  assert.equal(lineas.length - 1, resultado.hallazgos.length);
});

test('flujo principal con Excel: mismo resultado que con CSV', { skip: !fs.existsSync(RUTA_XLSX) }, () => {
  const XLSX = require(RUTA_XLSX);
  const conExcel = auditarCon((nombre) => leerXlsx(XLSX, nombre));
  const conCsv = auditarCon(leerCsv);
  assert.deepEqual(conExcel.resumen, conCsv.resumen);
  assert.deepEqual(conExcel.hallazgos.map((h) => [h.tipo, h.n_factura]), conCsv.hallazgos.map((h) => [h.tipo, h.n_factura]));
});

test('un tarifario con rutas repetidas genera un aviso y no rompe la auditoría', () => {
  const tarifario = leerCsv('tarifario').registros;
  const facturas = leerCsv('facturas').registros;
  const resultado = auditar({ tarifario: [...tarifario, tarifario[0]], facturas, despachos: [] });
  assert.equal(resultado.avisos.length, 1);
  assert.match(resultado.avisos[0], /LIMA \/ AREQUIPA \/ TRAILER/);
});
