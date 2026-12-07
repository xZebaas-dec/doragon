'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const lectura = require('../js/lectura.js');
const costeo = require('../js/costeo.js');
const { crearArchivosDeEjemplo, ANOMALIAS_SEMBRADAS } = require('../js/datos-ejemplo.js');

const XLSX = require(path.join(__dirname, '..', 'vendor', 'xlsx.full.min.js'));

function libroDeEjemplo() {
  const [archivo] = crearArchivosDeEjemplo(XLSX);
  return lectura.leerLibro(XLSX, archivo.contenido, archivo.nombre);
}

function orden(extra) {
  return { fila: 2, op: 'OP-1', producto: 'A', fecha: new Date(2026, 10, 5), planificadas: 10, buenas: 10, rechazadas: 0, horas: 10, ...extra };
}

function consumo(extra) {
  return { fila: 2, op: 'OP-1', material: 'X', cantidad: 20, costo: 2, ...extra };
}

/** Estándar de A: 2 X a 2 + 1 h a 20 = 24 por unidad. */
const ESTANDAR_A = [{ fila: 2, producto: 'A', material: 'X', cantidadPorUnidad: 2, costoEstandar: 2, horasPorUnidad: 1, tarifaHora: 20 }];

function costear(ordenes, consumos, estandar = ESTANDAR_A, opciones = {}) {
  const hoja = (registros) => ({ registros, filasInvalidas: [] });
  return costeo.costear({ ordenes: hoja(ordenes), consumos: hoja(consumos), estandar: hoja(estandar) }, opciones);
}

function contarPorTipo(hallazgos) {
  return hallazgos.reduce((c, h) => ({ ...c, [h.tipo]: (c[h.tipo] || 0) + 1 }), {});
}

test('el libro de ejemplo produce exactamente los hallazgos sembrados y el sobrecosto exacto', () => {
  const resultado = costeo.costear(libroDeEjemplo());
  assert.deepEqual(contarPorTipo(resultado.hallazgos), { ...ANOMALIAS_SEMBRADAS.porTipo });
  assert.equal(resultado.resumen.ordenes, ANOMALIAS_SEMBRADAS.ordenes);
  assert.equal(resultado.resumen.ordenesCosteadas, ANOMALIAS_SEMBRADAS.ordenesCosteadas);
  assert.equal(resultado.resumen.sobrecostoTotal, ANOMALIAS_SEMBRADAS.sobrecostoTotal);
});

test('una orden al estándar no tiene variación ni hallazgos', () => {
  const resultado = costear([orden()], [consumo()]);
  const [op] = resultado.porOrden;
  assert.deepEqual([op.costoEstandar, op.costoReal, op.variacion, op.variacionMaterial, op.variacionManoDeObra], [240, 240, 0, 0, 0]);
  assert.deepEqual(resultado.hallazgos, []);
});

test('el estándar se calcula sobre las unidades buenas; la merma encarece el costo unitario real', () => {
  const resultado = costear([orden({ buenas: 8, rechazadas: 2 })], [consumo()]);
  const [op] = resultado.porOrden;
  assert.equal(op.costoEstandar, 192); // 8 × 24
  assert.equal(op.costoReal, 240);
  assert.equal(op.mermaPct, 20);
  assert.equal(op.costoUnitarioReal, 30);
  assert.deepEqual(contarPorTipo(resultado.hallazgos), { MERMA_ALTA: 1, COSTO_UNITARIO_SUPERIOR: 1 });
});

test('sobreconsumo y precio desviado se separan: cantidad contra estándar y precio contra estándar', () => {
  const sobre = costear([orden()], [consumo({ cantidad: 23 })]); // 15 % más
  assert.equal(contarPorTipo(sobre.hallazgos).SOBRECONSUMO_MATERIAL, 1);
  assert.equal(sobre.hallazgos.find((h) => h.tipo === 'SOBRECONSUMO_MATERIAL').monto, 6); // 3 × 2
  const precio = costear([orden()], [consumo({ costo: 2.5 })]);
  assert.equal(contarPorTipo(precio.hallazgos).PRECIO_MATERIAL_DESVIADO, 1);
  assert.equal(precio.hallazgos.find((h) => h.tipo === 'PRECIO_MATERIAL_DESVIADO').monto, 10); // 20 × 0.5
});

