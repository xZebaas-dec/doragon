'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const lectura = require('../js/lectura.js');
const liquidacion = require('../js/liquidacion.js');
const { crearArchivosDeEjemplo, ANOMALIAS_SEMBRADAS, FECHA_DE_CORTE } = require('../js/datos-ejemplo.js');

const XLSX = require(path.join(__dirname, '..', 'vendor', 'xlsx.full.min.js'));
const CORTE = new Date(2026, 10, 30);

function libroDeEjemplo() {
  const [archivo] = crearArchivosDeEjemplo(XLSX);
  return lectura.leerLibro(XLSX, archivo.contenido, archivo.nombre);
}

function dia(d, mes = 10) {
  return new Date(2026, mes, d);
}

/** Viaje mínimo con la forma que devuelve lectura.leerLibro. */
function viaje(extra) {
  return {
    fila: 2, fecha: dia(5), placa: 'ABC-123', conductor: 'X', origen: 'LIMA', destino: 'ICA', cliente: 'C', guia: 'T001-000001',
    flete: 1000, peajes: 50, combustible: 300, viaticos: 100, otros: 0, cobrado: null, detraccion: null, ...extra,
  };
}

function liquidar(viajes, opciones = {}) {
  return liquidacion.liquidar({ viajes: { registros: viajes, filasInvalidas: [] } }, { fechaDeCorte: CORTE, ...opciones });
}

function contarPorTipo(hallazgos) {
  return hallazgos.reduce((c, h) => ({ ...c, [h.tipo]: (c[h.tipo] || 0) + 1 }), {});
}

test('el libro de ejemplo produce exactamente los hallazgos sembrados y el margen exacto', () => {
  const resultado = liquidacion.liquidar(libroDeEjemplo(), { fechaDeCorte: FECHA_DE_CORTE });
  assert.deepEqual(contarPorTipo(resultado.hallazgos), { ...ANOMALIAS_SEMBRADAS.porTipo });
  assert.equal(resultado.resumen.viajes, ANOMALIAS_SEMBRADAS.viajes);
  assert.equal(resultado.porUnidad.length, ANOMALIAS_SEMBRADAS.unidades);
  assert.equal(resultado.resumen.fleteTotal, ANOMALIAS_SEMBRADAS.fleteTotal);
  assert.equal(resultado.resumen.gastosTotal, ANOMALIAS_SEMBRADAS.gastosTotal);
  assert.equal(resultado.resumen.margenNeto, ANOMALIAS_SEMBRADAS.margenNeto);
});

test('calcularImpuestos aplica IGV 18 % y detracción 4 % sobre el total solo si supera S/ 400', () => {
  const con = liquidacion.calcularImpuestos(1800, liquidacion.OPCIONES_POR_DEFECTO);
  assert.equal(con.igv, 324);
  assert.equal(con.total, 2124);
  assert.equal(con.detraccion, 85); // 84.96 redondeado al sol, como lo deposita el banco
  assert.equal(con.neto, 2039);
  const sin = liquidacion.calcularImpuestos(300, liquidacion.OPCIONES_POR_DEFECTO);
  assert.equal(sin.total, 354);
  assert.equal(sin.detraccion, 0);
  const sinIgv = liquidacion.calcularImpuestos(1800, { ...liquidacion.OPCIONES_POR_DEFECTO, conIgv: false });
  assert.equal(sinIgv.igv, 0);
  assert.equal(sinIgv.total, 1800);
  assert.equal(sinIgv.detraccion, 72);
});

test('un viaje con gastos mayores que el flete es hallazgo alto y resta del margen', () => {
  const resultado = liquidar([viaje({ flete: 400, otros: 500 })]);
  assert.equal(contarPorTipo(resultado.hallazgos).GASTOS_SUPERAN_FLETE, 1);
  assert.equal(resultado.resumen.margenNeto, -550);
  assert.equal(resultado.hallazgos[0].monto, 550);
});

test('el margen bajo usa el umbral configurable', () => {
  // margen = (1000 − 450) / 1000 = 55 %
  assert.equal(contarPorTipo(liquidar([viaje()]).hallazgos).MARGEN_BAJO, undefined);
  assert.equal(contarPorTipo(liquidar([viaje()], { margenMinimoPct: 60 }).hallazgos).MARGEN_BAJO, 1);
});

