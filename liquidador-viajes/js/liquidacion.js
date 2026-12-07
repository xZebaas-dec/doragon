/* Liquidación de viajes: reglas puras sobre los viajes leídos, sin tocar el DOM. */
(function (raiz, fabrica) {
  'use strict';
  if (typeof module === 'object' && module.exports) {
    module.exports = fabrica(require('./lectura.js'));
  } else {
    raiz.LiquidadorViajes = raiz.LiquidadorViajes || {};
    raiz.LiquidadorViajes.liquidacion = fabrica(raiz.LiquidadorViajes.lectura);
  }
})(typeof self !== 'undefined' ? self : this, function (lectura) {
  'use strict';

  const ETIQUETAS = Object.freeze({
    SIN_FLETE: 'Viaje sin flete',
    GASTOS_SUPERAN_FLETE: 'Gastos mayores que el flete',
    MARGEN_BAJO: 'Margen bajo',
    COMBUSTIBLE_ATIPICO: 'Combustible fuera de lo normal',
    VIATICO_ATIPICO: 'Viáticos fuera de lo normal',
    GUIA_REPETIDA: 'Guía repetida',
    DETRACCION_FALTANTE: 'Detracción sin depósito',
    DETRACCION_INSUFICIENTE: 'Detracción depositada de menos',
    COBRO_MENOR: 'Cobrado menos que el total',
    VIAJE_SIN_COBRAR: 'Viaje sin cobrar',
    FECHA_FUERA_DE_PERIODO: 'Fechas fuera del periodo',
  });

  /**
   * Tasas vigentes al escribir esto. Verificar con el contador:
   * IGV 18 %; detracción (SPOT) del transporte de carga 4 % sobre el total con IGV cuando supera S/ 400.
   * Mismas constantes que auditor-fletes/js/auditoria.js.
   */
  const OPCIONES_POR_DEFECTO = Object.freeze({
    fechaDeCorte: null, // null = hoy
    conIgv: true,
    tasaIgv: 0.18,
    tasaDetraccion: 0.04,
    minimoDetraccion: 400,
    margenMinimoPct: 15,
    factorAtipico: 1.5, // gasto mayor que 1,5 veces la mediana de la misma ruta
    minimoViajesPorRuta: 3, // con menos viajes no hay mediana que valga
    diasParaCobrar: 30,
    toleranciaSoles: 1,
  });
  const MS_POR_DIA = 86400000;
  const FILAS_LISTADAS = 10;
  const PLACEHOLDERS_DE_GUIA = new Set(['', 'S-N', 'SN', 'N-A', 'NA', '0', 'X', 'NO', 'SIN-GUIA', 'PENDIENTE']);

  function redondear(monto) {
    return Math.round((monto + Number.EPSILON) * 100) / 100;
  }

  function hoyAMedianoche() {
    const hoy = new Date();
    return new Date(hoy.getFullYear(), hoy.getMonth(), hoy.getDate());
  }

  function fechaCorta(fecha) {
    if (!(fecha instanceof Date)) return '';
    const dd = String(fecha.getDate()).padStart(2, '0');
    const mm = String(fecha.getMonth() + 1).padStart(2, '0');
    return `${dd}/${mm}/${fecha.getFullYear()}`;
  }

  function crearHallazgo(tipo, severidad, viaje, datos) {
    return {
      tipo, severidad,
      fila: viaje ? viaje.fila : null,
      fecha: viaje ? viaje.fecha : null,
      placa: viaje ? viaje.placa : '',
      conductor: viaje ? viaje.conductor : '',
      guia: viaje ? viaje.guia : '',
      ruta: viaje ? viaje.ruta : '',
      monto: 0, detalle: '',
      ...datos,
    };
  }

  /* ---------- Cálculo por viaje ---------- */

  /**
   * IGV y detracción sobre un flete sin IGV.
   * @param {number} flete
   * @param {object} opciones
   * @returns {{ flete: number, igv: number, total: number, detraccion: number, neto: number }}
   */
  function calcularImpuestos(flete, opciones) {
    const igv = opciones.conIgv ? redondear(flete * opciones.tasaIgv) : 0;
    const total = redondear(flete + igv);
    // El banco recibe el depósito en soles enteros; se redondea como lo hace el auditor de fletes.
    const detraccion = total > opciones.minimoDetraccion ? Math.round(total * opciones.tasaDetraccion) : 0;
    return { flete, igv, total, detraccion, neto: redondear(total - detraccion) };
  }

  function prepararViaje(v, opciones) {
    const gastos = redondear(v.peajes + v.combustible + v.viaticos + v.otros);
    // Un flete en cero es lo mismo que no tenerlo: no hay nada que facturar ni margen que medir.
    const flete = v.flete === null || v.flete <= 0 ? null : v.flete;
    const impuestos = flete === null ? null : calcularImpuestos(flete, opciones);
    const margen = flete === null ? null : redondear(flete - gastos);
    return {
      ...v,
      flete,
      placa: lectura.normalizarTexto(v.placa).replace(/[\s.]+/g, '-'),
      conductor: lectura.normalizarTexto(v.conductor),
      ruta: `${lectura.normalizarTexto(v.origen)} - ${lectura.normalizarTexto(v.destino)}`,
      gastos,
      impuestos,
      margen,
      margenPct: flete ? redondear((margen / flete) * 100) : null,
    };
  }

  /* ---------- Reglas ---------- */

  function revisarFlete(viajes, opciones) {
    return viajes.flatMap((v) => {
      if (v.flete === null) {
        return [crearHallazgo('SIN_FLETE', 'alta', v, { monto: v.gastos, detalle: `Sin flete en la hoja; gastos de ${v.gastos.toFixed(2)} sin ingreso que los cubra.` })];
      }
      if (v.margen < 0) {
        return [crearHallazgo('GASTOS_SUPERAN_FLETE', 'alta', v, { monto: -v.margen, detalle: `Gastos ${v.gastos.toFixed(2)} contra flete ${v.flete.toFixed(2)}: pérdida de ${(-v.margen).toFixed(2)}.` })];
      }
      if (v.margenPct < opciones.margenMinimoPct) {
        return [crearHallazgo('MARGEN_BAJO', 'media', v, { monto: v.margen, detalle: `Margen de ${v.margenPct.toFixed(1)} %, bajo el mínimo de ${opciones.margenMinimoPct} %.` })];
      }
      return [];
    });
  }

  function mediana(valores) {
    const ordenados = [...valores].sort((a, b) => a - b);
    const medio = Math.floor(ordenados.length / 2);
    return ordenados.length % 2 ? ordenados[medio] : (ordenados[medio - 1] + ordenados[medio]) / 2;
  }

  /** Un gasto se compara con la mediana de su misma ruta: Huancayo–Lima no gasta lo mismo que Huancayo–Jauja. */
  function revisarGastoAtipico(viajes, campo, tipo, etiqueta, opciones) {
    const porRuta = new Map();
    viajes.forEach((v) => porRuta.set(v.ruta, [...(porRuta.get(v.ruta) || []), v[campo]]));
    return viajes.flatMap((v) => {
      const valores = porRuta.get(v.ruta);
      if (valores.length < opciones.minimoViajesPorRuta || v[campo] <= 0) return [];
      const referencia = mediana(valores);
      if (referencia <= 0 || v[campo] <= referencia * opciones.factorAtipico) return [];
      return [crearHallazgo(tipo, 'media', v, {
        monto: redondear(v[campo] - referencia),
        detalle: `${etiqueta} de ${v[campo].toFixed(2)} contra una mediana de ${referencia.toFixed(2)} en la ruta ${v.ruta} (${valores.length} viajes).`,
      })];
    });
  }

  /** "T001-14", "T001-000014" y "t001 - 14" son la misma guía; "S/N", "-" o "0" no son guías. */
  function claveDeGuia(texto) {
    const limpio = lectura.normalizarTexto(texto).replace(/[^A-Z0-9]+/g, '-').replace(/^-|-$/g, '');
    if (PLACEHOLDERS_DE_GUIA.has(limpio)) return '';
    const partes = limpio.match(/^(.*?)-?(\d+)$/);
    return partes ? `${partes[1]}-${String(Number(partes[2]))}` : limpio;
  }

  function revisarGuias(viajes) {
    const vistas = new Map();
    return viajes.flatMap((v) => {
      const guia = claveDeGuia(v.guia);
      if (!guia) return [];
      if (vistas.has(guia)) {
        return [crearHallazgo('GUIA_REPETIDA', 'alta', v, { monto: v.flete || 0, detalle: `La guía ${v.guia} ya está en la fila ${vistas.get(guia)}. Un viaje cobrado dos veces, o una guía mal copiada.` })];
      }
      vistas.set(guia, v.fila);
      return [];
    });
  }

  /** Portado de auditor-fletes/js/auditoria.js (revisarDetraccion): solo se juzga lo ya cobrado. */
  function revisarDetraccion(viajes) {
    return viajes.flatMap((v) => {
      if (v.impuestos === null || v.cobrado === null || v.cobrado <= 0) return [];
      const esperada = v.impuestos.detraccion;
      if (esperada === 0) return [];
      const depositada = v.detraccion || 0;
      if (depositada >= esperada - 0.5) return [];
      const tipo = depositada <= 0 ? 'DETRACCION_FALTANTE' : 'DETRACCION_INSUFICIENTE';
      return [crearHallazgo(tipo, 'alta', v, {
        monto: redondear(esperada - depositada),
        detalle: depositada <= 0
          ? `Cobrado ${v.cobrado.toFixed(2)} sin depósito de detracción; corresponden ${esperada.toFixed(2)}.`
          : `Depositados ${depositada.toFixed(2)} de ${esperada.toFixed(2)} de detracción.`,
      })];
    });
  }

  function revisarCobros(viajes, corte, opciones) {
    return viajes.flatMap((v) => {
      if (v.impuestos === null) return [];
      if (v.cobrado === null || v.cobrado <= 0) {
        const dias = Math.round((corte.getTime() - v.fecha.getTime()) / MS_POR_DIA);
        if (dias <= opciones.diasParaCobrar) return [];
        return [crearHallazgo('VIAJE_SIN_COBRAR', 'media', v, { monto: v.impuestos.total, detalle: `${dias} días desde el viaje sin cobro registrado; por cobrar ${v.impuestos.total.toFixed(2)}.` })];
      }
      const diferencia = redondear(v.impuestos.total - v.cobrado);
      if (diferencia <= opciones.toleranciaSoles) return [];
      return [crearHallazgo('COBRO_MENOR', 'media', v, { monto: diferencia, detalle: `Cobrado ${v.cobrado.toFixed(2)} de un total de ${v.impuestos.total.toFixed(2)} con IGV.` })];
    });
  }

  /** Un solo aviso por hoja: lo normal es liquidar un mes, y una fecha de otro mes suele ser un error de digitación. */
  function revisarPeriodo(viajes, corte) {
    const fuera = viajes.filter((v) => v.fecha.getFullYear() !== corte.getFullYear() || v.fecha.getMonth() !== corte.getMonth());
    if (fuera.length === 0) return [];
    const filas = fuera.slice(0, FILAS_LISTADAS).map((v) => v.fila).join(', ');
    return [crearHallazgo('FECHA_FUERA_DE_PERIODO', 'baja', null, {
      detalle: `${fuera.length} ${fuera.length === 1 ? 'viaje' : 'viajes'} con fecha fuera del mes del corte (${fechaCorta(corte)}). Filas ${filas}${fuera.length > FILAS_LISTADAS ? ` y ${fuera.length - FILAS_LISTADAS} más` : ''}.`,
    })];
  }

  /* ---------- Agregados ---------- */

  function agrupar(viajes, campo, etiqueta) {
    const grupos = new Map();
    viajes.forEach((v) => {
      const clave = v[campo] || '(sin dato)';
      const previo = grupos.get(clave) || { [etiqueta]: clave, viajes: 0, conFlete: 0, flete: 0, gastos: 0, margen: 0, cobrado: 0, detraccionRetenida: 0 };
      grupos.set(clave, {
        ...previo,
        viajes: previo.viajes + 1,
        conFlete: previo.conFlete + (v.flete === null ? 0 : 1),
        flete: redondear(previo.flete + (v.flete || 0)),
        gastos: redondear(previo.gastos + v.gastos),
        // Flete menos gastos, igual que el resumen: un viaje sin flete también gastó.
        margen: redondear(previo.margen + (v.flete || 0) - v.gastos),
        cobrado: redondear(previo.cobrado + (v.cobrado || 0)),
        detraccionRetenida: redondear(previo.detraccionRetenida + (v.detraccion || 0)),
      });
    });
    return [...grupos.values()]
      .map((g) => ({ ...g, margenPct: g.flete ? redondear((g.margen / g.flete) * 100) : null }))
      .sort((a, b) => b.margen - a.margen);
  }

  function aFacturar(viajes) {
    return viajes
      .filter((v) => v.impuestos !== null)
      .map((v) => ({
        fila: v.fila, fecha: v.fecha, placa: v.placa, cliente: v.cliente, guia: v.guia, ruta: v.ruta,
        ...v.impuestos,
        cobrado: v.cobrado, detraccionDepositada: v.detraccion,
      }));
  }

  /* ---------- Entrada principal ---------- */

  /**
   * @param {{ viajes: { registros: object[], filasInvalidas: object[] }, hoja?: string }} libro Lo que devolvió lectura.leerLibro.
   * @param {object} [opcionesDadas] Ver OPCIONES_POR_DEFECTO.
   * @returns {{ hallazgos: object[], viajes: object[], porUnidad: object[], porConductor: object[], aFacturar: object[], resumen: object, avisos: string[] }}
   */
  function liquidar(libro, opcionesDadas = {}) {
    const opciones = { ...OPCIONES_POR_DEFECTO, ...opcionesDadas };
    const corte = opciones.fechaDeCorte || hoyAMedianoche();
    const todos = libro.viajes.registros.map((v) => prepararViaje(v, opciones));
    // Al corte no existen los viajes de después; se informan y quedan fuera.
    const viajes = todos.filter((v) => v.fecha.getTime() <= corte.getTime());
    const viajesPosteriores = todos.length - viajes.length;
    const hallazgos = [
      ...revisarFlete(viajes, opciones),
      ...revisarGastoAtipico(viajes, 'combustible', 'COMBUSTIBLE_ATIPICO', 'Combustible', opciones),
      ...revisarGastoAtipico(viajes, 'viaticos', 'VIATICO_ATIPICO', 'Viáticos', opciones),
      ...revisarGuias(viajes),
      ...revisarDetraccion(viajes),
      ...revisarCobros(viajes, corte, opciones),
      ...revisarPeriodo(viajes, corte),
    ];
    const conFlete = viajes.filter((v) => v.flete !== null);
    const fleteTotal = redondear(conFlete.reduce((s, v) => s + v.flete, 0));
    const gastosTotal = redondear(viajes.reduce((s, v) => s + v.gastos, 0));
    const margenNeto = redondear(fleteTotal - gastosTotal);
    const porTipo = hallazgos.reduce((c, h) => ({ ...c, [h.tipo]: (c[h.tipo] || 0) + 1 }), {});
    return {
      hallazgos,
      viajes,
      porUnidad: agrupar(viajes, 'placa', 'placa'),
      porConductor: agrupar(viajes, 'conductor', 'conductor'),
      aFacturar: aFacturar(viajes),
      resumen: {
        fechaDeCorte: corte,
        conIgv: opciones.conIgv,
        viajes: viajes.length,
        viajesSinFlete: viajes.length - conFlete.length,
        fleteTotal,
        gastosTotal,
        margenNeto,
        margenPct: fleteTotal ? redondear((margenNeto / fleteTotal) * 100) : 0,
        totalConIgv: redondear(conFlete.reduce((s, v) => s + v.impuestos.total, 0)),
        detraccionEsperada: redondear(conFlete.reduce((s, v) => s + v.impuestos.detraccion, 0)),
        // Solo sobre lo cobrado: un viaje sin cobrar aún no tiene depósito que exigir.
        detraccionEsperadaCobrada: redondear(conFlete.filter((v) => v.cobrado > 0).reduce((s, v) => s + v.impuestos.detraccion, 0)),
        detraccionDepositada: redondear(viajes.reduce((s, v) => s + (v.detraccion || 0), 0)),
        cobrado: redondear(viajes.reduce((s, v) => s + (v.cobrado || 0), 0)),
        // Lo que falta de cada viaje, también en los pagos parciales.
        porCobrar: redondear(conFlete.reduce((s, v) => s + Math.max(v.impuestos.total - (v.cobrado || 0), 0), 0)),
        viajesPosteriores,
        porTipo,
        filasDescartadas: libro.viajes.filasInvalidas.length,
        celdasIgnoradas: libro.viajes.celdasIgnoradas || 0,
      },
      avisos: libro.viajes.filasInvalidas.map((f) => `Fila ${f.fila} de ${libro.hoja || 'viajes'} descartada: ${f.motivo}.`),
    };
  }

  /* ---------- CSV ---------- */

  const COLUMNAS_CSV = Object.freeze(['tipo', 'severidad', 'fecha', 'placa', 'conductor', 'guia', 'ruta', 'monto', 'detalle', 'fila']);

  function celdaCsv(valor) {
    const texto = valor instanceof Date ? fechaCorta(valor) : valor === null || valor === undefined ? '' : String(valor);
    const seguro = /^[=+\-@\t\r]/.test(texto) && typeof valor !== 'number' ? `'${texto}` : texto;
    return /[;"\r\n]/.test(seguro) ? `"${seguro.replace(/"/g, '""')}"` : seguro;
  }

  /**
   * @param {object[]} hallazgos
   * @returns {string} CSV separado por punto y coma, con "sep=;" para que Excel lo abra en columnas.
   */
  function hallazgosACsv(hallazgos) {
    const filas = hallazgos.map((h) => COLUMNAS_CSV.map((c) => celdaCsv(c === 'tipo' ? ETIQUETAS[h.tipo] : h[c])).join(';'));
    return `sep=;\r\n${[COLUMNAS_CSV.join(';'), ...filas].join('\r\n')}\r\n`;
  }

  return { ETIQUETAS, OPCIONES_POR_DEFECTO, COLUMNAS_CSV, calcularImpuestos, liquidar, hallazgosACsv, fechaCorta };
});
