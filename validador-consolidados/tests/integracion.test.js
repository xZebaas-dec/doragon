'use strict';
/* Flujo completo: libros .xlsx en memoria → lectura → validación → libro de resultado. */
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const lectura = require('../js/lectura.js');
const validaciones = require('../js/validaciones.js');
const exportar = require('../js/exportar.js');
const { crearArchivosDeEjemplo } = require('../js/datos-ejemplo.js');

const XLSX = require(path.join(__dirname, '..', 'vendor', 'xlsx.full.min.js'));

function ejecutar() {
  const libros = crearArchivosDeEjemplo(XLSX).map((a) => lectura.leerLibro(XLSX, a.contenido, a.nombre));
  return { libros, resultado: validaciones.validar(libros) };
}

function releer(libroDeResultado) {
  return XLSX.read(XLSX.write(libroDeResultado, { type: 'array', bookType: 'xlsx' }), { type: 'array' });
}

test('el Excel exportado trae HALLAZGOS, RESUMEN y una hoja LIMPIO por tipo de tabla', () => {
  const { libros, resultado } = ejecutar();
  const salida = releer(exportar.crearLibroDeResultado(XLSX, libros, resultado));
  assert.deepEqual(salida.SheetNames.slice(0, 2), ['RESUMEN', 'HALLAZGOS']);
  const limpias = salida.SheetNames.filter((n) => n.startsWith('LIMPIO'));
  assert.equal(limpias.length, 2); // Detalle y Resguardos (1Q y 2Q comparten encabezados); Hoja1 está oculta
  const hallazgos = XLSX.utils.sheet_to_json(salida.Sheets.HALLAZGOS);
  assert.equal(hallazgos.length, resultado.hallazgos.length);
});

test('LIMPIO deja fuera filas ocultas y vacías, y marca los duplicados sin borrarlos', () => {
  const { libros, resultado } = ejecutar();
  const salida = releer(exportar.crearLibroDeResultado(XLSX, libros, resultado));
  const nombreDetalle = salida.SheetNames.find((n) => n.startsWith('LIMPIO') && n.includes('Detalle'));
  const detalle = XLSX.utils.sheet_to_json(salida.Sheets[nombreDetalle]);
  assert.equal(detalle.length, 12); // 15 filas - 2 ocultas - 1 vacía
  assert.ok(detalle.every((f) => f.FILA_ORIGEN !== 9 && f.FILA_ORIGEN !== 15));
  const marcadas = detalle.filter((f) => /Duplicado/.test(f.REVISAR || ''));
  assert.deepEqual(marcadas.map((f) => f.FILA_ORIGEN), [10]);

  const nombreResguardos = salida.SheetNames.find((n) => n.startsWith('LIMPIO') && n.includes('Resguardos'));
  const resguardos = XLSX.utils.sheet_to_json(salida.Sheets[nombreResguardos]);
  assert.equal(resguardos.length, 13);
  assert.equal(resguardos.filter((f) => /otra hoja/.test(f.REVISAR || '')).length, 2);
});

test('los nombres de hoja exportados respetan el límite de 31 caracteres de Excel y no se repiten', () => {
  const nombres = exportar.nombresDeHojaUnicos(['LIMPIO - una hoja con un nombre larguísimo', 'LIMPIO - una hoja con un nombre larguísimo']);
  assert.ok(nombres.every((n) => n.length <= 31));
  assert.equal(new Set(nombres).size, 2);
});
