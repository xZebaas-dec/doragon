/* Arma el Excel de resultado: RESUMEN, POR_UNIDAD, POR_CONDUCTOR, A_FACTURAR y HALLAZGOS. */
(function (raiz, fabrica) {
  'use strict';
  if (typeof module === 'object' && module.exports) {
    module.exports = fabrica(require('./liquidacion.js'));
  } else {
    const espacio = raiz.LiquidadorViajes;
    espacio.exportar = fabrica(espacio.liquidacion);
  }
})(typeof self !== 'undefined' ? self : this, function (liquidacion) {
  'use strict';

  function hojaResumen(XLSX, resultado) {
    const { resumen } = resultado;
    const filas = [
      ['Fecha de corte', liquidacion.fechaCorta(resumen.fechaDeCorte)],
      ['Régimen', resumen.conIgv ? 'Con IGV' : 'Sin IGV'],
      ['Viajes', resumen.viajes],
      ['Viajes sin flete', resumen.viajesSinFlete],
      ['Flete total (sin IGV)', resumen.fleteTotal],
      ['Gastos totales', resumen.gastosTotal],
      ['Margen neto', resumen.margenNeto],
      ['Margen %', resumen.margenPct],
      ['Total a cobrar con IGV', resumen.totalConIgv],
      ['Detracción esperada', resumen.detraccionEsperada],
      ['Detracción depositada', resumen.detraccionDepositada],
      ['Cobrado', resumen.cobrado],
      ['Por cobrar', resumen.porCobrar],
      [],
      ['Tipo de hallazgo', 'Casos'],
      ...Object.entries(resumen.porTipo).map(([tipo, casos]) => [liquidacion.ETIQUETAS[tipo], casos]),
    ];
    return XLSX.utils.aoa_to_sheet(filas);
  }

  function hojaAgrupada(XLSX, grupos, etiqueta, titulo) {
    const filas = grupos.map((g) => ({
      [titulo]: g[etiqueta],
      Viajes: g.viajes,
      'Con flete': g.conFlete,
      Flete: g.flete,
      Gastos: g.gastos,
      Margen: g.margen,
      'Margen %': g.margenPct === null ? '' : g.margenPct,
      Cobrado: g.cobrado,
      'Detracción retenida': g.detraccionRetenida,
    }));
    const sumar = (campo) => Math.round(filas.reduce((s, f) => s + (Number(f[campo]) || 0), 0) * 100) / 100;
    const flete = sumar('Flete');
    const margen = sumar('Margen');
    filas.push({
      [titulo]: 'TOTAL', Viajes: sumar('Viajes'), 'Con flete': sumar('Con flete'), Flete: flete, Gastos: sumar('Gastos'), Margen: margen,
      'Margen %': flete ? Math.round((margen / flete) * 10000) / 100 : '', Cobrado: sumar('Cobrado'), 'Detracción retenida': sumar('Detracción retenida'),
    });
    return XLSX.utils.json_to_sheet(filas);
  }

  function hojaAFacturar(XLSX, aFacturar) {
    return XLSX.utils.json_to_sheet(aFacturar.map((v) => ({
      Fecha: liquidacion.fechaCorta(v.fecha),
      Placa: v.placa,
      Cliente: v.cliente,
      Guía: v.guia,
      Ruta: v.ruta,
      Flete: v.flete,
      IGV: v.igv,
      Total: v.total,
      Detracción: v.detraccion,
      'Neto a cobrar': v.neto,
      Cobrado: v.cobrado === null ? '' : v.cobrado,
      'Detracción depositada': v.detraccionDepositada === null ? '' : v.detraccionDepositada,
      Fila: v.fila,
    })));
  }

  function hojaHallazgos(XLSX, hallazgos) {
    const encabezado = ['Tipo', 'Severidad', 'Fecha', 'Placa', 'Conductor', 'Guía', 'Ruta', 'Monto', 'Detalle', 'Fila'];
    return XLSX.utils.json_to_sheet(hallazgos.map((h) => ({
      Tipo: liquidacion.ETIQUETAS[h.tipo],
      Severidad: h.severidad,
      Fecha: liquidacion.fechaCorta(h.fecha),
      Placa: h.placa,
      Conductor: h.conductor,
      Guía: h.guia,
      Ruta: h.ruta,
      Monto: h.monto,
      Detalle: h.detalle,
      Fila: h.fila === null ? '' : h.fila,
    })), { header: encabezado });
  }

  /**
   * @param {object} XLSX Biblioteca SheetJS.
   * @param {object} resultado Lo que devolvió liquidacion.liquidar.
   * @returns {object} Libro de SheetJS listo para XLSX.writeFile.
   */
  function crearLibroDeResultado(XLSX, resultado) {
    const libro = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(libro, hojaResumen(XLSX, resultado), 'RESUMEN');
    XLSX.utils.book_append_sheet(libro, hojaAgrupada(XLSX, resultado.porUnidad, 'placa', 'Placa'), 'POR_UNIDAD');
    XLSX.utils.book_append_sheet(libro, hojaAgrupada(XLSX, resultado.porConductor, 'conductor', 'Conductor'), 'POR_CONDUCTOR');
    XLSX.utils.book_append_sheet(libro, hojaAFacturar(XLSX, resultado.aFacturar), 'A_FACTURAR');
    XLSX.utils.book_append_sheet(libro, hojaHallazgos(XLSX, resultado.hallazgos), 'HALLAZGOS');
    return libro;
  }

  return { crearLibroDeResultado };
});
