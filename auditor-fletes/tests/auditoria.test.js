'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { auditar, hallazgosACsv, TIPOS } = require('../js/auditoria.js');

const TARIFARIO = [
  { origen: 'LIMA', destino: 'ICA', tipo_unidad: 'CAMION 5TN', modalidad: 'VIAJE', tarifa: 650 },
  { origen: 'LIMA', destino: 'PIURA', tipo_unidad: 'TRAILER', modalidad: 'TONELADA', tarifa: 185 },
  { origen: 'CALLAO', destino: 'LIMA', tipo_unidad: 'CAMION 5TN', modalidad: 'VIAJE', tarifa: 320 },
];

function factura(cambios) {
  const base = {
    fila: 2,
    n_factura: 'F001-1',
    fecha: '2026-10-01',
    ruc: '20999000011',
    transportista: 'Fletes X',
    n_guia: 'GR-1',
    origen: 'Lima',
    destino: 'Ica',
    tipo_unidad: 'Camión 5TN',
    peso_tn: 4,
    importe: 650,
    igv: 117,
    total: 767,
    detraccion: 31,
  };
  return { ...base, ...cambios };
}

function tipos(resultado) {
  return resultado.hallazgos.map((h) => h.tipo);
}

test('una factura correcta no genera hallazgos', () => {
  const resultado = auditar({ tarifario: TARIFARIO, facturas: [factura()], despachos: [] });
  assert.deepEqual(resultado.hallazgos, []);
  assert.equal(resultado.resumen.totalFacturado, 650);
  assert.equal(resultado.resumen.totalReclamable, 0);
  assert.equal(resultado.resumen.lineas, 1);
});

test('detecta sobrecobro contra la tarifa por viaje aunque la ruta venga con tildes y minúsculas', () => {
  const resultado = auditar({
    tarifario: TARIFARIO,
    facturas: [factura({ origen: ' lima', destino: 'Íca', importe: 770, igv: 138.6, total: 908.6, detraccion: 36 })],
    despachos: [],
  });
  assert.deepEqual(tipos(resultado), [TIPOS.SOBRECOBRO]);
  assert.equal(resultado.hallazgos[0].esperado, 650);
  assert.equal(resultado.hallazgos[0].diferencia, 120);
  assert.equal(resultado.resumen.totalReclamable, 120);
});

test('no marca sobrecobro cuando la diferencia está dentro de la tolerancia', () => {
  const resultado = auditar({
    tarifario: TARIFARIO,
    facturas: [factura({ importe: 650.9, igv: 117.16, total: 768.06 })],
    despachos: [],
  });
  assert.deepEqual(tipos(resultado), []);
});

test('marca cobro menor como informativo, sin monto reclamable', () => {
  const resultado = auditar({
    tarifario: TARIFARIO,
    facturas: [factura({ importe: 550, igv: 99, total: 649, detraccion: 26 })],
    despachos: [],
  });
  assert.deepEqual(tipos(resultado), [TIPOS.COBRO_MENOR]);
  assert.equal(resultado.hallazgos[0].diferencia, 0);
});

test('marca ruta sin tarifa pactada', () => {
  const resultado = auditar({
    tarifario: TARIFARIO,
    facturas: [factura({ destino: 'Tarapoto' })],
    despachos: [],
  });
  assert.deepEqual(tipos(resultado), [TIPOS.SIN_TARIFA]);
});

test('en tarifa por tonelada usa el peso despachado y reporta el peso facturado de más', () => {
  const resultado = auditar({
    tarifario: TARIFARIO,
    facturas: [
      factura({ destino: 'Piura', tipo_unidad: 'Trailer', peso_tn: 22.5, importe: 4162.5, igv: 749.25, total: 4911.75, detraccion: 196 }),
    ],
    despachos: [{ n_guia: 'GR-1', fecha: '2026-10-01', origen: 'Lima', destino: 'Piura', peso_tn: 20 }],
  });
  assert.deepEqual(tipos(resultado).sort(), [TIPOS.PESO_DIFERENTE, TIPOS.SOBRECOBRO].sort());
  const sobrecobro = resultado.hallazgos.find((h) => h.tipo === TIPOS.SOBRECOBRO);
  assert.equal(sobrecobro.esperado, 3700);
  assert.equal(sobrecobro.diferencia, 462.5);
  assert.equal(resultado.resumen.totalReclamable, 462.5);
});

test('la segunda factura de una misma guía se reclama completa y no se duplica como sobrecobro', () => {
  const resultado = auditar({
    tarifario: TARIFARIO,
    facturas: [factura(), factura({ fila: 3, n_factura: 'F001-2', n_guia: ' gr-1 ', importe: 700, igv: 126, total: 826, detraccion: 33 })],
    despachos: [],
  });
  assert.deepEqual(tipos(resultado), [TIPOS.GUIA_DUPLICADA]);
  assert.equal(resultado.hallazgos[0].n_factura, 'F001-2');
  assert.equal(resultado.hallazgos[0].diferencia, 700);
});

