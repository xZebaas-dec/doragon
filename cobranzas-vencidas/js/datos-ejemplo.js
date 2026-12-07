/*
 * Libro de ejemplo ficticio con problemas sembrados a propósito.
 * La distribuidora, los clientes, los RUC y los comprobantes son inventados; ningún dato corresponde a una empresa real.
 * Lo usan la demo (?demo=1), los tests y scripts/generar-ejemplo.js.
 */
(function (raiz, fabrica) {
  'use strict';
  if (typeof module === 'object' && module.exports) {
    module.exports = fabrica();
  } else {
    raiz.CobranzasVencidas = raiz.CobranzasVencidas || {};
    raiz.CobranzasVencidas.ejemplo = fabrica();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  /** Fecha de corte fija para que la demo dé siempre el mismo resultado. */
  const FECHA_DE_CORTE = new Date(2026, 10, 30); // 30 de noviembre de 2026
  const DIAS_DE_CREDITO = 30;

  /**
   * RUC ficticios con dígito verificador válido (módulo 11), con prefijo 20 (persona jurídica).
   * El último (CLIENTE 10) tiene el dígito mal a propósito.
   */
  const CLIENTES = Object.freeze([
    { ruc: '20100000009', nombre: 'Bodega San Carlos (ficticio)', vendedor: 'ZONA NORTE' },
    { ruc: '20100000017', nombre: 'Minimarket El Tambo (ficticio)', vendedor: 'ZONA NORTE' },
    { ruc: '20100000025', nombre: 'Comercial Huaytapallana (ficticio)', vendedor: 'ZONA CENTRO' },
    { ruc: '20100000033', nombre: 'Abarrotes Chilca (ficticio)', vendedor: 'ZONA SUR' },
    { ruc: '20100000041', nombre: 'Distribuciones Pilcomayo (ficticio)', vendedor: 'ZONA SUR' },
    { ruc: '20100000050', nombre: 'Licorería Jauja (ficticio)', vendedor: 'ZONA NORTE' },
    { ruc: '20100000068', nombre: 'Panadería La Merced (ficticio)', vendedor: 'ZONA CENTRO' },
    { ruc: '20100000076', nombre: 'Restaurante Mantaro (ficticio)', vendedor: 'ZONA CENTRO' },
    { ruc: '20100000084', nombre: 'Ferretería Sicaya (ficticio)', vendedor: 'ZONA SUR' },
    { ruc: '20100000093', nombre: 'Bazar Concepción (ficticio)', vendedor: 'ZONA NORTE' }, // dígito verificador inválido
  ]);

  const ENCABEZADO_FACTURAS = ['RUC', 'CLIENTE', 'COMPROBANTE', 'EMISION', 'VENCIMIENTO', 'TOTAL', 'VENDEDOR'];
  const ENCABEZADO_COBROS = ['COMPROBANTE', 'FECHA PAGO', 'MONTO'];

  function fecha(dia, mes = 10) {
    return new Date(2026, mes, dia);
  }

  function diasDespues(base, dias) {
    const copia = new Date(base.getTime());
    copia.setDate(copia.getDate() + dias);
    return copia;
  }

  /**
   * Facturas: `vencida` es cuántos días lleva vencida al corte (negativo = aún no vence).
   * `pagada` indica si tiene un cobro completo; `parcial` un cobro por la mitad.
   */
  const FACTURAS = Object.freeze([
    // Cliente 0: dos facturas de 90+ días y una de 31-60 → el que concentra la cartera (> 40 %)
    { cliente: 0, numero: 101, total: 8500, vencida: 110 },
    { cliente: 0, numero: 102, total: 7200, vencida: 95 },
    { cliente: 0, numero: 103, total: 3100, vencida: 45 },
    // Cliente 1: al día y una de 0-30
    { cliente: 1, numero: 104, total: 1200, vencida: -10 },
    { cliente: 1, numero: 105, total: 900, vencida: 12 },
    // Cliente 2: una de 61-90 y una pagada
    { cliente: 2, numero: 106, total: 2400, vencida: 70 },
    { cliente: 2, numero: 107, total: 1800, vencida: 20, pagada: true },
    // Cliente 3: una de 31-60 con pago parcial
    { cliente: 3, numero: 108, total: 2000, vencida: 40, parcial: true },
    // Cliente 4: comprobante duplicado (la misma factura cargada dos veces)
    { cliente: 4, numero: 109, total: 1500, vencida: 5 },
    { cliente: 4, numero: 109, total: 1500, vencida: 5 },
    // Cliente 5: sin vencimiento en la hoja (se asume 30 días desde la emisión)
    { cliente: 5, numero: 110, total: 650, vencida: 8, sinVencimiento: true },
    // Cliente 6: sobrepago (cobro mayor que la factura)
    { cliente: 6, numero: 111, total: 1000, vencida: -3, sobrepago: true },
    // Cliente 7: al día
    { cliente: 7, numero: 112, total: 3300, vencida: -15 },
    // Cliente 8: al día y pagada
    { cliente: 8, numero: 113, total: 2100, vencida: -20 },
    { cliente: 8, numero: 114, total: 1700, vencida: 25, pagada: true },
    // Cliente 9: RUC inválido, factura de 0-30
    { cliente: 9, numero: 115, total: 480, vencida: 15 },
  ]);

  /** Un cobro que no corresponde a ninguna factura cargada. */
  const COBRO_HUERFANO = Object.freeze({ comprobante: 'F001-000999', fecha: fecha(20), monto: 350 });

  const ANOMALIAS_SEMBRADAS = Object.freeze({
    porTipo: Object.freeze({
      VENCIDA_MAS_90: 2,
      VENCIDA_61_90: 1,
      VENCIDA_31_60: 2,
      VENCIDA_0_30: 4, // 105, 109 (una sola vez: la copia es duplicado), 110 y 115
      COMPROBANTE_DUPLICADO: 1,
      RUC_INVALIDO: 1,
      SIN_VENCIMIENTO: 1,
      SOBREPAGO: 1,
      PAGO_SIN_FACTURA: 1,
      CLIENTE_CONCENTRADO: 1,
    }),
    // 8500 + 7200 + 3100 + 900 + 2400 + 1000 (saldo de 108) + 1500 + 650 + 480 = 25 730
    carteraVencida: 25730,
    // Todo lo facturado sin la copia duplicada: 8500+7200+3100+1200+900+2400+1800+2000+1500+650+1000+3300+2100+1700+480 = 37 830
    totalFacturado: 37830,
    clientes: 10,
    facturas: 15,
  });

  function filaFactura(f) {
    const cliente = CLIENTES[f.cliente];
    const vencimiento = diasDespues(FECHA_DE_CORTE, -f.vencida);
    const emision = diasDespues(vencimiento, -DIAS_DE_CREDITO);
    return [
      cliente.ruc,
      cliente.nombre,
      `F001-${String(f.numero).padStart(6, '0')}`,
      emision,
      f.sinVencimiento ? '' : vencimiento,
      f.total,
      cliente.vendedor,
    ];
  }

  function filasCobros() {
    const cobros = FACTURAS.flatMap((f) => {
      const comprobante = `F001-${String(f.numero).padStart(6, '0')}`;
      if (f.pagada) return [[comprobante, diasDespues(FECHA_DE_CORTE, -f.vencida + 3), f.total]];
      if (f.parcial) return [[comprobante, diasDespues(FECHA_DE_CORTE, -10), f.total / 2]];
      if (f.sobrepago) return [[comprobante, diasDespues(FECHA_DE_CORTE, -2), f.total + 150]];
      return [];
    });
    return [...cobros, [COBRO_HUERFANO.comprobante, COBRO_HUERFANO.fecha, COBRO_HUERFANO.monto]];
  }

  /**
   * Arma el libro de ejemplo (hojas FACTURAS y COBROS) y lo escribe como .xlsx en memoria.
   * @param {object} XLSX Biblioteca SheetJS.
   * @returns {{ nombre: string, contenido: Uint8Array }[]}
   */
  function crearArchivosDeEjemplo(XLSX) {
    const libro = XLSX.utils.book_new();
    const facturas = XLSX.utils.aoa_to_sheet([ENCABEZADO_FACTURAS, ...FACTURAS.map(filaFactura)], { cellDates: true });
    const cobros = XLSX.utils.aoa_to_sheet([ENCABEZADO_COBROS, ...filasCobros()], { cellDates: true });
    XLSX.utils.book_append_sheet(libro, facturas, 'FACTURAS');
    XLSX.utils.book_append_sheet(libro, cobros, 'COBROS');
    return [{
      nombre: 'Cartera Distribuidora Mantaro nov 2026 (ficticio).xlsx',
      contenido: new Uint8Array(XLSX.write(libro, { type: 'array', bookType: 'xlsx', cellDates: true })),
    }];
  }

  return { ANOMALIAS_SEMBRADAS, FECHA_DE_CORTE, crearArchivosDeEjemplo };
});
