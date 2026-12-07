'use strict';
/*
 * Genera los datos de ejemplo (ficticios) de octubre de 2026 con anomalías sembradas a propósito.
 * Uso: npm run ejemplo
 * Las empresas, RUC, guías y facturas son inventados; ningún dato corresponde a una empresa real.
 */
const fs = require('node:fs');
const path = require('node:path');

const TARIFARIO = Object.freeze([
  ['LIMA', 'AREQUIPA', 'TRAILER', 'VIAJE', 4200],
  ['LIMA', 'AREQUIPA', 'CAMION 10TN', 'VIAJE', 2600],
  ['LIMA', 'TRUJILLO', 'TRAILER', 'VIAJE', 2900],
  ['LIMA', 'TRUJILLO', 'CAMION 10TN', 'VIAJE', 1800],
  ['LIMA', 'HUANCAYO', 'CAMION 10TN', 'VIAJE', 1500],
  ['LIMA', 'ICA', 'CAMION 5TN', 'VIAJE', 650],
  ['LIMA', 'PIURA', 'TRAILER', 'TONELADA', 185],
  ['LIMA', 'CHICLAYO', 'TRAILER', 'TONELADA', 150],
  ['CALLAO', 'LIMA', 'CAMION 5TN', 'VIAJE', 320],
  ['LIMA', 'CUSCO', 'TRAILER', 'TONELADA', 260],
].map(([origen, destino, tipo_unidad, modalidad, tarifa]) => Object.freeze({ origen, destino, tipo_unidad, modalidad, tarifa })));

const TRANSPORTISTAS = Object.freeze([
  { ruc: '20999000011', nombre: 'Transportes Qhapaq Ñan S.A.C. (ficticio)', serie: 'F001' },
  { ruc: '20999000022', nombre: 'Logística Río Chillón E.I.R.L. (ficticio)', serie: 'F002' },
  { ruc: '20999000033', nombre: 'Cargas del Sur Andino S.R.L. (ficticio)', serie: 'F003' },
  { ruc: '20999000044', nombre: 'Fletes Costa Verde S.A.C. (ficticio)', serie: 'F004' },
]);

// Así escriben los transportistas en sus facturas: con tildes, minúsculas y espacios.
const ESCRITURA = Object.freeze({
  LIMA: 'Lima', AREQUIPA: 'Arequipa', TRUJILLO: 'Trujillo', HUANCAYO: 'Huancayo', ICA: 'Ica',
  PIURA: 'Piura', CHICLAYO: 'Chiclayo', CALLAO: 'Callao', CUSCO: 'Cusco',
  TRAILER: 'Tráiler', 'CAMION 10TN': 'Camión 10TN', 'CAMION 5TN': 'Camión 5TN',
});

const LINEAS_BASE = 60;
const TASA_IGV = 0.18;
const TASA_DETRACCION = 0.04;
const MINIMO_DETRACCION = 400;

/** Índices de línea (base 0) alterados a propósito y lo que el auditor debe encontrar. */
const SIEMBRA = Object.freeze({
  sobrecobro: { 3: 120, 11: 80, 24: 250, 35: 60, 47: 175 },
  pesoDeMas: { 6: 2.5, 26: 2.5 },
  guiaDuplicada: [14, 40],
  sinTarifa: [19],
  guiaSinDespacho: [22, 51],
  igvDeMas: { 30: 15 },
  detraccionFaltante: [9],
  detraccionALaMitad: [33, 45],
  cobroMenor: { 55: 100 },
});

const ANOMALIAS_SEMBRADAS = Object.freeze({
  porTipo: Object.freeze({
    SOBRECOBRO: 7, // 5 directos + 2 por peso facturado de más en rutas por tonelada
    PESO_DIFERENTE: 2,
    GUIA_DUPLICADA: 2,
    SIN_TARIFA: 1,
    GUIA_NO_ENCONTRADA: 2,
    IGV_INCORRECTO: 1,
    DETRACCION_FALTANTE: 1,
    DETRACCION_INSUFICIENTE: 2,
    COBRO_MENOR: 1,
  }),
  // 685 (sobrecobros) + 925 (peso: 2 × 2.5 t × 185) + 5,700 (duplicadas: 1,500 + 4,200). Sin IGV.
  totalReclamable: 7310,
  lineasDeFactura: LINEAS_BASE + 2,
});

function redondear2(numero) {
  return Math.round((numero + Number.EPSILON) * 100) / 100;
}

function conImpuestos(linea, importe) {
  const igv = redondear2(importe * TASA_IGV);
  const total = redondear2(importe + igv);
  const detraccion = total > MINIMO_DETRACCION ? Math.round(total * TASA_DETRACCION) : 0;
  return { ...linea, importe: redondear2(importe), igv, total, detraccion };
}

function lineaBase(i) {
  const tarifa = TARIFARIO[i % TARIFARIO.length];
  const transportista = TRANSPORTISTAS[i % TRANSPORTISTAS.length];
  const peso = tarifa.modalidad === 'TONELADA' ? 18 + (i % 7) : 3 + (i % 5);
  const linea = {
    n_factura: `${transportista.serie}-${2000 + i}`,
    fecha: `2026-10-${String(1 + (i % 28)).padStart(2, '0')}`,
    ruc: transportista.ruc,
    transportista: transportista.nombre,
    n_guia: `EG01-${10000 + i}`,
    origen: i % 9 === 2 ? `  ${ESCRITURA[tarifa.origen].toLowerCase()} ` : ESCRITURA[tarifa.origen],
    destino: ESCRITURA[tarifa.destino],
    tipo_unidad: ESCRITURA[tarifa.tipo_unidad],
    peso_tn: peso,
  };
  const importe = tarifa.modalidad === 'TONELADA' ? tarifa.tarifa * peso : tarifa.tarifa;
  return { tarifa, factura: conImpuestos(linea, importe) };
}

