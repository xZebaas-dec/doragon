'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const lectura = require('../js/lectura.js');
const validaciones = require('../js/validaciones.js');
const { crearArchivosDeEjemplo, ANOMALIAS_SEMBRADAS } = require('../js/datos-ejemplo.js');

const XLSX = require(path.join(__dirname, '..', 'vendor', 'xlsx.full.min.js'));

function librosDeEjemplo() {
  return crearArchivosDeEjemplo(XLSX).map((a) => lectura.leerLibro(XLSX, a.contenido, a.nombre));
}

/** Hoja mínima armada a mano, con la misma forma que devuelve lectura.leerLibro. */
function hoja(encabezado, filas, extra = {}) {
  return {
    archivo: 'prueba.xlsx',
    nombre: 'Datos',
    oculta: false,
    autofiltro: null,
    filaEncabezado: 1,
    encabezado,
    columnas: lectura.detectarColumnas(encabezado),
    filas: filas.map((f, i) => ({ fila: i + 2, celdas: f.celdas || f, oculta: Boolean(f.oculta), porFiltro: false })),
    ...extra,
  };
}

function libro(hojas, quincena = null) {
  return { archivo: hojas[0].archivo, quincena, hojas };
}

function contarPorTipo(hallazgos) {
  return hallazgos.reduce((conteo, h) => ({ ...conteo, [h.tipo]: (conteo[h.tipo] || 0) + 1 }), {});
}

test('los libros de ejemplo producen exactamente los hallazgos sembrados', () => {
  const resultado = validaciones.validar(librosDeEjemplo());
  assert.deepEqual(contarPorTipo(resultado.hallazgos), { ...ANOMALIAS_SEMBRADAS.porTipo });
  assert.equal(resultado.resumen.enRiesgo, ANOMALIAS_SEMBRADAS.enRiesgo);
  assert.equal(resultado.archivos.length, ANOMALIAS_SEMBRADAS.archivos);
});

test('el cuadre de la hoja Detalle separa el monto visible del oculto', () => {
  const resultado = validaciones.validar(librosDeEjemplo());
  const detalle = resultado.hojas.find((h) => h.hoja === 'Detalle');
  assert.equal(detalle.totales.oculto, ANOMALIAS_SEMBRADAS.montoOcultoDetalle);
  assert.equal(detalle.totales.real - detalle.totales.visible, ANOMALIAS_SEMBRADAS.montoOcultoDetalle);
  assert.equal(detalle.columnaMonto, 'TOTAL');
});

test('semáforo: rojo con hallazgos altos, verde sin hallazgos', () => {
  const resultado = validaciones.validar(librosDeEjemplo());
  const porArchivo = Object.fromEntries(resultado.archivos.map((a) => [a.archivo, a.semaforo]));
  assert.equal(porArchivo['Facturacion Andina 1Q mayo (ficticio).xlsx'], 'rojo');
  assert.equal(porArchivo['Resguardos Andina 1Q mayo (ficticio).xlsx'], 'verde');
  assert.equal(porArchivo['Resguardos Andina 2Q mayo (ficticio).xlsx'], 'rojo');
});

test('el duplicado entre quincenas se marca en el archivo posterior y cita la fila original', () => {
  const { hallazgos } = validaciones.validar(librosDeEjemplo());
  const cruzados = hallazgos.filter((h) => h.tipo === 'DUPLICADO_ENTRE_HOJAS');
  assert.ok(cruzados.every((h) => h.archivo === 'Resguardos Andina 2Q mayo (ficticio).xlsx'));
  assert.match(cruzados[0].detalle, /Resguardos Andina 1Q mayo \(ficticio\)\.xlsx/);
  assert.deepEqual(cruzados.map((h) => h.monto), [130, 140]);
});

test('una fila oculta sin monto es severidad media y no suma al monto en riesgo', () => {
  const resultado = validaciones.validar([libro([hoja(['PO', 'TOTAL'], [['A', 10], { celdas: ['B', ''], oculta: true }])])]);
  const [oculta] = resultado.hallazgos.filter((h) => h.tipo === 'FILA_OCULTA');
  assert.equal(oculta.severidad, 'media');
  assert.equal(resultado.resumen.enRiesgo, 0);
});

