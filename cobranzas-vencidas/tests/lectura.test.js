'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const lectura = require('../js/lectura.js');
const { crearArchivosDeEjemplo } = require('../js/datos-ejemplo.js');

const XLSX = require(path.join(__dirname, '..', 'vendor', 'xlsx.full.min.js'));

function leerEjemplo() {
  const [archivo] = crearArchivosDeEjemplo(XLSX);
  return lectura.leerLibro(XLSX, archivo.contenido, archivo.nombre);
}

test('parsearNumero acepta formatos peruanos y europeos', () => {
  assert.equal(lectura.parsearNumero('1,250.50'), 1250.5);
  assert.equal(lectura.parsearNumero('1.250,50'), 1250.5);
  assert.equal(lectura.parsearNumero('S/ 4,200'), 4200);
  assert.equal(lectura.parsearNumero(320), 320);
  assert.ok(Number.isNaN(lectura.parsearNumero('')));
  assert.ok(Number.isNaN(lectura.parsearNumero('F001')));
});

test('validarRuc aplica el módulo 11 de SUNAT', () => {
  assert.equal(lectura.validarRuc('20100000009'), true);
  assert.equal(lectura.validarRuc('20100000093'), false);
  assert.equal(lectura.validarRuc('2010000000'), false);
  assert.equal(lectura.validarRuc('20100000009 '), true); // espacios alrededor se toleran
  assert.equal(lectura.validarRuc(20100000009), true); // Excel lo guarda como número
});

test('parsearFecha entiende Date, serie de Excel y texto dd/mm/aaaa', () => {
  const esperado = new Date(2026, 10, 30).getTime();
  assert.equal(lectura.parsearFecha(new Date(2026, 10, 30)).getTime(), esperado);
  assert.equal(lectura.parsearFecha('30/11/2026').getTime(), esperado);
  assert.equal(lectura.parsearFecha('2026-11-30').getTime(), esperado);
  assert.equal(lectura.parsearFecha(46356).getTime(), esperado); // 30/11/2026 como serie de Excel
  assert.equal(lectura.parsearFecha(''), null);
  assert.equal(lectura.parsearFecha('pendiente'), null);
});

test('parsearFecha rechaza fechas imposibles en vez de desplazarlas', () => {
  assert.equal(lectura.parsearFecha('31/02/2026'), null);
  assert.equal(lectura.parsearFecha('12/31/2026'), null);
  assert.equal(lectura.parsearFecha('2026-13-01'), null);
});

test('validarRuc solo juzga valores de 11 dígitos; un DNI no es un RUC inválido', () => {
  assert.equal(lectura.esRucCandidato('12345678'), false);
  assert.equal(lectura.esRucCandidato('20100000009'), true);
  assert.equal(lectura.esRucCandidato(''), false);
});

test('texto en una columna opcional no descarta la factura', () => {
  const libro = XLSX.utils.book_new();
  const hoja = XLSX.utils.aoa_to_sheet([
    ['RUC', 'CLIENTE', 'COMPROBANTE', 'EMISION', 'CONDICION', 'TOTAL'],
    ['20100000009', 'A', 'F001-1', '01/10/2026', 'Contado', 100],
    ['20100000009', 'A', 'F001-2', '01/10/2026', 'Crédito 45 días', 100],
  ]);
  XLSX.utils.book_append_sheet(libro, hoja, 'FACTURAS');
  const bytes = new Uint8Array(XLSX.write(libro, { type: 'array', bookType: 'xlsx' }));
  const leido = lectura.leerLibro(XLSX, bytes, 'f.xlsx');
  assert.equal(leido.facturas.registros.length, 2);
  assert.equal(leido.facturas.registros[0].dias_credito, null);
  assert.equal(leido.facturas.registros[1].dias_credito, 45); // el número dentro del texto sirve
});

test('normalizarComprobante unifica serie y número', () => {
  assert.equal(lectura.normalizarComprobante('F001-123'), 'F001-00000123');
  assert.equal(lectura.normalizarComprobante('f001 - 0000123'), 'F001-00000123');
  assert.equal(lectura.normalizarComprobante('F001-00000123'), 'F001-00000123');
  assert.equal(lectura.normalizarComprobante('B002-7'), 'B002-00000007');
  assert.equal(lectura.normalizarComprobante('F001 123'), 'F001-00000123');
  assert.equal(lectura.normalizarComprobante('F001/123'), 'F001-00000123');
  assert.equal(lectura.normalizarComprobante('  '), '');
});