test('marca la guía que no figura en los despachos solo si se cargaron despachos', () => {
  const sinDespachos = auditar({ tarifario: TARIFARIO, facturas: [factura()], despachos: [] });
  assert.deepEqual(tipos(sinDespachos), []);
  const conDespachos = auditar({
    tarifario: TARIFARIO,
    facturas: [factura()],
    despachos: [{ n_guia: 'GR-99', fecha: '2026-10-01', origen: 'Lima', destino: 'Ica', peso_tn: 4 }],
  });
  assert.deepEqual(tipos(conDespachos), [TIPOS.GUIA_NO_ENCONTRADA]);
});

test('detecta IGV distinto al 18% y total que no cuadra', () => {
  const igvMalo = auditar({
    tarifario: TARIFARIO,
    facturas: [factura({ igv: 132, total: 782 })],
    despachos: [],
  });
  assert.deepEqual(tipos(igvMalo), [TIPOS.IGV_INCORRECTO]);
  assert.equal(igvMalo.hallazgos[0].diferencia, 0);

  const totalMalo = auditar({
    tarifario: TARIFARIO,
    facturas: [factura({ total: 800, detraccion: 32 })],
    despachos: [],
  });
  assert.deepEqual(tipos(totalMalo), [TIPOS.TOTAL_INCORRECTO]);
});

test('detracción: faltante, insuficiente y correcta', () => {
  const faltante = auditar({ tarifario: TARIFARIO, facturas: [factura({ detraccion: 0 })], despachos: [] });
  assert.deepEqual(tipos(faltante), [TIPOS.DETRACCION_FALTANTE]);
  assert.equal(faltante.hallazgos[0].esperado, 31);
  assert.equal(faltante.hallazgos[0].diferencia, 0);

  const insuficiente = auditar({ tarifario: TARIFARIO, facturas: [factura({ detraccion: 15 })], despachos: [] });
  assert.deepEqual(tipos(insuficiente), [TIPOS.DETRACCION_INSUFICIENTE]);

  const correcta = auditar({ tarifario: TARIFARIO, facturas: [factura({ detraccion: 31 })], despachos: [] });
  assert.deepEqual(tipos(correcta), []);
});

test('detracción: un total de exactamente S/ 400 no está sujeto; S/ 400.01 sí', () => {
  const enElLimite = auditar({
    tarifario: [{ origen: 'A', destino: 'B', tipo_unidad: 'X', modalidad: 'VIAJE', tarifa: 338.98 }],
    facturas: [factura({ origen: 'A', destino: 'B', tipo_unidad: 'X', importe: 338.98, igv: 61.02, total: 400, detraccion: 0 })],
    despachos: [],
  });
  assert.deepEqual(tipos(enElLimite), []);

  const sobreElLimite = auditar({
    tarifario: [{ origen: 'A', destino: 'B', tipo_unidad: 'X', modalidad: 'VIAJE', tarifa: 338.99 }],
    facturas: [factura({ origen: 'A', destino: 'B', tipo_unidad: 'X', importe: 338.99, igv: 61.02, total: 400.01, detraccion: 0 })],
    despachos: [],
  });
  assert.deepEqual(tipos(sobreElLimite), [TIPOS.DETRACCION_FALTANTE]);
});

test('no revisa la detracción cuando el archivo no trae esa columna', () => {
  const resultado = auditar({ tarifario: TARIFARIO, facturas: [factura({ detraccion: null })], despachos: [] });
  assert.deepEqual(tipos(resultado), []);
  assert.equal(resultado.resumen.detraccionRevisada, false);
});

test('resume por transportista ordenando por monto reclamable', () => {
  const resultado = auditar({
    tarifario: TARIFARIO,
    facturas: [
      factura(),
      factura({ fila: 3, n_factura: 'F002-1', n_guia: 'GR-2', ruc: '20999000022', transportista: 'Cargas Y', importe: 800, igv: 144, total: 944, detraccion: 38 }),
    ],
    despachos: [],
  });
  assert.equal(resultado.porTransportista.length, 2);
  assert.equal(resultado.porTransportista[0].transportista, 'Cargas Y');
  assert.equal(resultado.porTransportista[0].reclamable, 150);
  assert.equal(resultado.porTransportista[1].hallazgos, 0);
  assert.deepEqual(resultado.resumen.porTipo, { [TIPOS.SOBRECOBRO]: 1 });
});