test('las filas sin monto no se cuentan como duplicadas entre sí', () => {
  const { hallazgos } = validaciones.validar([libro([hoja(['PO', 'TOTAL'], [['A', ''], ['A', ''], ['B', 5]])])]);
  assert.deepEqual(contarPorTipo(hallazgos), { SIN_MONTO: 1 });
});

test('las columnas de periodo no impiden detectar un duplicado', () => {
  const filas = [['MAYO', '1Q', 'A', 10], ['MAYO', '2Q', 'A', 10]];
  const { hallazgos } = validaciones.validar([libro([hoja(['MES', 'QUINCENA', 'PO', 'TOTAL'], filas)])]);
  assert.equal(contarPorTipo(hallazgos).DUPLICADO, 1);
});

test('la quincena del nombre de archivo se usa cuando la hoja no tiene columna QUINCENA', () => {
  const filas = [[new Date(2026, 4, 3), 10], [new Date(2026, 4, 18), 20]];
  const { hallazgos } = validaciones.validar([libro([hoja(['FECHA', 'TOTAL'], filas)], '2Q')]);
  const fuera = hallazgos.filter((h) => h.tipo === 'FECHA_FUERA_DE_QUINCENA');
  assert.equal(fuera.length, 1);
  assert.match(fuera[0].detalle, /^1 fila con .* 1 en 2Q con fecha de la 1ra quincena de mayo\. Fila 2\.$/);
});

test('las fechas fuera de quincena se agrupan por mes para separar el rezago de los errores', () => {
  const filas = [
    ['ABRIL', '2Q', new Date(2026, 3, 5), 10],
    ['ABRIL', '2Q', new Date(2026, 3, 6), 10],
    ['ABRIL', '2Q', new Date(2026, 11, 20), 10], // diciembre: error de digitación aunque el día caiga en 2Q
    ['ABRIL', '2Q', '20/04/2026', 10],
    ['ABRIL', '1Q', '2026-04-28', 10],
    ['ABRIL', '2Q', new Date(2026, 4, 20), 10], // mayo: un mes de rezago se tolera y el día está en 2Q
  ];
  const { hallazgos } = validaciones.validar([libro([hoja(['MES', 'QUINCENA', 'FECHA', 'TOTAL'], filas)])]);
  const [fuera] = hallazgos.filter((h) => h.tipo === 'FECHA_FUERA_DE_QUINCENA');
  assert.match(fuera.detalle, /^4 filas/);
  assert.match(fuera.detalle, /2 en 2Q con fecha de la 1ra quincena de abril; /);
  assert.match(fuera.detalle, /1 en 1Q con fecha de la 2da quincena de abril/);
  assert.match(fuera.detalle, /1 de abril con fecha de diciembre/);
  assert.match(fuera.detalle, /Filas 2, 3, 4, 6\.$/);
});

test('mesDesdeTexto reconoce el mes en una celda o un nombre de archivo', () => {
  assert.equal(lectura.mesDesdeTexto('ABRIL'), 4);
  assert.equal(lectura.mesDesdeTexto('Consolidado DINET - Abril 2026.xlsx'), 4);
  assert.equal(lectura.mesDesdeTexto('Setiembre'), 9);
  assert.equal(lectura.mesDesdeTexto('septiembre'), 9);
  assert.equal(lectura.mesDesdeTexto('MES'), null);
});

test('partesDeFecha entiende Date, serie de Excel y texto', () => {
  const nueveDeMayo = { dia: 9, mes: 5, anio: 2026 };
  assert.deepEqual(validaciones.partesDeFecha(new Date(2026, 4, 9)), nueveDeMayo);
  assert.deepEqual(validaciones.partesDeFecha(46143), { dia: 1, mes: 5, anio: 2026 });
  assert.deepEqual(validaciones.partesDeFecha('09/05/2026'), nueveDeMayo);
  assert.deepEqual(validaciones.partesDeFecha('09/05/26'), nueveDeMayo);
  assert.deepEqual(validaciones.partesDeFecha('2026-05-09T00:00'), nueveDeMayo);
  assert.equal(validaciones.partesDeFecha('pendiente'), null);
  assert.equal(validaciones.partesDeFecha(12), null);
});