test('leerLibro encuentra las hojas por nombre y mapea alias de columnas', () => {
  const libro = leerEjemplo();
  assert.equal(libro.facturas.registros.length, 16); // 15 reales + 1 copia duplicada
  assert.equal(libro.cobros.registros.length, 5);
  const primera = libro.facturas.registros[0];
  assert.equal(primera.ruc, '20100000009');
  assert.equal(primera.comprobante, 'F001-00000101');
  assert.ok(primera.emision instanceof Date);
  assert.ok(primera.vencimiento instanceof Date);
  assert.equal(primera.total, 8500);
  assert.equal(primera.vendedor, 'ZONA NORTE');
  assert.equal(primera.fila, 2);
});

test('leerLibro acepta encabezados alternativos y una sola hoja sin cobros', () => {
  const libro = XLSX.utils.book_new();
  const hoja = XLSX.utils.aoa_to_sheet([
    ['Razón social', 'N° RUC', 'Factura', 'Fecha', 'Vence', 'Importe'],
    ['Cliente A', '20100000009', 'F001-1', '01/10/2026', '31/10/2026', '1,500.00'],
  ]);
  XLSX.utils.book_append_sheet(libro, hoja, 'Ventas');
  const bytes = new Uint8Array(XLSX.write(libro, { type: 'array', bookType: 'xlsx' }));
  const leido = lectura.leerLibro(XLSX, bytes, 'ventas.xlsx');
  assert.equal(leido.facturas.registros.length, 1);
  assert.equal(leido.facturas.registros[0].cliente, 'Cliente A');
  assert.equal(leido.facturas.registros[0].total, 1500);
  assert.equal(leido.cobros, null);
});

test('leerLibro usa DIAS CREDITO cuando no hay vencimiento y deja null si no hay ninguno', () => {
  const libro = XLSX.utils.book_new();
  const hoja = XLSX.utils.aoa_to_sheet([
    ['RUC', 'CLIENTE', 'COMPROBANTE', 'EMISION', 'DIAS CREDITO', 'TOTAL'],
    ['20100000009', 'A', 'F001-1', '01/10/2026', 45, 100],
    ['20100000009', 'A', 'F001-2', '01/10/2026', '', 100],
  ]);
  XLSX.utils.book_append_sheet(libro, hoja, 'FACTURAS');
  const bytes = new Uint8Array(XLSX.write(libro, { type: 'array', bookType: 'xlsx' }));
  const [conPlazo, sinPlazo] = lectura.leerLibro(XLSX, bytes, 'f.xlsx').facturas.registros;
  assert.equal(conPlazo.vencimiento.getTime(), new Date(2026, 10, 15).getTime());
  assert.equal(sinPlazo.vencimiento, null);
});

test('leerLibro descarta filas sin total válido y lo informa', () => {
  const libro = XLSX.utils.book_new();
  const hoja = XLSX.utils.aoa_to_sheet([
    ['RUC', 'CLIENTE', 'COMPROBANTE', 'EMISION', 'VENCIMIENTO', 'TOTAL'],
    ['20100000009', 'A', 'F001-1', '01/10/2026', '31/10/2026', 'por confirmar'],
    ['20100000009', 'A', 'F001-2', '01/10/2026', '31/10/2026', 200],
  ]);
  XLSX.utils.book_append_sheet(libro, hoja, 'FACTURAS');
  const bytes = new Uint8Array(XLSX.write(libro, { type: 'array', bookType: 'xlsx' }));
  const leido = lectura.leerLibro(XLSX, bytes, 'f.xlsx');
  assert.equal(leido.facturas.registros.length, 1);
  assert.equal(leido.facturas.filasInvalidas.length, 1);
  assert.match(leido.facturas.filasInvalidas[0].motivo, /total/);
});

test('leerLibro falla con mensaje claro si faltan columnas obligatorias o no es Excel', () => {
  const libro = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(libro, XLSX.utils.aoa_to_sheet([['CLIENTE', 'MONTO'], ['A', 1]]), 'FACTURAS');
  const bytes = new Uint8Array(XLSX.write(libro, { type: 'array', bookType: 'xlsx' }));
  assert.throws(() => lectura.leerLibro(XLSX, bytes, 'f.xlsx'), (e) => e instanceof lectura.ErrorDeLectura && /comprobante/.test(e.message));
  assert.throws(() => lectura.leerLibro(XLSX, new Uint8Array([1, 2, 3]), 'roto.xlsx'), (e) => /roto\.xlsx/.test(e.message));
});
