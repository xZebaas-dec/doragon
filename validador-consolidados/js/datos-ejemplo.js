/*
 * Libros de ejemplo ficticios con problemas sembrados a propósito.
 * La cuenta, las PO, placas y conductores son inventados; ningún dato corresponde a una empresa real.
 * Se usan en la demo (?demo=1), en los tests y en scripts/generar-ejemplo.js.
 */
(function (raiz, fabrica) {
  'use strict';
  if (typeof module === 'object' && module.exports) {
    module.exports = fabrica();
  } else {
    raiz.ValidadorConsolidados = raiz.ValidadorConsolidados || {};
    raiz.ValidadorConsolidados.ejemplo = fabrica();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const CUENTA = 'ANDINA SPORT (ficticio)';
  const fecha = (dia) => new Date(2026, 4, dia);

  const ENCABEZADO_FACTURACION = ['MES', 'QUINCENA', 'PO', 'DN', 'FECHA DE ENTREGA', 'ZONA', 'BULTOS', 'TARIFA', 'TOTAL'];
  const ENCABEZADO_RESGUARDOS = ['MES', 'QUINCENA', 'FECHA', 'PLACA', 'CONDUCTOR', 'DESTINO (BASE)', 'VENTA'];

  function lineaFacturacion(n, dia, total) {
    return ['MAYO', '1Q', `PO-${1000 + n}`, 50000 + n, fecha(dia), n % 2 ? 'LIMA' : 'CALLAO', 2, total / 2, total];
  }

  function viaje(quincena, dia, i) {
    return ['MAYO', quincena, fecha(dia), `ABC-10${i}`, `CONDUCTOR ${i} (ficticio)`, 'BASE LURIN', 100 + i * 10];
  }

  /** Filas de la hoja Detalle; las marcadas con `oculta` se esconden con el autofiltro. */
  const DETALLE = Object.freeze([
    { celdas: lineaFacturacion(1, 2, 110) },
    { celdas: lineaFacturacion(2, 3, 120) },
    { celdas: lineaFacturacion(3, 4, 130) },
    { celdas: lineaFacturacion(4, 5, 140) },
    { celdas: lineaFacturacion(5, 6, 150) },
    { celdas: lineaFacturacion(6, 7, 160), oculta: true }, // PO-1006 solo existe en esta fila oculta
    { celdas: lineaFacturacion(2, 3, 120) }, // copia exacta de PO-1002
    { celdas: lineaFacturacion(7, 8, 170) },
    { celdas: [] }, // fila vacía en medio de los datos
    { celdas: lineaFacturacion(8, 9, 180) },
    { celdas: lineaFacturacion(9, 10, 190) },
    { celdas: ['MAYO', '1Q', 'PO-1001', 50099, fecha(11), 'LIMA', 1, 90, 90], oculta: true },
    { celdas: lineaFacturacion(11, 20, 210) }, // entregado el 20 pero declarado en 1Q
    { celdas: ['MAYO', '1Q', 'PO-1012', 50012, fecha(12), 'LIMA', '', '', ''] }, // sin monto
    { celdas: lineaFacturacion(13, 13, 230) },
  ]);
  const FILA_ENCABEZADO_DETALLE = 3;
  const FILAS_VACIAS_AL_FINAL = 2;

  const RESGUARDOS_1Q = Object.freeze([2, 4, 6, 8, 10, 12].map((dia, i) => viaje('1Q', dia, i)));
  const RESGUARDOS_2Q = Object.freeze([
    ...[16, 18, 20, 22, 24].map((dia, i) => viaje('2Q', dia, i + 6)),
    // Los viajes del 8 y del 10 vuelven a cobrarse en la segunda quincena.
    viaje('2Q', 8, 3),
    viaje('2Q', 10, 4),
  ]);

  /** Lo que el validador debe encontrar en estos libros. */
  const ANOMALIAS_SEMBRADAS = Object.freeze({
    porTipo: Object.freeze({
      FILA_OCULTA: 2,
      AUTOFILTRO: 1,
      HOJA_OCULTA: 1,
      FILAS_VACIAS: 1,
      SIN_MONTO: 1,
      DUPLICADO: 1,
      DUPLICADO_ENTRE_HOJAS: 2,
      CLAVE_SOLO_OCULTA: 1,
      FECHA_FUERA_DE_QUINCENA: 2, // uno por hoja: Detalle y Resguardos 2Q
    }),
    montoOcultoDetalle: 250,
    enRiesgo: 640, // 250 ocultos + 120 duplicado + 130 y 140 cobrados otra vez en 2Q
    archivos: 3,
  });

  function hojaDetalle(XLSX) {
    const matriz = [[`Facturación ${CUENTA} · 1Q mayo 2026`], [], ENCABEZADO_FACTURACION, ...DETALLE.map((f) => f.celdas)];
    const hoja = XLSX.utils.aoa_to_sheet(matriz, { cellDates: true });
    const ultimaFila = matriz.length + FILAS_VACIAS_AL_FINAL;
    hoja['!ref'] = `A1:I${ultimaFila}`;
    hoja['!autofilter'] = { ref: `A${FILA_ENCABEZADO_DETALLE}:I${matriz.length}` };
    hoja['!rows'] = [];
    DETALLE.forEach((f, i) => {
      if (f.oculta) hoja['!rows'][FILA_ENCABEZADO_DETALLE + i] = { hidden: true };
    });
    return hoja;
  }

  function libroFacturacion(XLSX) {
    const libro = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(libro, hojaDetalle(XLSX), 'Detalle');
    XLSX.utils.book_append_sheet(libro, XLSX.utils.aoa_to_sheet([['PARAMETRO', 'VALOR'], ['IGV', 0.18]]), 'Hoja1');
    libro.Workbook = { Sheets: [{ Hidden: 0 }, { Hidden: 1 }] };
    return libro;
  }

  function libroResguardos(XLSX, filas) {
    const libro = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(libro, XLSX.utils.aoa_to_sheet([ENCABEZADO_RESGUARDOS, ...filas], { cellDates: true }), 'Resguardos');
    return libro;
  }

  /**
   * Arma los tres libros de ejemplo y los escribe como .xlsx en memoria.
   * @param {object} XLSX Biblioteca SheetJS.
   * @returns {{ nombre: string, contenido: Uint8Array }[]}
   */
  function crearArchivosDeEjemplo(XLSX) {
    const libros = [
      ['Facturacion Andina 1Q mayo (ficticio).xlsx', libroFacturacion(XLSX)],
      ['Resguardos Andina 1Q mayo (ficticio).xlsx', libroResguardos(XLSX, RESGUARDOS_1Q)],
      ['Resguardos Andina 2Q mayo (ficticio).xlsx', libroResguardos(XLSX, RESGUARDOS_2Q)],
    ];
    return libros.map(([nombre, libro]) => ({
      nombre,
      contenido: new Uint8Array(XLSX.write(libro, { type: 'array', bookType: 'xlsx', cellDates: true })),
    }));
  }

  return { ANOMALIAS_SEMBRADAS, crearArchivosDeEjemplo };
});