test('una hoja sin tabla reconocible solo informa si está oculta', () => {
  const sinTabla = { ...hoja([], []), encabezado: [], columnas: null, filaEncabezado: null, oculta: true };
  const { hallazgos } = validaciones.validar([libro([sinTabla])]);
  assert.deepEqual(contarPorTipo(hallazgos), { HOJA_OCULTA: 1 });
});

test('una hoja copiada entera en otro archivo es un solo hallazgo, no un duplicado por fila', () => {
  const filas = [['IGV', 0.18], ['FLETE LIMA', 120], ['FLETE PROVINCIA', 250]];
  const primero = hoja(['PARAMETRO', 'TOTAL'], filas, { archivo: '1Q.xlsx', nombre: 'Parámetros' });
  const segundo = hoja(['PARAMETRO', 'TOTAL'], filas, { archivo: '2Q.xlsx', nombre: 'Parámetros' });
  const resultado = validaciones.validar([libro([primero]), libro([segundo])]);
  assert.deepEqual(contarPorTipo(resultado.hallazgos), { HOJA_REPETIDA: 1 });
  assert.equal(resultado.hallazgos[0].archivo, '2Q.xlsx');
  assert.match(resultado.hallazgos[0].detalle, /1Q\.xlsx/);
  assert.equal(resultado.resumen.enRiesgo, 0);
});

test('una hoja copiada entera informa cuánto suma y ese monto aparece en el resumen', () => {
  const filas = [['A', 100], ['B', 200], ['C', 300]];
  const primero = hoja(['PO', 'TOTAL'], filas, { archivo: '1Q.xlsx' });
  const segundo = hoja(['PO', 'TOTAL'], filas, { archivo: '2Q.xlsx' });
  const resultado = validaciones.validar([libro([primero]), libro([segundo])]);
  const [copia] = resultado.hallazgos;
  assert.equal(copia.tipo, 'HOJA_REPETIDA');
  assert.equal(copia.monto, 600);
  assert.match(copia.detalle, /600\.00/);
  assert.equal(resultado.resumen.montoEnHojasCopiadas, 600);
});

test('una hoja oculta con montos es severidad media; sin montos, baja', () => {
  const conMontos = hoja(['PO', 'TOTAL'], [['A', 100]], { oculta: true, nombre: 'Con' });
  const sinMontos = hoja(['PO', 'TOTAL'], [['A', '']], { oculta: true, nombre: 'Sin' });
  const { hallazgos } = validaciones.validar([libro([conMontos, sinMontos])]);
  assert.deepEqual(hallazgos.map((h) => [h.hoja, h.severidad]), [['Con', 'media'], ['Sin', 'baja']]);
});

test('las filas de total no suman al total real ni cuentan como duplicadas', () => {
  const filas = [['A', 100], ['B', 200], ['TOTAL', 300]];
  const primero = hoja(['PO', 'MONTO'], filas, { archivo: '1Q.xlsx' });
  const segundo = hoja(['PO', 'MONTO'], [['C', 50], ['D', 250], ['TOTAL', 300]], { archivo: '2Q.xlsx' });
  const resultado = validaciones.validar([libro([primero]), libro([segundo])]);
  assert.equal(resultado.hojas[0].totales.real, 300);
  assert.deepEqual(resultado.hallazgos, []);
});