test('combustible y viáticos atípicos se comparan con la mediana de la misma ruta, no de toda la flota', () => {
  const ruta = (extra) => viaje({ origen: 'LIMA', destino: 'ICA', ...extra });
  const viajes = [
    ruta({ fila: 2, guia: 'A', combustible: 300 }), ruta({ fila: 3, guia: 'B', combustible: 310 }), ruta({ fila: 4, guia: 'C', combustible: 320 }),
    ruta({ fila: 5, guia: 'D', combustible: 700 }), // más de 1,5 × 310
    viaje({ fila: 6, guia: 'E', origen: 'LIMA', destino: 'PIURA', combustible: 1500 }), // otra ruta, único viaje: no se compara
  ];
  const { hallazgos } = liquidar(viajes);
  const atipicos = hallazgos.filter((h) => h.tipo === 'COMBUSTIBLE_ATIPICO');
  assert.deepEqual(atipicos.map((h) => h.guia), ['D']);
  assert.match(atipicos[0].detalle, /mediana/);
});

test('la guía repetida se marca en la segunda aparición y cita la fila original', () => {
  const { hallazgos } = liquidar([viaje({ fila: 2, guia: 'T001-000001' }), viaje({ fila: 3, guia: 'T001-000001', fecha: dia(6) })]);
  const [rep] = hallazgos.filter((h) => h.tipo === 'GUIA_REPETIDA');
  assert.equal(rep.fila, 3);
  assert.match(rep.detalle, /fila 2/);
});

test('detracción: faltante si se cobró sin depósito, insuficiente si es menor; no aplica bajo el umbral ni sin cobro', () => {
  const casos = [
    viaje({ fila: 2, guia: 'A', cobrado: 1180, detraccion: 0 }), // faltante
    viaje({ fila: 3, guia: 'B', cobrado: 1180, detraccion: 20 }), // insuficiente (esperado 47)
    viaje({ fila: 4, guia: 'C', cobrado: 1180, detraccion: 47 }), // bien
    viaje({ fila: 5, guia: 'D', flete: 300, cobrado: 354, detraccion: 0 }), // bajo el umbral
    viaje({ fila: 6, guia: 'E', cobrado: null, detraccion: null }), // sin cobrar: nada que depositar aún
  ];
  const { hallazgos } = liquidar(casos);
  const porGuia = Object.fromEntries(hallazgos.filter((h) => /DETRACCION/.test(h.tipo)).map((h) => [h.guia, h.tipo]));
  assert.deepEqual(porGuia, { A: 'DETRACCION_FALTANTE', B: 'DETRACCION_INSUFICIENTE' });
});

test('un viaje cobrado por menos del total con IGV se informa con la diferencia', () => {
  const { hallazgos } = liquidar([viaje({ cobrado: 1000, detraccion: 47 })]);
  const [menor] = hallazgos.filter((h) => h.tipo === 'COBRO_MENOR');
  assert.equal(menor.monto, 180);
});

test('un viaje sin cobrar se avisa solo después del plazo', () => {
  const { hallazgos } = liquidar([viaje({ fila: 2, guia: 'A', fecha: dia(1, 9) }), viaje({ fila: 3, guia: 'B', fecha: dia(20) })], { diasParaCobrar: 30 });
  assert.deepEqual(hallazgos.filter((h) => h.tipo === 'VIAJE_SIN_COBRAR').map((h) => h.guia), ['A']);
});

test('sin flete el viaje se lista aparte y no entra en el margen', () => {
  const resultado = liquidar([viaje({ flete: null })]);
  assert.equal(contarPorTipo(resultado.hallazgos).SIN_FLETE, 1);
  assert.equal(resultado.resumen.fleteTotal, 0);
  assert.equal(resultado.resumen.gastosTotal, 450);
});

test('las fechas fuera del mes del corte se avisan una vez por hoja', () => {
  const { hallazgos } = liquidar([viaje({ fila: 2, guia: 'A', fecha: dia(5, 9) }), viaje({ fila: 3, guia: 'B', fecha: dia(6, 9) }), viaje({ fila: 4, guia: 'C' })]);
  const fuera = hallazgos.filter((h) => h.tipo === 'FECHA_FUERA_DE_PERIODO');
  assert.equal(fuera.length, 1);
  assert.match(fuera[0].detalle, /2 viajes/);
});

