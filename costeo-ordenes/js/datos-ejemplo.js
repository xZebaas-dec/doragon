/*
 * Libro de ejemplo ficticio con problemas sembrados a propósito.
 * La planta, los productos, los materiales y las órdenes son inventados; ningún dato corresponde a una empresa real.
 * Lo usan la demo (?demo=1), los tests y scripts/generar-ejemplo.js.
 */
(function (raiz, fabrica) {
  'use strict';
  if (typeof module === 'object' && module.exports) {
    module.exports = fabrica();
  } else {
    raiz.CosteoOrdenes = raiz.CosteoOrdenes || {};
    raiz.CosteoOrdenes.ejemplo = fabrica();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const ENCABEZADO_ORDENES = ['OP', 'PRODUCTO', 'FECHA', 'UNIDADES PLANIFICADAS', 'UNIDADES BUENAS', 'UNIDADES RECHAZADAS', 'HORAS REALES'];
  const ENCABEZADO_CONSUMOS = ['OP', 'MATERIAL', 'CANTIDAD', 'COSTO UNITARIO'];
  const ENCABEZADO_ESTANDAR = ['PRODUCTO', 'MATERIAL', 'CANTIDAD POR UNIDAD', 'COSTO UNITARIO ESTANDAR', 'HORAS POR UNIDAD', 'TARIFA HORA'];

  /**
   * Estándar por producto. Costo estándar por unidad:
   * REJA-120: 2 × 18 + 0.5 × 60 = 66 de material; 0.8 h × 25 = 20 de mano de obra → 86
   * PORTON-200: 6 × 18 + 1.2 × 60 + 1 × 45 = 225; 2.5 h × 25 = 62.5 → 287.5
   * ESTANTE-80: 1.5 × 18 + 0.3 × 60 = 45; 0.6 h × 25 = 15 → 60
   */
  const ESTANDAR = Object.freeze([
    ['REJA-120', 'TUBO CUADRADO 1"', 2, 18, 0.8, 25],
    ['REJA-120', 'PINTURA ANTICORROSIVA', 0.5, 60, 0.8, 25],
    ['PORTON-200', 'TUBO CUADRADO 1"', 6, 18, 2.5, 25],
    ['PORTON-200', 'PINTURA ANTICORROSIVA', 1.2, 60, 2.5, 25],
    ['PORTON-200', 'BISAGRA REFORZADA', 1, 45, 2.5, 25],
    ['ESTANTE-80', 'TUBO CUADRADO 1"', 1.5, 18, 0.6, 25],
    ['ESTANTE-80', 'PINTURA ANTICORROSIVA', 0.3, 60, 0.6, 25],
  ]);

  function fecha(dia) {
    return new Date(2026, 10, dia);
  }

  /** Orden "normal": consumos exactamente al estándar, horas al estándar, sin rechazo. */
  function consumosNormales(producto, unidades) {
    return ESTANDAR.filter((e) => e[0] === producto).map(([, material, cant, costo]) => [material, cant * unidades, costo]);
  }

  const PRODUCTOS = Object.freeze({ 'REJA-120': { horas: 0.8 }, 'PORTON-200': { horas: 2.5 }, 'ESTANTE-80': { horas: 0.6 } });

  /** Cada orden: [op, producto, día, planificadas, buenas, rechazadas, horasReales, consumos (o null = normales)]. */
  const ORDENES = Object.freeze([
    ['OP-1001', 'REJA-120', 2, 50, 50, 0, 40, null],
    ['OP-1002', 'PORTON-200', 3, 10, 10, 0, 25, null],
    ['OP-1003', 'ESTANTE-80', 4, 80, 80, 0, 48, null],
    // 1004: sobreconsumo de tubo (más de 5 %)
    ['OP-1004', 'REJA-120', 5, 50, 50, 0, 40, [['TUBO CUADRADO 1"', 115, 18], ['PINTURA ANTICORROSIVA', 25, 60]]],
    // 1005: precio de material desviado (pintura a 75 en vez de 60)
    ['OP-1005', 'PORTON-200', 6, 10, 10, 0, 25, [['TUBO CUADRADO 1"', 60, 18], ['PINTURA ANTICORROSIVA', 12, 75], ['BISAGRA REFORZADA', 10, 45]]],
    // 1006: material fuera del estándar (soldadura)
    ['OP-1006', 'ESTANTE-80', 7, 80, 80, 0, 48, [['TUBO CUADRADO 1"', 120, 18], ['PINTURA ANTICORROSIVA', 24, 60], ['SOLDADURA 6011', 5, 32]]],
    // 1007: horas excedidas (60 en vez de 40)
    ['OP-1007', 'REJA-120', 9, 50, 50, 0, 60, null],
    // 1008: merma alta (6 rechazadas de 50 = 12 %)
    ['OP-1008', 'REJA-120', 10, 50, 44, 6, 40, null],
    // 1009: rendimiento bajo (8 buenas de 10 planificadas, sin rechazo: se quedaron a medias; consumió para 8 y 20 h)
    ['OP-1009', 'PORTON-200', 11, 10, 8, 0, 20, [['TUBO CUADRADO 1"', 48, 18], ['PINTURA ANTICORROSIVA', 9.6, 60], ['BISAGRA REFORZADA', 8, 45]]],
    // 1010: producto sin estándar
    ['OP-1010', 'MESA-150', 12, 5, 5, 0, 10, [['TUBO CUADRADO 1"', 20, 18]]],
    // 1011: orden sin consumos registrados
    ['OP-1011', 'ESTANTE-80', 13, 40, 40, 0, 24, []],
    ['OP-1012', 'PORTON-200', 16, 10, 10, 0, 25, null],
  ]);

  const ANOMALIAS_SEMBRADAS = Object.freeze({
    porTipo: Object.freeze({
      SOBRECONSUMO_MATERIAL: 1,
      PRECIO_MATERIAL_DESVIADO: 1,
      MATERIAL_NO_ESTANDAR: 1,
      HORAS_EXCEDIDAS: 1,
      MERMA_ALTA: 1,
      RENDIMIENTO_BAJO: 1, // OP-1009; OP-1008 tiene rendimiento 88 % también, pero su hallazgo es MERMA_ALTA
      SIN_ESTANDAR: 1,
      OP_SIN_CONSUMOS: 1,
      COSTO_UNITARIO_SUPERIOR: 5, // 1004, 1005, 1006, 1007, 1008
    }),
    ordenes: 12,
    ordenesCosteadas: 11, // sin la 1010 (sin estándar)
    // Sobrecosto por orden costeada (real − estándar sobre buenas):
    // 1004: tubo 15 × 18 = 270 → 270
    // 1005: pintura 12 × 15 = 180 → 180
    // 1006: soldadura 5 × 32 = 160 → 160
    // 1007: 20 h × 25 = 500 → 500
    // 1008: estándar sobre 44 buenas = 44 × 86 = 3 784; real = material de 50 (3 300) + 40 h (1 000) = 4 300 → 516
    // 1009: consumió al estándar para 8 → 0
    // 1011: sin consumos → variación −1 800 (falta de registro, no ahorro): queda fuera del total
    sobrecostoTotal: 1626, // 270 + 180 + 160 + 500 + 516
    sobrecostoConTodas: -174, // 1 626 − 1 800
  });

  function filasOrdenes() {
    return ORDENES.map(([op, producto, dia, plan, buenas, rech, horas]) => [op, producto, fecha(dia), plan, buenas, rech, horas]);
  }

  function filasConsumos() {
    return ORDENES.flatMap(([op, producto, , plan, , , , consumos]) => {
      const lista = consumos === null ? consumosNormales(producto, plan) : consumos;
      return lista.map(([material, cantidad, costo]) => [op, material, cantidad, costo]);
    });
  }

  /**
   * Arma el libro de ejemplo (hojas ORDENES, CONSUMOS y ESTANDAR) y lo escribe como .xlsx en memoria.
   * @param {object} XLSX Biblioteca SheetJS.
   * @returns {{ nombre: string, contenido: Uint8Array }[]}
   */
  function crearArchivosDeEjemplo(XLSX) {
    const libro = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(libro, XLSX.utils.aoa_to_sheet([ENCABEZADO_ORDENES, ...filasOrdenes()], { cellDates: true }), 'ORDENES');
    XLSX.utils.book_append_sheet(libro, XLSX.utils.aoa_to_sheet([ENCABEZADO_CONSUMOS, ...filasConsumos()]), 'CONSUMOS');
    XLSX.utils.book_append_sheet(libro, XLSX.utils.aoa_to_sheet([ENCABEZADO_ESTANDAR, ...ESTANDAR]), 'ESTANDAR');
    return [{
      nombre: 'Ordenes Metalmecanica Chilca nov 2026 (ficticio).xlsx',
      contenido: new Uint8Array(XLSX.write(libro, { type: 'array', bookType: 'xlsx', cellDates: true })),
    }];
  }

  return { ANOMALIAS_SEMBRADAS, PRODUCTOS, crearArchivosDeEjemplo };
});