test('un material fuera del estándar se informa y suma al costo real', () => {
  const resultado = costear([orden()], [consumo(), consumo({ fila: 3, material: 'Y', cantidad: 1, costo: 7 })]);
  assert.equal(contarPorTipo(resultado.hallazgos).MATERIAL_NO_ESTANDAR, 1);
  assert.equal(resultado.porOrden[0].costoReal, 247);
});

test('horas excedidas se valoran a la tarifa del estándar', () => {
  const resultado = costear([orden({ horas: 13 })], [consumo()]);
  const [h] = resultado.hallazgos.filter((x) => x.tipo === 'HORAS_EXCEDIDAS');
  assert.equal(h.monto, 60); // 3 h × 20
});

test('rendimiento bajo sin rechazo: la orden se quedó corta', () => {
  const { hallazgos } = costear([orden({ buenas: 8 })], [consumo({ cantidad: 16 })]);
  assert.equal(contarPorTipo(hallazgos).RENDIMIENTO_BAJO, 1);
});

test('una orden sin estándar no se costea y se avisa; una sin consumos se avisa y su variación se excluye del total', () => {
  const sinEstandar = costear([orden({ producto: 'Z' })], [consumo()]);
  assert.equal(contarPorTipo(sinEstandar.hallazgos).SIN_ESTANDAR, 1);
  assert.equal(sinEstandar.resumen.ordenesCosteadas, 0);
  const sinConsumos = costear([orden()], []);
  assert.equal(contarPorTipo(sinConsumos.hallazgos).OP_SIN_CONSUMOS, 1);
  assert.equal(sinConsumos.resumen.sobrecostoTotal, 0);
  assert.equal(sinConsumos.resumen.sobrecostoConTodas, -40); // 10 h × 20 = 200 real vs 240 estándar
});

test('las tolerancias de sobreconsumo y merma son configurables', () => {
  const ordenes = [orden({ buenas: 9, rechazadas: 1 })];
  const consumos = [consumo({ cantidad: 20.8 })]; // 4 % más
  assert.deepEqual(contarPorTipo(costear(ordenes, consumos).hallazgos), { MERMA_ALTA: 1, COSTO_UNITARIO_SUPERIOR: 1 });
  const laxo = costear(ordenes, consumos, ESTANDAR_A, { toleranciaConsumoPct: 10, mermaMaximaPct: 15 });
  assert.deepEqual(contarPorTipo(laxo.hallazgos), { COSTO_UNITARIO_SUPERIOR: 1 });
});

test('porProducto agrega órdenes, unidades, estándar, real y merma', () => {
  const resultado = costear([orden(), orden({ fila: 3, op: 'OP-2', buenas: 9, rechazadas: 1 })], [consumo(), consumo({ fila: 3, op: 'OP-2' })]);
  const [p] = resultado.porProducto;
  assert.deepEqual([p.producto, p.ordenes, p.buenas, p.rechazadas, p.costoEstandar, p.costoReal], ['A', 2, 19, 1, 456, 480]);
  assert.equal(p.mermaPct, 5);
});

test('cero buenas con rechazadas: merma 100 %, sin costo unitario y sin división por cero', () => {
  const resultado = costear([orden({ buenas: 0, rechazadas: 10 })], [consumo()]);
  const [op] = resultado.porOrden;
  assert.equal(op.mermaPct, 100);
  assert.equal(op.costoUnitarioReal, null);
  assert.equal(op.costoEstandar, 0);
  assert.equal(contarPorTipo(resultado.hallazgos).MERMA_ALTA, 1);
});

test('consumos de órdenes que no están en la hoja de órdenes se avisan y no se costean', () => {
  const resultado = costear([orden()], [consumo(), consumo({ fila: 3, op: 'OP-999' })]);
  assert.equal(resultado.avisos.length, 1);
  assert.match(resultado.avisos[0], /OP-999|1 filas de consumos/);
  assert.equal(resultado.porOrden[0].costoReal, 240);
});

test('las filas descartadas en la lectura aparecen como avisos', () => {
  const hoja = (registros, filasInvalidas = []) => ({ registros, filasInvalidas });
  const resultado = costeo.costear({ ordenes: hoja([orden()], [{ fila: 5, motivo: 'planificadas vacío' }]), consumos: hoja([consumo()]), estandar: hoja(ESTANDAR_A) });
  assert.equal(resultado.resumen.filasDescartadas, 1);
  assert.match(resultado.avisos[0], /Fila 5 de órdenes/);
});

