'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const lectura = require('../js/lectura.js');
const { crearArchivosDeEjemplo } = require('../js/datos-ejemplo.js');

const XLSX = require(path.join(__dirname, '..', 'vendor', 'xlsx.full.min.js'));

function libroDesde(hojas) {
  const libro = XLSX.utils.book_new();
  Object.entries(hojas).forEach(([nombre, filas]) => XLSX.utils.book_append_sheet(libro, XLSX.utils.aoa_to_sheet(filas, { cellDates: true }), nombre));
  return new Uint8Array(XLSX.write(libro, { type: 'array', bookType: 'xlsx', cellDates: true }));
}

test('parsearNumero no confunde "0,125" con miles ni rechaza negativos', () => {
  assert.equal(lectura.parsearNumero('0,125'), 0.125);
  assert.equal(lectura.parsearNumero('0.125'), 0.125);
  assert.equal(lectura.parsearNumero('-5'), -5);
});

test('claveDeOp iguala OP-1001, 1001, 001001 y "N° 1001"', () => {
  assert.equal(lectura.claveDeOp('OP-1001'), '1001');
  assert.equal(lectura.claveDeOp(1001), '1001');
  assert.equal(lectura.claveDeOp('001001'), '1001');
  assert.equal(lectura.claveDeOp('N° 1001'), '1001');
  assert.equal(lectura.claveDeOp('OP-A7'), 'OP-A7'); // sin parte numérica pura, se deja como está
});

test('parsearNumero acepta formatos peruanos y europeos', () => {
  assert.equal(lectura.parsearNumero('1,250.50'), 1250.5);
  assert.equal(lectura.parsearNumero('1.250,50'), 1250.5);
  assert.equal(lectura.parsearNumero('S/ 4,200'), 4200);
  assert.equal(lectura.parsearNumero(320), 320);
  assert.ok(Number.isNaN(lectura.parsearNumero('')));
  assert.ok(Number.isNaN(lectura.parsearNumero('OP-1001')));
});

test('leerLibro lee las tres hojas del ejemplo y normaliza claves', () => {
  const [archivo] = crearArchivosDeEjemplo(XLSX);
  const libro = lectura.leerLibro(XLSX, archivo.contenido, archivo.nombre);
  assert.equal(libro.ordenes.registros.length, 12);
  assert.equal(libro.consumos.registros.length, 26);
  assert.equal(libro.estandar.registros.length, 7);
  const [op] = libro.ordenes.registros;
  assert.equal(op.op, 'OP-1001');
  assert.equal(op.producto, 'REJA-120');
  assert.ok(op.fecha instanceof Date);
  assert.deepEqual([op.planificadas, op.buenas, op.rechazadas, op.horas], [50, 50, 0, 40]);
  const [c] = libro.consumos.registros;
  assert.deepEqual([c.op, c.material, c.cantidad, c.costo], ['OP-1001', 'TUBO CUADRADO 1"', 100, 18]);
  const [e] = libro.estandar.registros;
  assert.deepEqual([e.producto, e.material, e.cantidadPorUnidad, e.costoEstandar, e.horasPorUnidad, e.tarifaHora], ['REJA-120', 'TUBO CUADRADO 1"', 2, 18, 0.8, 25]);
});

test('leerLibro acepta alias y hojas con nombres parecidos', () => {
  const bytes = libroDesde({
    'Órdenes de producción': [['N° OP', 'Artículo', 'Fecha', 'Cantidad', 'Buenas', 'Scrap', 'Horas'], ['1', 'A', '05/11/2026', 10, 9, 1, 8]],
    'Consumo de materiales': [['Orden', 'Insumo', 'Cant.', 'Precio'], ['1', 'X', 20, 2]],
    'Receta': [['Producto', 'Insumo', 'Cantidad por unidad', 'Costo estándar', 'Horas por unidad', 'Tarifa hora'], ['A', 'X', 2, 2, 0.8, 25]],
  });
  const libro = lectura.leerLibro(XLSX, bytes, 'p.xlsx');
  assert.equal(libro.ordenes.registros[0].op, '1');
  assert.equal(libro.ordenes.registros[0].rechazadas, 1);
  assert.equal(libro.consumos.registros[0].material, 'X');
  assert.equal(libro.estandar.registros[0].tarifaHora, 25);
});

test('leerLibro tolera rechazadas y horas vacías (valen 0) y exige estándar', () => {
  const bytes = libroDesde({
    ORDENES: [['OP', 'PRODUCTO', 'FECHA', 'UNIDADES PLANIFICADAS', 'UNIDADES BUENAS'], ['1', 'A', '05/11/2026', 10, 10]],
    CONSUMOS: [['OP', 'MATERIAL', 'CANTIDAD', 'COSTO UNITARIO'], ['1', 'X', 20, 2]],
  });
  assert.throws(() => lectura.leerLibro(XLSX, bytes, 'p.xlsx'), (e) => e instanceof lectura.ErrorDeLectura && /est[áa]ndar/i.test(e.message));
  const conEstandar = libroDesde({
    ORDENES: [['OP', 'PRODUCTO', 'FECHA', 'UNIDADES PLANIFICADAS', 'UNIDADES BUENAS'], ['1', 'A', '05/11/2026', 10, 10]],
    CONSUMOS: [['OP', 'MATERIAL', 'CANTIDAD', 'COSTO UNITARIO'], ['1', 'X', 20, 2]],
    ESTANDAR: [['PRODUCTO', 'MATERIAL', 'CANTIDAD POR UNIDAD', 'COSTO UNITARIO ESTANDAR', 'HORAS POR UNIDAD', 'TARIFA HORA'], ['A', 'X', 2, 2, 1, 20]],
  });
  const libro = lectura.leerLibro(XLSX, conEstandar, 'p.xlsx');
  assert.equal(libro.ordenes.registros[0].rechazadas, 0);
  assert.equal(libro.ordenes.registros[0].horas, 0);
});

test('leerLibro descarta filas con cantidades no numéricas y lo informa', () => {
  const bytes = libroDesde({
    ORDENES: [['OP', 'PRODUCTO', 'FECHA', 'UNIDADES PLANIFICADAS', 'UNIDADES BUENAS'], ['1', 'A', '05/11/2026', 'diez', 10], ['2', 'A', '05/11/2026', 10, 10]],
    CONSUMOS: [['OP', 'MATERIAL', 'CANTIDAD', 'COSTO UNITARIO'], ['2', 'X', 20, 2]],
    ESTANDAR: [['PRODUCTO', 'MATERIAL', 'CANTIDAD POR UNIDAD', 'COSTO UNITARIO ESTANDAR', 'HORAS POR UNIDAD', 'TARIFA HORA'], ['A', 'X', 2, 2, 1, 20]],
  });
  const libro = lectura.leerLibro(XLSX, bytes, 'p.xlsx');
  assert.equal(libro.ordenes.registros.length, 1);
  assert.deepEqual(libro.ordenes.filasInvalidas.map((f) => f.fila), [2]);
});
