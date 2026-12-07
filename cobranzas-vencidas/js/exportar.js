/* Arma el Excel de resultado: RESUMEN, ANTIGUEDAD, PRIORIDAD, HALLAZGOS y RECORDATORIOS. */
(function (raiz, fabrica) {
  'use strict';
  if (typeof module === 'object' && module.exports) {
    module.exports = fabrica(require('./antiguedad.js'));
  } else {
    const espacio = raiz.CobranzasVencidas;
    espacio.exportar = fabrica(espacio.antiguedad);
  }
})(typeof self !== 'undefined' ? self : this, function (antiguedad) {
  'use strict';

  function hojaResumen(XLSX, resultado) {
    const { resumen } = resultado;
    const filas = [
      ['Fecha de corte', antiguedad.fechaCorta(resumen.fechaDeCorte)],
      ['Clientes', resumen.clientes],
      ['Facturas', resumen.facturas],
      ['Total facturado', resumen.totalFacturado],
      ['Cobrado', resumen.cobrado],
      ['Por cobrar (vencido y por vencer)', resumen.porCobrar],
      ['Cartera vencida', resumen.carteraVencida],
      ['% vencido sobre lo facturado', resumen.porcentajeVencido],
      [],
      ['Tramo', 'Monto'],
      ...antiguedad.TRAMOS.map((t) => [antiguedad.ETIQUETAS[t.tipo], resumen.porTramo[t.tipo]]),
      [],
      ['Tipo de hallazgo', 'Casos'],
      ...Object.entries(resumen.porTipo).map(([tipo, casos]) => [antiguedad.ETIQUETAS[tipo], casos]),
    ];
    return XLSX.utils.aoa_to_sheet(filas);
  }

  function hojaAntiguedad(XLSX, resultado) {
    const filas = resultado.porCliente.map((c) => ({
      Cliente: c.cliente,
      RUC: c.ruc,
      Vendedor: c.vendedor,
      Facturas: c.facturas,
      Facturado: c.facturado,
      Cobrado: c.cobrado,
      'Al día': c.alDia,
      '0-30': c.tramo0a30,
      '31-60': c.tramo31a60,
      '61-90': c.tramo61a90,
      '+90': c.tramoMas90,
      Vencido: c.vencido,
      'Días máx.': c.diasMaximo,
    }));
    const sumar = (campo) => Math.round(filas.reduce((s, f) => s + (f[campo] || 0), 0) * 100) / 100;
    const total = {
      Cliente: 'TOTAL', RUC: '', Vendedor: '', Facturas: sumar('Facturas'), Facturado: sumar('Facturado'), Cobrado: sumar('Cobrado'),
      'Al día': sumar('Al día'), '0-30': sumar('0-30'), '31-60': sumar('31-60'), '61-90': sumar('61-90'), '+90': sumar('+90'),
      Vencido: sumar('Vencido'), 'Días máx.': '',
    };
    return XLSX.utils.json_to_sheet([...filas, total]);
  }

  function hojaPrioridad(XLSX, resultado) {
    return XLSX.utils.json_to_sheet(resultado.prioridad.map((c, i) => ({
      Orden: i + 1,
      Cliente: c.cliente,
      RUC: c.ruc,
      Vencido: c.vencido,
      'Días máx.': c.diasMaximo,
      Puntaje: c.puntaje,
      Comprobantes: c.comprobantesVencidos.map((x) => x.comprobante).join(', '),
    })));
  }

  function hojaHallazgos(XLSX, hallazgos) {
    const encabezado = ['Tipo', 'Severidad', 'Cliente', 'RUC', 'Comprobante', 'Días', 'Monto', 'Detalle', 'Fila'];
    return XLSX.utils.json_to_sheet(hallazgos.map((h) => ({
      Tipo: antiguedad.ETIQUETAS[h.tipo],
      Severidad: h.severidad,
      Cliente: h.cliente,
      RUC: h.ruc,
      Comprobante: h.comprobante,
      Días: h.dias === null ? '' : h.dias,
      Monto: h.monto,
      Detalle: h.detalle,
      Fila: h.fila === null ? '' : h.fila,
    })), { header: encabezado });
  }

  function hojaRecordatorios(XLSX, resultado, datos) {
    return XLSX.utils.json_to_sheet(resultado.prioridad.map((c) => ({
      Cliente: c.cliente,
      RUC: c.ruc,
      Vencido: c.vencido,
      Mensaje: antiguedad.textoDeRecordatorio(c, datos),
    })));
  }

  /**
   * @param {object} XLSX Biblioteca SheetJS.
   * @param {object} resultado Lo que devolvió antiguedad.analizar.
   * @param {{ empresa?: string }} [datos] Nombre de la empresa que cobra, para los recordatorios.
   * @returns {object} Libro de SheetJS listo para XLSX.writeFile.
   */
  function crearLibroDeResultado(XLSX, resultado, datos = {}) {
    const libro = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(libro, hojaResumen(XLSX, resultado), 'RESUMEN');
    XLSX.utils.book_append_sheet(libro, hojaAntiguedad(XLSX, resultado), 'ANTIGUEDAD');
    XLSX.utils.book_append_sheet(libro, hojaPrioridad(XLSX, resultado), 'PRIORIDAD');
    XLSX.utils.book_append_sheet(libro, hojaHallazgos(XLSX, resultado.hallazgos), 'HALLAZGOS');
    XLSX.utils.book_append_sheet(libro, hojaRecordatorios(XLSX, resultado, datos), 'RECORDATORIOS');
    return libro;
  }

  return { crearLibroDeResultado };
});
