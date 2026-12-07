'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const lectura = require('../js/lectura.js');
const antiguedad = require('../js/antiguedad.js');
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

/** Factura mínima con la forma que devuelve lectura.leerLibro. */
function factura(extra) {
  return {
    fila: 2, ruc: '20100000009', cliente: 'A', comprobante: 'F001-00000001',
    emision: dia(1, 9), vencimiento: dia(31, 9), total: 100, vendedor: '', ...extra,
  };
}

function analizar(facturas, cobros = null, opciones = {}) {
  return antiguedad.analizar({ facturas: { registros: facturas, filasInvalidas: [] }, cobros: cobros && { registros: cobros, filasInvalidas: [] } }, { fechaDeCorte: CORTE, ...opciones });
}

function contarPorTipo(hallazgos) {
  return hallazgos.reduce((c, h) => ({ ...c, [h.tipo]: (c[h.tipo] || 0) + 1 }), {});
}

test('el libro de ejemplo produce exactamente los hallazgos sembrados', () => {
  const resultado = antiguedad.analizar(libroDeEjemplo(), { fechaDeCorte: FECHA_DE_CORTE });
  assert.deepEqual(contarPorTipo(resultado.hallazgos), { ...ANOMALIAS_SEMBRADAS.porTipo });
  assert.equal(resultado.resumen.carteraVencida, ANOMALIAS_SEMBRADAS.carteraVencida);
  assert.equal(resultado.resumen.totalFacturado, ANOMALIAS_SEMBRADAS.totalFacturado);
  assert.equal(resultado.resumen.clientes, ANOMALIAS_SEMBRADAS.clientes);
  assert.equal(resultado.resumen.facturas, ANOMALIAS_SEMBRADAS.facturas);
});

test('diasVencidos cuenta desde el vencimiento hasta el corte', () => {
  assert.equal(antiguedad.diasVencidos(dia(20), CORTE), 10);
  assert.equal(antiguedad.diasVencidos(dia(30), CORTE), 0);
  assert.equal(antiguedad.diasVencidos(dia(5, 11), CORTE), -5);
});

test('tramoDeAntiguedad clasifica en cuatro tramos y "al día"', () => {
  assert.equal(antiguedad.tramoDeAntiguedad(-1), 'AL_DIA');
  assert.equal(antiguedad.tramoDeAntiguedad(0), 'AL_DIA');
  assert.equal(antiguedad.tramoDeAntiguedad(1), 'VENCIDA_0_30');
  assert.equal(antiguedad.tramoDeAntiguedad(30), 'VENCIDA_0_30');
  assert.equal(antiguedad.tramoDeAntiguedad(31), 'VENCIDA_31_60');
  assert.equal(antiguedad.tramoDeAntiguedad(60), 'VENCIDA_31_60');
  assert.equal(antiguedad.tramoDeAntiguedad(61), 'VENCIDA_61_90');
  assert.equal(antiguedad.tramoDeAntiguedad(90), 'VENCIDA_61_90');
  assert.equal(antiguedad.tramoDeAntiguedad(91), 'VENCIDA_MAS_90');
});

test('los cobros se restan del saldo y una factura pagada no aparece como vencida', () => {
  const facturas = [factura({ comprobante: 'F001-00000001', total: 100 }), factura({ fila: 3, comprobante: 'F001-00000002', total: 200 })];
  const cobros = [{ fila: 2, comprobante: 'F001-00000001', fecha: dia(15), monto: 100 }, { fila: 3, comprobante: 'F001-00000002', fecha: dia(15), monto: 50 }];
  const resultado = analizar(facturas, cobros);
  const vencidas = resultado.hallazgos.filter((h) => h.tipo.startsWith('VENCIDA'));
  assert.deepEqual(vencidas.map((h) => [h.comprobante, h.monto]), [['F001-00000002', 150]]);
  assert.equal(resultado.resumen.carteraVencida, 150);
  assert.equal(resultado.resumen.cobrado, 150);
});

