'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {
  normalizarTexto,
  parsearNumero,
  parsearCsv,
  filasARegistros,
  ErrorDeLectura,
} = require('../js/lectura.js');

test('normalizarTexto quita tildes, mayúsculas y espacios sobrantes', () => {
  assert.equal(normalizarTexto('  Camión   10tn '), 'CAMION 10TN');
  assert.equal(normalizarTexto('Íca'), 'ICA');
  assert.equal(normalizarTexto(null), '');
});

test('parsearNumero acepta formato peruano, europeo y símbolo de soles', () => {
  assert.equal(parsearNumero('1,250.50'), 1250.5);
  assert.equal(parsearNumero('1.250,50'), 1250.5);
  assert.equal(parsearNumero('S/ 4,200'), 4200);
  assert.equal(parsearNumero('18,5'), 18.5);
  assert.equal(parsearNumero('18.5'), 18.5);
  assert.equal(parsearNumero(320), 320);
});

test('parsearNumero devuelve NaN cuando el valor no es un número', () => {
  assert.ok(Number.isNaN(parsearNumero('abc')));
  assert.ok(Number.isNaN(parsearNumero('')));
  assert.ok(Number.isNaN(parsearNumero('12abc')));
});

test('parsearCsv detecta punto y coma, respeta comillas y descarta el BOM', () => {
  const texto = '﻿n_guia;transportista;importe\r\nGR-1;"Fletes; del Sur";"1.250,50"\r\n';
  assert.deepEqual(parsearCsv(texto), [
    ['n_guia', 'transportista', 'importe'],
    ['GR-1', 'Fletes; del Sur', '1.250,50'],
  ]);
});

test('parsearCsv maneja comillas dobles escapadas y saltos de línea en un campo', () => {
  const texto = 'a,b\n"dijo ""hola""","linea1\nlinea2"\n';
  assert.deepEqual(parsearCsv(texto), [
    ['a', 'b'],
    ['dijo "hola"', 'linea1\nlinea2'],
  ]);
});

test('filasARegistros reconoce encabezados con alias, tildes y mayúsculas', () => {
  const matriz = [
    ['Origen', 'Destino', 'Tipo de Unidad', 'Modalidad', 'Tarifa (S/)'],
    ['Lima', 'Arequipa', 'Tráiler', 'viaje', '4,200.00'],
  ];
  const { registros, filasInvalidas } = filasARegistros(matriz, 'tarifario');
  assert.equal(filasInvalidas.length, 0);
  assert.deepEqual(registros, [
    { fila: 2, origen: 'Lima', destino: 'Arequipa', tipo_unidad: 'Tráiler', modalidad: 'VIAJE', tarifa: 4200 },
  ]);
});

test('filasARegistros lanza un error claro cuando falta una columna obligatoria', () => {
  const matriz = [['origen', 'destino', 'modalidad', 'tarifa'], ['Lima', 'Ica', 'VIAJE', '650']];
  assert.throws(
    () => filasARegistros(matriz, 'tarifario'),
    (error) => error instanceof ErrorDeLectura && /tipo_unidad/.test(error.message),
  );
});

test('filasARegistros lanza error cuando el archivo no tiene filas de datos', () => {
  assert.throws(() => filasARegistros([], 'facturas'), ErrorDeLectura);
  assert.throws(() => filasARegistros([['n_guia', 'fecha', 'origen', 'destino', 'peso_tn']], 'despachos'), ErrorDeLectura);
});

test('filasARegistros aparta las filas con números inválidos sin detener la lectura', () => {
  const matriz = [
    ['n_guia', 'fecha', 'origen', 'destino', 'peso_tn'],
    ['GR-1', '2026-10-01', 'Lima', 'Ica', '4'],
    ['GR-2', '2026-10-02', 'Lima', 'Ica', 'cuatro'],
    ['', '', '', '', ''],
  ];
  const { registros, filasInvalidas } = filasARegistros(matriz, 'despachos');
  assert.equal(registros.length, 1);
  assert.equal(filasInvalidas.length, 1);
  assert.equal(filasInvalidas[0].fila, 3);
  assert.match(filasInvalidas[0].motivo, /peso_tn/);
});

