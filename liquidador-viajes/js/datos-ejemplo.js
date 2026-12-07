/*
 * Libro de ejemplo ficticio con problemas sembrados a propósito.
 * La empresa, las placas, los conductores, los clientes y las guías son inventados; ningún dato corresponde a una empresa real.
 * Lo usan la demo (?demo=1), los tests y scripts/generar-ejemplo.js.
 */
(function (raiz, fabrica) {
  'use strict';
  if (typeof module === 'object' && module.exports) {
    module.exports = fabrica();
  } else {
    raiz.LiquidadorViajes = raiz.LiquidadorViajes || {};
    raiz.LiquidadorViajes.ejemplo = fabrica();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  /** Fecha de corte fija para que la demo dé siempre el mismo resultado (fin del periodo liquidado). */
  const FECHA_DE_CORTE = new Date(2026, 10, 30); // 30 de noviembre de 2026

  const ENCABEZADO = ['FECHA', 'PLACA', 'CONDUCTOR', 'ORIGEN', 'DESTINO', 'CLIENTE', 'GUIA', 'FLETE', 'PEAJES', 'COMBUSTIBLE', 'VIATICOS', 'OTROS', 'COBRADO', 'DETRACCION DEPOSITADA'];

  const UNIDADES = Object.freeze([
    { placa: 'W1A-101', conductor: 'J. Quispe (ficticio)' },
    { placa: 'W1A-202', conductor: 'R. Huamán (ficticio)' },
    { placa: 'W1A-303', conductor: 'M. Ccente (ficticio)' },
  ]);
  const CLIENTES = Object.freeze(['Distribuidora Mantaro (ficticio)', 'Agroindustrias Valle (ficticio)', 'Ferretería Sicaya (ficticio)']);

  /**
   * Viaje tipo Huancayo–Lima con flete 1 800, peajes 160, combustible 620, viáticos 150. Margen ≈ 48 %.
   * `dia` del mes de noviembre; `cobrado` y `detraccion` se omiten cuando no aplican.
   * Flete sin IGV; el IGV (18 %) se calcula encima. Detracción 4 % sobre flete + IGV cuando supera S/ 400.
   */
  function viaje(n, dia, unidad, extra = {}) {
    const base = {
      dia, unidad,
      origen: 'HUANCAYO', destino: 'LIMA', cliente: CLIENTES[n % 3],
      guia: `T001-${String(n).padStart(6, '0')}`,
      flete: 1800, peajes: 160, combustible: 620, viaticos: 150, otros: 0,
      cobrado: null, detraccion: null,
    };
    return { ...base, ...extra };
  }

  // Un flete de 1 800 + IGV 324 = 2 124; detracción 4 % = 84.96 → se deposita redondeado a 85.
  const DETRACCION_OK = 85;

  const VIAJES = Object.freeze([
    viaje(1, 2, 0, { cobrado: 2124, detraccion: DETRACCION_OK }),
    viaje(2, 3, 1, { cobrado: 2124, detraccion: DETRACCION_OK }),
    viaje(3, 4, 2, { cobrado: 2124, detraccion: DETRACCION_OK }),
    viaje(4, 5, 0, { cobrado: 2124, detraccion: DETRACCION_OK }),
    viaje(5, 6, 1, { cobrado: 2124, detraccion: DETRACCION_OK }),
    // 6: combustible atípico (más de 1,5 veces la mediana de la ruta)
    viaje(6, 7, 2, { combustible: 1150, cobrado: 2124, detraccion: DETRACCION_OK }),
    // 7: viático atípico
    viaje(7, 9, 0, { viaticos: 480, cobrado: 2124, detraccion: DETRACCION_OK }),
    // 8: gastos superan el flete (viaje de retorno con flete chico y avería)
    viaje(8, 10, 1, { origen: 'LIMA', destino: 'HUANCAYO', flete: 600, otros: 900, cobrado: 708, detraccion: 28 }),
    // 9: margen bajo (flete recortado por el cliente)
    viaje(9, 11, 2, { flete: 1050, cobrado: 1239, detraccion: 50 }),
    // 10: detracción faltante (cobrado sin depósito)
    viaje(10, 12, 0, { cobrado: 2124, detraccion: 0 }),
    // 11: detracción insuficiente (depositaron la mitad)
    viaje(11, 13, 1, { cobrado: 2124, detraccion: 40 }),
    // 12: sin cobrar hace más de 30 días (viaje de octubre; también cuenta como fecha fuera del periodo)
    viaje(12, 14, 2, { mes: 9, cobrado: null }),
    // 13: viaje local bajo el umbral de detracción (flete 300 + IGV = 354 ≤ 400): no exige depósito
    viaje(13, 15, 0, { origen: 'HUANCAYO', destino: 'JAUJA', flete: 300, peajes: 0, combustible: 90, viaticos: 30, cobrado: 354, detraccion: 0 }),
    viaje(14, 16, 1, { cobrado: 2124, detraccion: DETRACCION_OK }),
    // 15: guía repetida (la misma guía que el viaje 14, otro día)
    viaje(15, 17, 2, { guia: 'T001-000014', cobrado: 2124, detraccion: DETRACCION_OK }),
    // 16: cobrado menos que flete + IGV (descuento no pactado)
    viaje(16, 18, 0, { cobrado: 1900, detraccion: DETRACCION_OK }),
    viaje(17, 19, 1, { cobrado: 2124, detraccion: DETRACCION_OK }),
    // 18: sin flete (celda vacía)
    viaje(18, 20, 2, { flete: null }),
    // 19: fecha fuera del periodo (octubre)
    viaje(19, 28, 0, { mes: 9, cobrado: 2124, detraccion: DETRACCION_OK }),
    viaje(20, 23, 1, { cobrado: 2124, detraccion: DETRACCION_OK }),
    viaje(21, 24, 2, { cobrado: 2124, detraccion: DETRACCION_OK }),
    // 22-24: recientes, aún sin cobrar y dentro del plazo (no es hallazgo)
    viaje(22, 26, 0),
    viaje(23, 27, 1),
    viaje(24, 28, 2),
  ]);

  const ANOMALIAS_SEMBRADAS = Object.freeze({
    porTipo: Object.freeze({
      SIN_FLETE: 1,
      GASTOS_SUPERAN_FLETE: 1,
      MARGEN_BAJO: 1,
      COMBUSTIBLE_ATIPICO: 1,
      VIATICO_ATIPICO: 1,
      GUIA_REPETIDA: 1,
      DETRACCION_FALTANTE: 1,
      DETRACCION_INSUFICIENTE: 1,
      COBRO_MENOR: 1,
      VIAJE_SIN_COBRAR: 1,
      FECHA_FUERA_DE_PERIODO: 1,
    }),
    viajes: 24,
    unidades: 3,
    // Flete total de los 23 viajes con flete: 20 × 1 800 + 600 + 1 050 + 300 = 37 950
    fleteTotal: 37950,
    // Gastos: 23 viajes con gastos. Base por viaje 930 (160+620+150); ajustes: +530 (comb.), +330 (viát.), +900 (otros), viaje 13: 120 en vez de 930 (−810); viaje 18 sin flete igual gasta 930.
    // 24 × 930 = 22 320; +530 +330 +900 −810 = 23 270
    gastosTotal: 23270,
    margenNeto: 14680, // 37 950 − 23 270
  });

  function fila(v) {
    const fecha = new Date(2026, v.mes === undefined ? 10 : v.mes, v.dia);
    const u = UNIDADES[v.unidad];
    return [
      fecha, u.placa, u.conductor, v.origen, v.destino, v.cliente, v.guia,
      v.flete === null ? '' : v.flete, v.peajes, v.combustible, v.viaticos, v.otros,
      v.cobrado === null ? '' : v.cobrado,
      v.detraccion === null ? '' : v.detraccion,
    ];
  }

  /**
   * Arma el libro de ejemplo (hoja VIAJES) y lo escribe como .xlsx en memoria.
   * @param {object} XLSX Biblioteca SheetJS.
   * @returns {{ nombre: string, contenido: Uint8Array }[]}
   */
  function crearArchivosDeEjemplo(XLSX) {
    const libro = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(libro, XLSX.utils.aoa_to_sheet([ENCABEZADO, ...VIAJES.map(fila)], { cellDates: true }), 'VIAJES');
    return [{
      nombre: 'Viajes Transportes Wanka nov 2026 (ficticio).xlsx',
      contenido: new Uint8Array(XLSX.write(libro, { type: 'array', bookType: 'xlsx', cellDates: true })),
    }];
  }

  return { ANOMALIAS_SEMBRADAS, FECHA_DE_CORTE, crearArchivosDeEjemplo };
});