test('un sobrepago y un pago sin factura se informan sin romper los saldos', () => {
  const facturas = [factura({ total: 100 })];
  const cobros = [{ fila: 2, comprobante: 'F001-00000001', fecha: dia(15), monto: 130 }, { fila: 3, comprobante: 'F001-00000777', fecha: dia(15), monto: 40 }];
  const resultado = analizar(facturas, cobros);
  assert.deepEqual(contarPorTipo(resultado.hallazgos), { SOBREPAGO: 1, PAGO_SIN_FACTURA: 1 });
  assert.equal(resultado.resumen.carteraVencida, 0);
  assert.equal(resultado.hallazgos.find((h) => h.tipo === 'SOBREPAGO').monto, 30);
});

test('un comprobante cargado dos veces se cuenta una sola vez en la cartera', () => {
  const facturas = [factura({ total: 500 }), factura({ fila: 3, total: 500 })];
  const resultado = analizar(facturas);
  const dup = resultado.hallazgos.filter((h) => h.tipo === 'COMPROBANTE_DUPLICADO');
  assert.equal(dup.length, 1);
  assert.equal(dup[0].fila, 3);
  assert.equal(resultado.resumen.carteraVencida, 500);
  assert.equal(resultado.resumen.totalFacturado, 500);
});

test('sin vencimiento se asume el plazo por defecto y se avisa', () => {
  const resultado = analizar([factura({ vencimiento: null, emision: dia(1, 9) })], null, { diasDeCreditoPorDefecto: 30 });
  assert.equal(contarPorTipo(resultado.hallazgos).SIN_VENCIMIENTO, 1);
  assert.equal(resultado.hallazgos.find((h) => h.tipo.startsWith('VENCIDA')).dias, antiguedad.diasVencidos(dia(31, 9), CORTE));
});

test('un RUC inválido se marca una vez por cliente, no por factura', () => {
  const facturas = [factura({ ruc: '20100000093' }), factura({ fila: 3, ruc: '20100000093', comprobante: 'F001-00000002' })];
  assert.equal(contarPorTipo(analizar(facturas).hallazgos).RUC_INVALIDO, 1);
});

test('un cliente que concentra más del 40 % de la cartera vencida se señala', () => {
  const facturas = [
    factura({ ruc: '20100000009', cliente: 'Grande', total: 900 }),
    factura({ fila: 3, ruc: '20100000017', cliente: 'Chico', comprobante: 'F001-00000002', total: 100 }),
  ];
  const [conc] = analizar(facturas).hallazgos.filter((h) => h.tipo === 'CLIENTE_CONCENTRADO');
  assert.equal(conc.cliente, 'Grande');
  assert.match(conc.detalle, /90 %/);
});

test('la antigüedad por cliente trae los cuatro tramos y el total, y la prioridad ordena por monto por días', () => {
  const facturas = [
    factura({ ruc: '20100000009', cliente: 'A', total: 100, vencimiento: dia(20) }), // 10 días → 1 000
    factura({ fila: 3, ruc: '20100000017', cliente: 'B', comprobante: 'F001-00000002', total: 50, vencimiento: dia(1, 8) }), // 90 días → 4 500
  ];
  const resultado = analizar(facturas);
  const a = resultado.porCliente.find((c) => c.cliente === 'A');
  assert.deepEqual([a.alDia, a.tramo0a30, a.tramo31a60, a.tramo61a90, a.tramoMas90, a.vencido], [0, 100, 0, 0, 0, 100]);
  assert.deepEqual(resultado.prioridad.map((p) => p.cliente), ['B', 'A']);
  assert.equal(resultado.prioridad[0].diasMaximo, 90);
});

test('el recordatorio por cliente lista comprobantes, saldo y días, sin teléfonos', () => {
  const facturas = [factura({ total: 100, vencimiento: dia(20) }), factura({ fila: 3, comprobante: 'F001-00000002', total: 250, vencimiento: dia(1, 8) })];
  const resultado = analizar(facturas);
  const texto = antiguedad.textoDeRecordatorio(resultado.porCliente[0], { empresa: 'Distribuidora X' });
  assert.match(texto, /Distribuidora X/);
  assert.match(texto, /F001-00000001/);
  assert.match(texto, /F001-00000002/);
  // Intl separa "S/" de la cifra con un espacio duro (U+00A0); \s lo cubre.
  assert.match(texto, /S\/\s350\.00/);
  assert.match(texto, /S\/\s250\.00/);
  assert.match(texto, /90 días/);
  assert.doesNotMatch(texto, /wa\.me|https?:/);
});