test('auditar no modifica los datos de entrada', () => {
  const facturas = [Object.freeze(factura({ importe: 770, igv: 138.6, total: 908.6 }))];
  const tarifario = Object.freeze(TARIFARIO.map((t) => Object.freeze({ ...t })));
  assert.doesNotThrow(() => auditar({ tarifario, facturas: Object.freeze(facturas), despachos: Object.freeze([]) }));
});

test('auditar exige tarifario y facturas', () => {
  assert.throws(() => auditar({ tarifario: [], facturas: [factura()], despachos: [] }), /tarifario/i);
  assert.throws(() => auditar({ tarifario: TARIFARIO, facturas: [], despachos: [] }), /facturas/i);
});

test('hallazgosACsv escapa comillas y neutraliza fórmulas', () => {
  const csv = hallazgosACsv([
    {
      tipo: TIPOS.SOBRECOBRO, n_factura: 'F001-1', fecha: '2026-10-01', ruc: '20999000011',
      transportista: '=CMD("x")', n_guia: 'GR-1', ruta: 'LIMA - ICA', detalle: 'Cobró "de más"; revisar',
      esperado: 650, facturado: 770, diferencia: 120,
    },
  ]);
  const lineas = csv.trim().split('\r\n');
  assert.equal(lineas.length, 2);
  assert.match(lineas[0], /^tipo;/);
  assert.ok(lineas[1].includes('"\'=CMD(""x"")"'));
  assert.ok(lineas[1].includes('"Cobró ""de más""; revisar"'));
  assert.ok(lineas[1].endsWith('650.00;770.00;120.00'));
});

// --- Casos añadidos tras la revisión de código ---

test('la misma guía cobrada por otro transportista se marca para revisar, sin monto reclamable', () => {
  const resultado = auditar({
    tarifario: TARIFARIO,
    facturas: [factura(), factura({ fila: 3, n_factura: 'F009-1', ruc: '20999000099', transportista: 'Otro' })],
    despachos: [],
  });
  assert.deepEqual(tipos(resultado), [TIPOS.GUIA_DUPLICADA]);
  assert.equal(resultado.hallazgos[0].diferencia, 0);
  assert.match(resultado.hallazgos[0].detalle, /otro transportista/i);
  assert.equal(resultado.resumen.totalReclamable, 0);
});

test('la guía coincide aunque se escriba con espacios distintos', () => {
  const resultado = auditar({
    tarifario: TARIFARIO,
    facturas: [factura({ n_guia: 'EG01 - 123' })],
    despachos: [{ n_guia: 'eg01-123', fecha: '2026-10-01', origen: 'Lima', destino: 'Ica', peso_tn: 4 }],
  });
  assert.deepEqual(tipos(resultado), []);
});

test('una guía repetida en despachos usa la primera fila y genera un aviso', () => {
  const resultado = auditar({
    tarifario: TARIFARIO,
    facturas: [factura({ destino: 'Piura', tipo_unidad: 'Trailer', peso_tn: 20, importe: 3700, igv: 666, total: 4366, detraccion: 175 })],
    despachos: [
      { n_guia: 'GR-1', fecha: '2026-10-01', origen: 'Lima', destino: 'Piura', peso_tn: 20 },
      { n_guia: 'GR-1', fecha: '2026-10-02', origen: 'Lima', destino: 'Piura', peso_tn: 10 },
    ],
  });
  assert.deepEqual(tipos(resultado), []);
  assert.equal(resultado.avisos.length, 1);
  assert.match(resultado.avisos[0], /GR-1/);
});

test('el IGV de más es informativo: el monto reclamable se expresa sin IGV', () => {
  const resultado = auditar({ tarifario: TARIFARIO, facturas: [factura({ igv: 132, total: 782 })], despachos: [] });
  assert.equal(resultado.hallazgos[0].diferencia, 0);
  assert.equal(resultado.hallazgos[0].esperado, 117);
  assert.equal(resultado.resumen.totalReclamable, 0);
});

test('el CSV indica la unidad: toneladas en diferencias de peso y soles en el resto', () => {
  const resultado = auditar({
    tarifario: TARIFARIO,
    facturas: [factura({ peso_tn: 6 })],
    despachos: [{ n_guia: 'GR-1', fecha: '2026-10-01', origen: 'Lima', destino: 'Ica', peso_tn: 4 }],
  });
  assert.deepEqual(tipos(resultado), [TIPOS.PESO_DIFERENTE]);
  const [encabezado, linea] = hallazgosACsv(resultado.hallazgos).trim().split('\r\n');
  assert.match(encabezado, /;unidad;esperado;facturado;diferencia$/);
  assert.match(linea, /;t;4\.00;6\.00;0\.00$/);
});