function alterarFactura(i, base) {
  const { tarifa, factura } = base;
  if (i in SIEMBRA.sobrecobro) return conImpuestos(factura, factura.importe + SIEMBRA.sobrecobro[i]);
  if (i in SIEMBRA.cobroMenor) return conImpuestos(factura, factura.importe - SIEMBRA.cobroMenor[i]);
  if (i in SIEMBRA.pesoDeMas) {
    const peso = factura.peso_tn + SIEMBRA.pesoDeMas[i];
    return conImpuestos({ ...factura, peso_tn: peso }, tarifa.tarifa * peso);
  }
  if (SIEMBRA.sinTarifa.includes(i)) return { ...factura, destino: 'Tarapoto' };
  if (i in SIEMBRA.igvDeMas) {
    const igv = redondear2(factura.igv + SIEMBRA.igvDeMas[i]);
    const total = redondear2(factura.importe + igv);
    return { ...factura, igv, total, detraccion: Math.round(total * TASA_DETRACCION) };
  }
  if (SIEMBRA.detraccionFaltante.includes(i)) return { ...factura, detraccion: 0 };
  if (SIEMBRA.detraccionALaMitad.includes(i)) return { ...factura, detraccion: Math.floor(factura.detraccion / 2) };
  return factura;
}

function generar() {
  const bases = Array.from({ length: LINEAS_BASE }, (_, i) => lineaBase(i));
  const facturasBase = bases.map((base, i) => alterarFactura(i, base));
  const duplicadas = SIEMBRA.guiaDuplicada.map((i, orden) => ({
    ...facturasBase[i],
    n_factura: `${facturasBase[i].n_factura.slice(0, 4)}-${2900 + orden}`,
    fecha: '2026-10-30',
  }));
  const despachos = bases
    .map((base, i) => ({
      n_guia: base.factura.n_guia,
      fecha: base.factura.fecha,
      origen: base.tarifa.origen,
      destino: SIEMBRA.sinTarifa.includes(i) ? 'TARAPOTO' : base.tarifa.destino,
      peso_tn: base.factura.peso_tn,
    }))
    .filter((_, i) => !SIEMBRA.guiaSinDespacho.includes(i));
  return { tarifario: TARIFARIO.map((t) => ({ ...t })), facturas: [...facturasBase, ...duplicadas], despachos };
}

function aCsv(registros) {
  const columnas = Object.keys(registros[0]);
  const celda = (valor) => {
    const texto = String(valor);
    return /[",\r\n]/.test(texto) || texto !== texto.trim() ? `"${texto.replace(/"/g, '""')}"` : texto;
  };
  return [columnas.join(','), ...registros.map((r) => columnas.map((c) => celda(r[c])).join(','))].join('\r\n') + '\r\n';
}

function escribirArchivos() {
  const raizDelProyecto = path.join(__dirname, '..');
  const carpeta = path.join(raizDelProyecto, 'datos-ejemplo');
  fs.mkdirSync(carpeta, { recursive: true });
  const datos = generar();
  const csv = { tarifario: aCsv(datos.tarifario), facturas: aCsv(datos.facturas), despachos: aCsv(datos.despachos) };
  Object.entries(csv).forEach(([nombre, contenido]) => {
    fs.writeFileSync(path.join(carpeta, `${nombre}.csv`), `﻿${contenido}`, 'utf8');
  });

  const modulo =
    '/* Generado por scripts/generar-ejemplo.js. Datos ficticios. No editar a mano. */\n' +
    '(function (raiz) {\n  raiz.AuditorFletes = raiz.AuditorFletes || {};\n' +
    `  raiz.AuditorFletes.ejemplo = Object.freeze(${JSON.stringify(csv, null, 2)});\n` +
    "})(typeof self !== 'undefined' ? self : this);\n";
  fs.writeFileSync(path.join(raizDelProyecto, 'js', 'datos-ejemplo.js'), modulo, 'utf8');

  const rutaXlsx = path.join(raizDelProyecto, 'vendor', 'xlsx.full.min.js');
  const archivos = ['tarifario.csv', 'facturas.csv', 'despachos.csv', 'js/datos-ejemplo.js'];
  if (fs.existsSync(rutaXlsx)) {
    const XLSX = require(rutaXlsx);
    Object.entries(datos).forEach(([nombre, registros]) => {
      const libro = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(libro, XLSX.utils.json_to_sheet(registros), nombre);
      fs.writeFileSync(path.join(carpeta, `${nombre}.xlsx`), XLSX.write(libro, { type: 'buffer', bookType: 'xlsx' }));
      archivos.push(`${nombre}.xlsx`);
    });
  }
  process.stdout.write(`Datos de ejemplo generados: ${archivos.join(', ')}\n`);
}

if (require.main === module) escribirArchivos();

module.exports = { generar, aCsv, ANOMALIAS_SEMBRADAS };