test('una OP repetida en la hoja de órdenes se fusiona y se avisa, sin duplicar el material', () => {
  const resultado = costear([orden({ fila: 2, buenas: 5, horas: 5 }), orden({ fila: 3, buenas: 5, horas: 5 })], [consumo()]);
  assert.equal(resultado.porOrden.length, 1);
  assert.equal(resultado.porOrden[0].costoReal, 240);
  assert.equal(resultado.porOrden[0].buenas, 10);
  assert.match(resultado.avisos.join(' '), /OP-1 .*2 filas/);
});

test('las claves de OP se emparejan aunque difieran en prefijo o ceros: OP-1001, 1001 y 001001', () => {
  const ordenes = [orden({ op: 'OP-1001' }), orden({ fila: 3, op: '1002' })];
  const consumos = [consumo({ op: '1001' }), consumo({ fila: 3, op: 'OP 001002' })];
  const resultado = costear(ordenes, consumos);
  assert.equal(contarPorTipo(resultado.hallazgos).OP_SIN_CONSUMOS, undefined);
  assert.equal(resultado.resumen.ordenesSinConsumos, 0);
});

test('si más de la mitad de los consumos no encuentran orden, el aviso lo dice en voz alta', () => {
  const resultado = costear([orden()], [consumo({ op: 'X-1' }), consumo({ fila: 3, op: 'X-2' }), consumo({ fila: 4 })]);
  assert.match(resultado.avisos.join(' '), /mayoría|2 de 3/);
});

test('horas en cero con estándar de horas se avisa en vez de contarse como ahorro', () => {
  const resultado = costear([orden({ horas: 0 })], [consumo()]);
  assert.equal(contarPorTipo(resultado.hallazgos).HORAS_SIN_REGISTRAR, 1);
  assert.equal(resultado.porOrden[0].variacionManoDeObra, 0); // no se cuenta como ahorro
});

test('un material repetido en el estándar del mismo producto se suma y se avisa', () => {
  const estandar = [...ESTANDAR_A, { fila: 3, producto: 'A', material: 'X', cantidadPorUnidad: 1, costoEstandar: 2, horasPorUnidad: 1, tarifaHora: 20 }];
  const resultado = costear([orden()], [consumo({ cantidad: 30 })], estandar);
  assert.equal(resultado.porOrden[0].materialEstandar, 60); // (2 + 1) × 2 × 10
  assert.equal(contarPorTipo(resultado.hallazgos).SOBRECONSUMO_MATERIAL, undefined);
  assert.match(resultado.avisos.join(' '), /X .*dos veces|repetido/i);
});

test('las devoluciones a almacén (cantidad negativa en consumos) restan del consumo', () => {
  const resultado = costear([orden()], [consumo({ cantidad: 25 }), consumo({ fila: 3, cantidad: -5 })]);
  assert.equal(resultado.porOrden[0].materialReal, 40);
  assert.deepEqual(resultado.hallazgos, []);
});

test('planificadas en cero no dispara rendimiento bajo', () => {
  const { hallazgos } = costear([orden({ planificadas: 0 })], [consumo()]);
  assert.equal(contarPorTipo(hallazgos).RENDIMIENTO_BAJO, undefined);
});

test('el resumen cuadra: costo estándar y real son de las mismas órdenes que el sobrecosto', () => {
  const resultado = costear([orden(), orden({ fila: 3, op: 'OP-2' })], [consumo()]);
  const { resumen } = resultado;
  assert.equal(resumen.costoReal - resumen.costoEstandar, resumen.sobrecostoTotal);
  assert.equal(resumen.ordenesSinConsumos, 1);
});

test('hallazgosACsv escribe sep, encabezado y una fila por hallazgo con protección de fórmulas', () => {
  const csv = costeo.hallazgosACsv([{ tipo: 'SIN_ESTANDAR', severidad: 'alta', op: '=1', producto: 'A', material: '', monto: 0, detalle: 'a;b', fila: 2 }]);
  const lineas = csv.trim().split('\r\n');
  assert.equal(lineas[0], 'sep=;');
  assert.equal(lineas.length, 3);
  assert.match(lineas[2], /'=1/);
  assert.match(lineas[2], /"a;b"/);
});