test('una fecha de otro año se marca aunque el mes coincida', () => {
  const filas = [[new Date(2025, 3, 20), 10], [new Date(2026, 3, 20), 10]];
  const datos = hoja(['FECHA', 'TOTAL'], filas, { archivo: 'Consolidado Abril 2026.xlsx' });
  const { hallazgos } = validaciones.validar([{ archivo: datos.archivo, quincena: null, mes: 4, anio: 2026, hojas: [datos] }]);
  const [fuera] = hallazgos.filter((h) => h.tipo === 'FECHA_FUERA_DE_QUINCENA');
  assert.match(fuera.detalle, /1 de abril 2026 con fecha de abril 2025/);
  assert.match(fuera.detalle, /Fila 2\.$/);
});

test('una fecha en cero (30/12/1899 en Excel) se informa como fecha en cero, no como otro mes', () => {
  const filas = [[new Date(1899, 11, 30), 10], [0, 10], [new Date(2026, 3, 20), 10]];
  const datos = hoja(['FECHA', 'TOTAL'], filas, { archivo: 'Consolidado Abril 2026.xlsx' });
  const { hallazgos } = validaciones.validar([{ archivo: datos.archivo, quincena: null, mes: 4, anio: 2026, hojas: [datos] }]);
  const [fuera] = hallazgos.filter((h) => h.tipo === 'FECHA_FUERA_DE_QUINCENA');
  assert.match(fuera.detalle, /^1 fila con "FECHA" fuera de su quincena: 1 con la fecha en cero/);
  assert.doesNotMatch(fuera.detalle, /diciembre/);
});

test('hallazgosACsv neutraliza también tabulador y retorno al inicio', () => {
  const csv = validaciones.hallazgosACsv([
    { tipo: 'DUPLICADO', severidad: 'alta', archivo: '\t=1+1', hoja: '\r@x', fila: 1, clave: '', monto: -5, detalle: '' },
  ]);
  const [, linea] = csv.split('\r\n');
  assert.match(linea, /;'\t=1\+1;/);
  assert.match(linea, /;"'\r@x";/);
  assert.match(linea, /;-5;/);
});

test('una hoja oculta con datos da un solo hallazgo que dice cuánto suma', () => {
  const oculta = hoja(['PO', 'TOTAL'], [['A', 100], ['B', ''], [], ['A', 100]], { oculta: true });
  const { hallazgos } = validaciones.validar([libro([oculta])]);
  assert.deepEqual(contarPorTipo(hallazgos), { HOJA_OCULTA: 1 });
  assert.match(hallazgos[0].detalle, /3 filas con datos/);
  assert.match(hallazgos[0].detalle, /200/);
});

test('un duplicado sin monto es severidad media y un autofiltro que no esconde nada es baja', () => {
  const datos = hoja(['ZONA', 'REGION', 'NOTA'], [['LIMA', 'COSTA', 'x'], ['LIMA', 'COSTA', 'x']], { autofiltro: 'A1:C3' });
  const { hallazgos } = validaciones.validar([libro([datos])]);
  assert.equal(hallazgos.find((h) => h.tipo === 'DUPLICADO').severidad, 'media');
  assert.equal(hallazgos.find((h) => h.tipo === 'AUTOFILTRO').severidad, 'baja');
});

test('la columna de monto se puede corregir por hoja', () => {
  const datos = hoja(['PO', 'TARIFA', 'TOTAL'], [['A', 1, 100], { celdas: ['B', 2, 200], oculta: true }]);
  const resultado = validaciones.validar([libro([datos])], { montoPorHoja: { 'prueba.xlsx::Datos': 1 } });
  assert.equal(resultado.hojas[0].columnaMonto, 'TARIFA');
  assert.equal(resultado.hojas[0].totales.oculto, 2);
});

test('hallazgosACsv escribe una fila por hallazgo y protege el punto y coma', () => {
  const csv = validaciones.hallazgosACsv([
    { tipo: 'DUPLICADO', severidad: 'alta', archivo: 'a;b.xlsx', hoja: 'H', fila: 3, clave: 'A', monto: 10, detalle: 'x "y"' },
  ]);
  const lineas = csv.trim().split('\r\n');
  assert.equal(lineas.length, 2);
  assert.match(lineas[1], /"a;b\.xlsx"/);
  assert.match(lineas[1], /"x ""y"""/);
});
