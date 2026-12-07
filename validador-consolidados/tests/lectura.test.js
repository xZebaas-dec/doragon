'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const lectura = require('../js/lectura.js');
const { crearArchivosDeEjemplo } = require('../js/datos-ejemplo.js');

const XLSX = require(path.join(__dirname, '..', 'vendor', 'xlsx.full.min.js'));

function leerEjemplo(indice) {
  const archivo = crearArchivosDeEjemplo(XLSX)[indice];
  return lectura.leerLibro(XLSX, archivo.contenido, archivo.nombre);
}

test('quincenaDesdeTexto reconoce las formas en que se escribe la quincena', () => {
  assert.equal(lectura.quincenaDesdeTexto('1Q'), '1Q');
  assert.equal(lectura.quincenaDesdeTexto('2q'), '2Q');
  assert.equal(lectura.quincenaDesdeTexto('Copia de 1C Facturación Adidas.xlsx'), '1Q');
  assert.equal(lectura.quincenaDesdeTexto('2C Facturación del 16 al 31 de Marzo'), '2Q');
  assert.equal(lectura.quincenaDesdeTexto('Primera quincena'), '1Q');
  assert.equal(lectura.quincenaDesdeTexto('Segunda Quincena'), '2Q');
  assert.equal(lectura.quincenaDesdeTexto('Facturación del 01 al 15 de abril'), '1Q');
  assert.equal(lectura.quincenaDesdeTexto('MES'), null);
  assert.equal(lectura.quincenaDesdeTexto('F1 Estándar'), null);
  assert.equal(lectura.quincenaDesdeTexto(''), null);
});

test('anioDesdeTexto toma el año de un nombre de archivo', () => {
  assert.equal(lectura.anioDesdeTexto('Consolidado DINET - Abril 2026.xlsx'), 2026);
  assert.equal(lectura.anioDesdeTexto('Facturación 1Q mayo.xlsx'), null);
  assert.equal(lectura.anioDesdeTexto('PO 920122775'), null);
});

test('parsearNumero acepta formatos peruanos y europeos', () => {
  assert.equal(lectura.parsearNumero('1,250.50'), 1250.5);
  assert.equal(lectura.parsearNumero('1.250,50'), 1250.5);
  assert.equal(lectura.parsearNumero('S/ 4,200'), 4200);
  assert.equal(lectura.parsearNumero(320), 320);
  assert.ok(Number.isNaN(lectura.parsearNumero('')));
  assert.ok(Number.isNaN(lectura.parsearNumero('PE03')));
});

test('ubicarEncabezado salta las filas de título', () => {
  const matriz = [['Facturación de mayo'], [], ['PO', 'FECHA', 'TOTAL'], ['A', '1/5', 10]];
  assert.equal(lectura.ubicarEncabezado(matriz), 2);
});

test('ubicarEncabezado devuelve -1 cuando la hoja no es una tabla', () => {
  assert.equal(lectura.ubicarEncabezado([['Resumen'], [], [10]]), -1);
});

test('detectarColumnas elige monto, fecha, identificador y columnas de periodo', () => {
  const columnas = lectura.detectarColumnas([
    'MES', 'CUENTA', 'QUINCENA', 'PO', 'DN', 'FECHA ESTIMADA', 'FECHA DE ENTREGA', 'TARIFA', 'TOTAL ADIDAS', 'MES (FUENTE)',
  ]);
  assert.equal(columnas.monto, 8);
  assert.equal(columnas.fecha, 6);
  assert.equal(columnas.id, 3);
  assert.equal(columnas.quincena, 2);
  assert.deepEqual([...columnas.periodo].sort((a, b) => a - b), [0, 2, 9]);
});

test('detectarColumnas reconoce VENTA, TOTAL FETE y N° SERVICIO', () => {
  assert.equal(lectura.detectarColumnas(['FECHA', 'PLACA', 'VENTA']).monto, 2);
  const formato = lectura.detectarColumnas(['ÍTEM', 'N° SERVICIO', 'Placa', 'FLETE', 'TOTAL FETE']);
  assert.equal(formato.monto, 4);
  assert.equal(formato.id, 1);
  assert.equal(lectura.detectarColumnas(['A', 'B']).monto, -1);
});

test('leerLibro marca filas ocultas por filtro, la hoja oculta y el número de fila de Excel', () => {
  const libro = leerEjemplo(0);
  assert.equal(libro.quincena, '1Q');
  const [detalle, referencia] = libro.hojas;
  assert.equal(detalle.nombre, 'Detalle');
  assert.equal(detalle.oculta, false);
  assert.equal(detalle.autofiltro, 'A3:I18');
  assert.equal(detalle.filaEncabezado, 3);
  assert.equal(detalle.encabezado[8], 'TOTAL');
  const ocultas = detalle.filas.filter((f) => f.oculta);
  assert.deepEqual(ocultas.map((f) => f.fila), [9, 15]);
  assert.ok(ocultas.every((f) => f.porFiltro));
  assert.equal(detalle.filas[0].fila, 4);
  assert.equal(detalle.filas.at(-1).fila, 20);
  assert.equal(referencia.oculta, true);
});

test('leerLibro lee fechas como Date', () => {
  const [resguardos] = leerEjemplo(1).hojas;
  const fecha = resguardos.filas[0].celdas[resguardos.columnas.fecha];
  assert.ok(fecha instanceof Date);
  assert.equal(fecha.getDate(), 2);
});

test('leerLibro rechaza un archivo que no es Excel con un mensaje claro', () => {
  assert.throws(
    () => lectura.leerLibro(XLSX, new Uint8Array([1, 2, 3, 4, 5]), 'roto.xlsx'),
    (error) => error instanceof lectura.ErrorDeLectura && /roto\.xlsx/.test(error.message),
  );
});