test('la fecha de corte excluye facturas emitidas después y cobros posteriores', () => {
  const facturas = [
    factura({ fila: 2, comprobante: 'F001-00000001', emision: dia(1, 8), vencimiento: dia(1, 9), total: 100 }),
    factura({ fila: 3, comprobante: 'F001-00000002', emision: dia(5, 11), vencimiento: dia(5, 11), total: 999 }), // diciembre, después del corte
  ];
  const cobros = [
    { fila: 2, comprobante: 'F001-00000001', fecha: dia(10, 11), monto: 100 }, // cobro de diciembre: no cuenta al 30/11
    { fila: 3, comprobante: 'F001-00000001', fecha: null, monto: 20 }, // sin fecha: se aplica
  ];
  const resultado = analizar(facturas, cobros);
  assert.equal(resultado.resumen.facturas, 1);
  assert.equal(resultado.resumen.totalFacturado, 100);
  assert.equal(resultado.resumen.carteraVencida, 80);
  assert.equal(resultado.resumen.facturasPosteriores, 1);
  assert.equal(resultado.resumen.cobrosPosteriores, 1);
});

test('dos filas con el mismo comprobante pero datos distintos no se descartan: se marcan como conflicto', () => {
  const facturas = [factura({ total: 500 }), factura({ fila: 3, total: 700, cliente: 'Otro' })];
  const resultado = analizar(facturas);
  assert.deepEqual(contarPorTipo(resultado.hallazgos), { COMPROBANTE_CONFLICTO: 1, VENCIDA_0_30: 2 });
  assert.equal(resultado.resumen.totalFacturado, 1200);
});

test('la prioridad suma saldo por días de cada factura, no el máximo de días por el total', () => {
  const facturas = [
    factura({ ruc: '20100000009', cliente: 'Grande reciente', total: 100000, vencimiento: dia(25) }), // 5 días
    factura({ fila: 3, ruc: '20100000009', cliente: 'Grande reciente', comprobante: 'F001-00000002', total: 10, vencimiento: dia(1, 4) }), // ~200 días
    factura({ fila: 4, ruc: '20100000017', cliente: 'Vieja', comprobante: 'F001-00000003', total: 20000, vencimiento: dia(1, 6) }), // ~150 días
  ];
  const { prioridad } = analizar(facturas);
  assert.equal(prioridad[0].cliente, 'Vieja');
});

test('un total negativo (nota de crédito) se neta contra el mismo cliente y se avisa', () => {
  const facturas = [factura({ total: 300, vencimiento: dia(20) }), factura({ fila: 3, comprobante: 'NC01-00000001', total: -100, vencimiento: dia(20) })];
  const resultado = analizar(facturas);
  assert.equal(contarPorTipo(resultado.hallazgos).NOTA_DE_CREDITO, 1);
  assert.equal(resultado.porCliente[0].vencido, 200);
  assert.equal(resultado.resumen.carteraVencida, 200);
});

test('un solo cliente con deuda no dispara concentración', () => {
  const { hallazgos } = analizar([factura({ total: 500 })]);
  assert.equal(contarPorTipo(hallazgos).CLIENTE_CONCENTRADO, undefined);
});

test('hallazgosACsv escribe una fila por hallazgo y protege fórmulas', () => {
  const csv = antiguedad.hallazgosACsv([
    { tipo: 'VENCIDA_0_30', severidad: 'baja', cliente: '=A1', ruc: '1', comprobante: 'F001-1', dias: 3, monto: 10, detalle: 'x;y', fila: 2 },
  ]);
  const lineas = csv.trim().split('\r\n');
  assert.equal(lineas[0], 'sep=;');
  assert.equal(lineas.length, 3);
  assert.match(lineas[2], /'=A1/);
  assert.match(lineas[2], /"x;y"/);
});
