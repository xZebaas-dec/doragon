/* Arma el Excel de resultado: RESUMEN, POR_ORDEN, POR_PRODUCTO y HALLAZGOS. */
(function (raiz, fabrica) {
  'use strict';
  if (typeof module === 'object' && module.exports) {
    module.exports = fabrica(require('./costeo.js'));
  } else {
    const espacio = raiz.CosteoOrdenes;
    espacio.exportar = fabrica(espacio.costeo);
  }
})(typeof self !== 'undefined' ? self : this, function (costeo) {
  'use strict';

  function fechaCorta(fecha) {
    if (!(fecha instanceof Date)) return '';
    return `${String(fecha.getDate()).padStart(2, '0')}/${String(fecha.getMonth() + 1).padStart(2, '0')}/${fecha.getFullYear()}`;
  }

  function hojaResumen(XLSX, resultado) {
    const { resumen } = resultado;
    const filas = [
      ['Órdenes', resumen.ordenes],
      ['Órdenes costeadas (con estándar)', resumen.ordenesCosteadas],
      ['Órdenes sin consumos registrados', resumen.ordenesSinConsumos],
      ['Unidades buenas', resumen.buenas],
      ['Unidades rechazadas', resumen.rechazadas],
      ['Merma %', resumen.mermaPct],
      ['Costo estándar', resumen.costoEstandar],
      ['Costo real', resumen.costoReal],
      ['Sobrecosto (órdenes con consumos)', resumen.sobrecostoTotal],
      ['Sobrecosto incluyendo órdenes sin consumos', resumen.sobrecostoConTodas],
      ['Variación de material', resumen.variacionMaterial],
      ['Variación de mano de obra', resumen.variacionManoDeObra],
      [],
      ['Tipo de hallazgo', 'Casos'],
      ...Object.entries(resumen.porTipo).map(([tipo, casos]) => [costeo.ETIQUETAS[tipo], casos]),
    ];
    return XLSX.utils.aoa_to_sheet(filas);
  }

  function hojaPorOrden(XLSX, porOrden) {
    const o = (v) => (v === null || v === undefined ? '' : v);
    const filas = porOrden.map((x) => ({
      OP: x.op,
      Producto: x.producto,
      Fecha: fechaCorta(x.fecha),
      Planificadas: x.planificadas,
      Buenas: x.buenas,
      Rechazadas: x.rechazadas,
      'Merma %': x.mermaPct,
      'Rendimiento %': x.rendimientoPct,
      Horas: x.horas,
      'Material estándar': o(x.materialEstandar),
      'Material real': o(x.materialReal),
      'MO estándar': o(x.manoDeObraEstandar),
      'MO real': o(x.manoDeObraReal),
      'Costo estándar': o(x.costoEstandar),
      'Costo real': o(x.costoReal),
      Variación: o(x.variacion),
      'Costo unit. estándar': o(x.costoUnitarioEstandar),
      'Costo unit. real': o(x.costoUnitarioReal),
      Fila: x.fila,
    }));
    const sumar = (campo) => Math.round(filas.reduce((s, f) => s + (Number(f[campo]) || 0), 0) * 100) / 100;
    filas.push({
      OP: 'TOTAL', Producto: '', Fecha: '', Planificadas: sumar('Planificadas'), Buenas: sumar('Buenas'), Rechazadas: sumar('Rechazadas'), 'Merma %': '', 'Rendimiento %': '', Horas: sumar('Horas'),
      'Material estándar': sumar('Material estándar'), 'Material real': sumar('Material real'), 'MO estándar': sumar('MO estándar'), 'MO real': sumar('MO real'),
      'Costo estándar': sumar('Costo estándar'), 'Costo real': sumar('Costo real'), Variación: sumar('Variación'), 'Costo unit. estándar': '', 'Costo unit. real': '', Fila: '',
    });
    return XLSX.utils.json_to_sheet(filas);
  }

  function hojaPorProducto(XLSX, porProducto) {
    return XLSX.utils.json_to_sheet(porProducto.map((p) => ({
      Producto: p.producto,
      'Con estándar': p.conEstandar ? 'Sí' : 'No',
      Órdenes: p.ordenes,
      Planificadas: p.planificadas,
      Buenas: p.buenas,
      Rechazadas: p.rechazadas,
      'Merma %': p.mermaPct,
      'Costo estándar': p.costoEstandar,
      'Costo real': p.costoReal,
      Variación: p.variacion,
      'Variación %': p.variacionPct,
    })));
  }

  function hojaHallazgos(XLSX, hallazgos) {
    const encabezado = ['Tipo', 'Severidad', 'OP', 'Producto', 'Material', 'Monto', 'Detalle', 'Fila'];
    return XLSX.utils.json_to_sheet(hallazgos.map((h) => ({
      Tipo: costeo.ETIQUETAS[h.tipo],
      Severidad: h.severidad,
      OP: h.op,
      Producto: h.producto,
      Material: h.material,
      Monto: h.monto,
      Detalle: h.detalle,
      Fila: h.fila === null ? '' : h.fila,
    })), { header: encabezado });
  }

  /**
   * @param {object} XLSX Biblioteca SheetJS.
   * @param {object} resultado Lo que devolvió costeo.costear.
   * @returns {object} Libro de SheetJS listo para XLSX.writeFile.
   */
  function crearLibroDeResultado(XLSX, resultado) {
    const libro = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(libro, hojaResumen(XLSX, resultado), 'RESUMEN');
    XLSX.utils.book_append_sheet(libro, hojaPorOrden(XLSX, resultado.porOrden), 'POR_ORDEN');
    XLSX.utils.book_append_sheet(libro, hojaPorProducto(XLSX, resultado.porProducto), 'POR_PRODUCTO');
    XLSX.utils.book_append_sheet(libro, hojaHallazgos(XLSX, resultado.hallazgos), 'HALLAZGOS');
    return libro;
  }

  return { crearLibroDeResultado, fechaCorta };
});