test('filasARegistros deja la detracción en null cuando la columna no existe', () => {
  const matriz = [
    ['n_factura', 'fecha', 'ruc', 'transportista', 'n_guia', 'origen', 'destino', 'tipo_unidad', 'peso_tn', 'importe', 'igv', 'total'],
    ['F001-1', '2026-10-01', '20999000011', 'Fletes X', 'GR-1', 'Lima', 'Ica', 'Camión 5TN', '4', '650', '117', '767'],
  ];
  const { registros } = filasARegistros(matriz, 'facturas');
  assert.equal(registros[0].detraccion, null);
  assert.equal(registros[0].total, 767);
});

test('filasARegistros rechaza un tipo de archivo desconocido', () => {
  assert.throws(() => filasARegistros([['a'], ['1']], 'otro'), ErrorDeLectura);
});

// --- Casos añadidos tras la revisión de código ---

test('avisa cuando un monto con punto y tres dígitos pudo leerse mal', () => {
  const matriz = [
    ['origen', 'destino', 'tipo_unidad', 'modalidad', 'tarifa'],
    ['Lima', 'Ica', 'Camión', 'VIAJE', '1.250'],
    ['Lima', 'Piura', 'Tráiler', 'VIAJE', '4,200'],
  ];
  const { registros, avisos } = filasARegistros(matriz, 'tarifario');
  assert.equal(registros[0].tarifa, 1.25);
  assert.equal(registros[1].tarifa, 4200);
  assert.equal(avisos.length, 1);
  assert.match(avisos[0], /fila 2/i);
  assert.match(avisos[0], /1\.250/);
});

test('avisa cuando el peso supera lo que carga un camión', () => {
  const matriz = [
    ['n_guia', 'fecha', 'origen', 'destino', 'peso_tn'],
    ['GR-1', '2026-10-01', 'Lima', 'Ica', '28,500'],
    ['GR-2', '2026-10-01', 'Lima', 'Ica', '28.5'],
  ];
  const { registros, avisos } = filasARegistros(matriz, 'despachos');
  assert.equal(registros[0].peso_tn, 28500);
  assert.equal(avisos.length, 1);
  assert.match(avisos[0], /fila 2/i);
  assert.match(avisos[0], /toneladas/);
});

test('lanza error con el motivo cuando todas las filas son inválidas', () => {
  const matriz = [['origen', 'destino', 'tipo_unidad', 'modalidad', 'tarifa'], ['Lima', 'Ica', 'Camión', 'VIAJE', 'USD 5']];
  assert.throws(
    () => filasARegistros(matriz, 'tarifario'),
    (error) => error instanceof ErrorDeLectura && /ninguna fila/i.test(error.message) && /USD 5/.test(error.message),
  );
});

test('el error de columna faltante muestra los encabezados encontrados y los nombres aceptados', () => {
  const matriz = [['n_guia', 'fecha', 'origen', 'destino', 'Peso (kg)'], ['GR-1', '2026-10-01', 'Lima', 'Ica', '4000']];
  assert.throws(
    () => filasARegistros(matriz, 'despachos'),
    (error) => /peso_tn/.test(error.message) && /toneladas/.test(error.message) && /Peso \(kg\)/.test(error.message),
  );
});

test('parsearCsv trata como texto la comilla en medio de un campo', () => {
  assert.deepEqual(parsearCsv('a;b\nTubo 5" acero;2\n3;4\n'), [['a', 'b'], ['Tubo 5" acero', '2'], ['3', '4']]);
});

test('parsearCsv lanza error si una comilla de apertura no se cierra', () => {
  assert.throws(() => parsearCsv('a;b\n"x;y\n1;2\n'), (error) => error instanceof ErrorDeLectura && /comilla/i.test(error.message));
});
