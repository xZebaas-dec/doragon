'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const lectura = require('../js/lectura.js');
const { crearArchivosDeEjemplo } = require('../js/datos-ejemplo.js');

const XLSX = require(path.join(__dirname, '..', 'vendor', 'xlsx.full.min.js'));

function libroDesde(filas, nombreHoja = 'VIAJES') {
  const libro = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(libro, XLSX.utils.aoa_to_sheet(filas, { cellDates: true }), nombreHoja);
  return new Uint8Array(XLSX.write(libro, { type: 'array', bookType: 'xlsx', cellDates: true }));
}

test('parsearNumero acepta formatos peruanos y europeos', () => {
  assert.equal(lectura.parsearNumero('1,250.50'), 1250.5);
  assert.equal(lectura.parsearNumero('1.250,50'), 1250.5);
  assert.equal(lectura.parsearNumero('S/ 4,200'), 4200);
  assert.equal(lectura.parsearNumero(320), 320);
  assert.ok(Number.isNaN(lectura.parsearNumero('')));
  assert.ok(Number.isNaN(lectura.parsearNumero('W1A-101')));
});

test('leerLibro lee el ejemplo: fechas como Date, gastos como número y opcionales en null', () => {
  const [archivo] = crearArchivosDeEjemplo(XLSX);
  const libro = lectura.leerLibro(XLSX, archivo.contenido, archivo.nombre);
  assert.equal(libro.viajes.registros.length, 24);
  const primero = libro.viajes.registros[0];
  assert.ok(primero.fecha instanceof Date);
  assert.equal(primero.placa, 'W1A-101');
  assert.equal(primero.guia, 'T001-000001');
  assert.equal(primero.flete, 1800);
  assert.equal(primero.peajes, 160);
  assert.equal(primero.cobrado, 2124);
  assert.equal(primero.detraccion, 85);
  const sinCobrar = libro.viajes.registros.find((v) => v.guia === 'T001-000022');
  assert.equal(sinCobrar.cobrado, null);
  assert.equal(sinCobrar.detraccion, null);
  const sinFlete = libro.viajes.registros.find((v) => v.guia === 'T001-000018');
  assert.equal(sinFlete.flete, null);
});

test('leerLibro acepta alias de encabezados y gastos ausentes como cero', () => {
  const bytes = libroDesde([
    ['Fecha', 'Unidad', 'Chofer', 'Origen', 'Destino', 'Cliente', 'Guía de remisión', 'Tarifa', 'Gasolina'],
    ['05/11/2026', 'ABC-123', 'X', 'LIMA', 'ICA', 'C', 'T001-1', '1,200.00', 400],
  ], 'Hoja1');
  const [v] = lectura.leerLibro(XLSX, bytes, 'v.xlsx').viajes.registros;
  assert.equal(v.placa, 'ABC-123');
  assert.equal(v.conductor, 'X');
  assert.equal(v.flete, 1200);
  assert.equal(v.combustible, 400);
  assert.equal(v.peajes, 0);
  assert.equal(v.viaticos, 0);
  assert.equal(v.otros, 0);
  assert.equal(v.fecha.getTime(), new Date(2026, 10, 5).getTime());
});

test('leerLibro descarta filas sin fecha; un flete con texto queda como viaje sin flete', () => {
  const bytes = libroDesde([
    ['FECHA', 'PLACA', 'ORIGEN', 'DESTINO', 'FLETE'],
    ['', 'ABC-123', 'LIMA', 'ICA', 100],
    ['05/11/2026', 'ABC-123', 'LIMA', 'ICA', 'por definir'],
    ['06/11/2026', 'ABC-123', 'LIMA', 'ICA', 100],
  ]);
  const libro = lectura.leerLibro(XLSX, bytes, 'v.xlsx');
  assert.equal(libro.viajes.registros.length, 2);
  assert.deepEqual(libro.viajes.filasInvalidas.map((f) => f.fila), [2]);
  assert.equal(libro.viajes.registros[0].flete, null);
  assert.equal(libro.viajes.celdasIgnoradas, 1);
});

test('un texto en una columna opcional de monto vale cero y no descarta el viaje', () => {
  const bytes = libroDesde([
    ['FECHA', 'PLACA', 'ORIGEN', 'DESTINO', 'FLETE', 'PEAJES', 'COBRADO'],
    ['05/11/2026', 'ABC-123', 'LIMA', 'ICA', 100, '-', 'pendiente'],
  ]);
  const libro = lectura.leerLibro(XLSX, bytes, 'v.xlsx');
  assert.equal(libro.viajes.registros.length, 1);
  assert.equal(libro.viajes.registros[0].peajes, 0);
  assert.equal(libro.viajes.registros[0].cobrado, null);
  assert.equal(libro.viajes.celdasIgnoradas, 2);
});

test('leerLibro falla con mensaje claro si faltan columnas obligatorias', () => {
  const bytes = libroDesde([['FECHA', 'CLIENTE'], ['05/11/2026', 'C']]);
  assert.throws(() => lectura.leerLibro(XLSX, bytes, 'v.xlsx'), (e) => e instanceof lectura.ErrorDeLectura && /placa/.test(e.message));
});