test('porUnidad y porConductor suman viajes, flete, gastos, margen y detracción retenida', () => {
  const viajes = [viaje({ fila: 2, guia: 'A', placa: 'P1', conductor: 'J', cobrado: 1180, detraccion: 47 }), viaje({ fila: 3, guia: 'B', placa: 'P1', conductor: 'K' }), viaje({ fila: 4, guia: 'C', placa: 'P2', conductor: 'J' })];
  const resultado = liquidar(viajes);
  const p1 = resultado.porUnidad.find((u) => u.placa === 'P1');
  assert.deepEqual([p1.viajes, p1.flete, p1.gastos, p1.margen, p1.detraccionRetenida], [2, 2000, 900, 1100, 47]);
  const j = resultado.porConductor.find((c) => c.conductor === 'J');
  assert.equal(j.viajes, 2);
  assert.equal(resultado.resumen.margenPct, 55);
});

test('aFacturar lista por viaje flete, IGV, detracción y neto a cobrar', () => {
  const resultado = liquidar([viaje()]);
  const [a] = resultado.aFacturar;
  assert.deepEqual([a.flete, a.igv, a.total, a.detraccion, a.neto], [1000, 180, 1180, 47, 1133]);
});

test('un flete en cero se trata como viaje sin flete y no rompe la liquidación', () => {
  const resultado = liquidar([viaje({ flete: 0, peajes: 0, combustible: 0, viaticos: 0 })]);
  assert.equal(contarPorTipo(resultado.hallazgos).SIN_FLETE, 1);
});

test('por cobrar suma lo que falta de cada viaje, también en los pagos parciales', () => {
  const resultado = liquidar([viaje({ fila: 2, guia: 'A', cobrado: 500 }), viaje({ fila: 3, guia: 'B' })]);
  assert.equal(resultado.resumen.porCobrar, 680 + 1180);
});

test('la guía se normaliza: T001-14, T001-000014 y "t001 - 14" son la misma; S/N y - no cuentan', () => {
  const viajes = [
    viaje({ fila: 2, guia: 'T001-14' }), viaje({ fila: 3, guia: 'T001-000014' }), viaje({ fila: 4, guia: 't001 - 14' }),
    viaje({ fila: 5, guia: 'S/N' }), viaje({ fila: 6, guia: '-' }), viaje({ fila: 7, guia: 'S/N' }),
  ];
  const rep = liquidar(viajes).hallazgos.filter((h) => h.tipo === 'GUIA_REPETIDA');
  assert.deepEqual(rep.map((h) => h.fila), [3, 4]);
});

test('placa y conductor se normalizan al agrupar', () => {
  const viajes = [viaje({ fila: 2, guia: 'A', placa: 'abc-123', conductor: 'juan pérez' }), viaje({ fila: 3, guia: 'B', placa: 'ABC 123', conductor: 'JUAN PEREZ' })];
  const resultado = liquidar(viajes);
  assert.equal(resultado.porUnidad.length, 1);
  assert.equal(resultado.porConductor.length, 1);
});

test('los viajes posteriores al corte no entran y se informan', () => {
  const resultado = liquidar([viaje({ fila: 2, guia: 'A', fecha: dia(5) }), viaje({ fila: 3, guia: 'B', fecha: dia(5, 11) })]);
  assert.equal(resultado.resumen.viajes, 1);
  assert.equal(resultado.resumen.viajesPosteriores, 1);
});

test('la alerta de detracción depositada compara solo viajes cobrados', () => {
  const resultado = liquidar([viaje({ fila: 2, guia: 'A', cobrado: 1180, detraccion: 47 }), viaje({ fila: 3, guia: 'B' })]);
  assert.equal(resultado.resumen.detraccionEsperadaCobrada, 47);
  assert.equal(resultado.resumen.detraccionDepositada, 47);
});

test('hallazgosACsv escribe una fila por hallazgo y protege fórmulas', () => {
  const csv = liquidacion.hallazgosACsv([{ tipo: 'SIN_FLETE', severidad: 'alta', fila: 2, fecha: dia(5), placa: '=1', conductor: 'X', guia: 'A', monto: 0, detalle: 'a;b' }]);
  const lineas = csv.trim().split('\r\n');
  assert.equal(lineas[0], 'sep=;');
  assert.equal(lineas.length, 3);
  assert.match(lineas[2], /'=1/);
  assert.match(lineas[2], /"a;b"/);
  assert.match(lineas[2], /05\/11\/2026/);
});
