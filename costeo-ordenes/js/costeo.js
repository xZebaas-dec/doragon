/* Costeo real contra estándar por orden de producción: reglas puras, sin tocar el DOM. */
(function (raiz, fabrica) {
  'use strict';
  if (typeof module === 'object' && module.exports) {
    module.exports = fabrica(require('./lectura.js'));
  } else {
    raiz.CosteoOrdenes = raiz.CosteoOrdenes || {};
    raiz.CosteoOrdenes.costeo = fabrica(raiz.CosteoOrdenes.lectura);
  }
})(typeof self !== 'undefined' ? self : this, function (lectura) {
  'use strict';

  const ETIQUETAS = Object.freeze({
    COSTO_UNITARIO_SUPERIOR: 'Costo unitario real sobre el estándar',
    SOBRECONSUMO_MATERIAL: 'Sobreconsumo de material',
    PRECIO_MATERIAL_DESVIADO: 'Precio de material distinto al estándar',
    MATERIAL_NO_ESTANDAR: 'Material fuera del estándar',
    HORAS_EXCEDIDAS: 'Horas sobre el estándar',
    MERMA_ALTA: 'Merma alta',
    RENDIMIENTO_BAJO: 'Rendimiento bajo',
    SIN_ESTANDAR: 'Producto sin estándar',
    OP_SIN_CONSUMOS: 'Orden sin consumos registrados',
    HORAS_SIN_REGISTRAR: 'Horas sin registrar',
  });

  const OPCIONES_POR_DEFECTO = Object.freeze({
    toleranciaConsumoPct: 5, // sobreconsumo de material que se tolera antes de avisar
    toleranciaPrecioPct: 2,
    toleranciaHorasPct: 5,
    mermaMaximaPct: 3,
    rendimientoMinimoPct: 90,
    toleranciaSoles: 1,
  });

  function redondear(monto) {
    return Math.round((monto + Number.EPSILON) * 100) / 100;
  }

  function porcentaje(parte, total) {
    return total > 0 ? redondear((parte / total) * 100) : 0;
  }

  function crearHallazgo(tipo, severidad, orden, datos) {
    return {
      tipo, severidad,
      fila: orden ? orden.fila : null,
      op: orden ? orden.op : '',
      producto: orden ? orden.producto : '',
      material: '', monto: 0, detalle: '',
      ...datos,
    };
  }

  /* ---------- Estándar ---------- */

  /** Por producto: lista de materiales y las horas y tarifa (se toman de la primera fila con valor). */
  function indexarEstandar(registros) {
    const porProducto = new Map();
    const avisos = [];
    registros.forEach((e) => {
      const previo = porProducto.get(e.producto) || { producto: e.producto, materiales: new Map(), horasPorUnidad: 0, tarifaHora: 0 };
      const existente = previo.materiales.get(e.material);
      if (existente) {
        // El mismo material dos veces en la receta: se suman las cantidades (el costo unitario se promedia) y se avisa.
        avisos.push(`En el estándar de ${e.producto}, el material ${e.material} aparece repetido (fila ${e.fila}); se sumaron las cantidades.`);
      }
      const cantidad = (existente ? existente.cantidadPorUnidad : 0) + e.cantidadPorUnidad;
      const costo = existente ? (existente.cantidadPorUnidad * existente.costoEstandar + e.cantidadPorUnidad * e.costoEstandar) / cantidad : e.costoEstandar;
      if (previo.horasPorUnidad && e.horasPorUnidad && previo.horasPorUnidad !== e.horasPorUnidad) {
        avisos.push(`En el estándar de ${e.producto}, las horas por unidad difieren entre filas (${previo.horasPorUnidad} y ${e.horasPorUnidad}); se usa la primera.`);
      }
      porProducto.set(e.producto, {
        ...previo,
        materiales: new Map([...previo.materiales, [e.material, { cantidadPorUnidad: cantidad, costoEstandar: costo }]]),
        horasPorUnidad: previo.horasPorUnidad || e.horasPorUnidad,
        tarifaHora: previo.tarifaHora || e.tarifaHora,
      });
    });
    return { porProducto, avisos };
  }

  /** La misma OP en dos filas (un turno por fila) se fusiona: se suman unidades y horas, y se avisa. */
  function fusionarOrdenes(registros) {
    const porOp = new Map();
    const repetidas = new Map();
    registros.forEach((o) => {
      const clave = claveOp(o);
      const previa = porOp.get(clave);
      if (!previa) {
        porOp.set(clave, o);
        return;
      }
      repetidas.set(o.op, (repetidas.get(o.op) || 1) + 1);
      porOp.set(clave, {
        ...previa,
        planificadas: previa.planificadas + o.planificadas,
        buenas: previa.buenas + o.buenas,
        rechazadas: previa.rechazadas + o.rechazadas,
        horas: previa.horas + o.horas,
      });
    });
    const avisos = [...repetidas].map(([op, n]) => `La OP ${op} está en ${n} filas de la hoja de órdenes; se sumaron sus unidades y horas.`);
    return { ordenes: [...porOp.values()], avisos };
  }

  function claveOp(registro) {
    return registro.claveOp || lectura.claveDeOp(registro.op);
  }

  function indexarConsumos(registros) {
    const porOp = new Map();
    registros.forEach((c) => porOp.set(claveOp(c), [...(porOp.get(claveOp(c)) || []), c]));
    return porOp;
  }

  /* ---------- Costeo de una orden ---------- */

  function revisarMateriales(orden, consumos, estandar, opciones) {
    const hallazgos = [];
    const consumidoPorMaterial = new Map();
    consumos.forEach((c) => {
      const previo = consumidoPorMaterial.get(c.material) || { cantidad: 0, costo: 0 };
      consumidoPorMaterial.set(c.material, { cantidad: previo.cantidad + c.cantidad, costo: previo.costo + c.cantidad * c.costo });
    });
    consumidoPorMaterial.forEach((real, material) => {
      const std = estandar.materiales.get(material);
      if (!std) {
        hallazgos.push(crearHallazgo('MATERIAL_NO_ESTANDAR', 'media', orden, {
          material, monto: redondear(real.costo), detalle: `${material} no está en el estándar de ${orden.producto}; se consumieron ${real.cantidad} por ${real.costo.toFixed(2)}.`,
        }));
        return;
      }
      // El material se gasta en todo lo fabricado, buenas y rechazadas; la merma se juzga aparte.
      const fabricadas = orden.buenas + orden.rechazadas;
      const cantidadEstandar = std.cantidadPorUnidad * fabricadas;
      const exceso = real.cantidad - cantidadEstandar;
      if (cantidadEstandar > 0 && exceso / cantidadEstandar * 100 > opciones.toleranciaConsumoPct) {
        hallazgos.push(crearHallazgo('SOBRECONSUMO_MATERIAL', 'alta', orden, {
          material, monto: redondear(exceso * std.costoEstandar),
          detalle: `${material}: ${real.cantidad} consumidos contra ${redondear(cantidadEstandar)} de estándar para ${fabricadas} fabricadas (+${porcentaje(exceso, cantidadEstandar).toFixed(1)} %).`,
        }));
      }
      const precioReal = real.cantidad > 0 ? real.costo / real.cantidad : 0;
      const desvioPrecio = precioReal - std.costoEstandar;
      if (std.costoEstandar > 0 && Math.abs(desvioPrecio) / std.costoEstandar * 100 > opciones.toleranciaPrecioPct && desvioPrecio > 0) {
        hallazgos.push(crearHallazgo('PRECIO_MATERIAL_DESVIADO', 'media', orden, {
          material, monto: redondear(desvioPrecio * real.cantidad),
          detalle: `${material} a ${precioReal.toFixed(2)} contra ${std.costoEstandar.toFixed(2)} de estándar (+${porcentaje(desvioPrecio, std.costoEstandar).toFixed(1)} %).`,
        }));
      }
    });
    return hallazgos;
  }

  function costearOrden(orden, consumos, estandar, opciones) {
    const base = { ...orden, tieneEstandar: Boolean(estandar), consumos: consumos.length, mermaPct: porcentaje(orden.rechazadas, orden.buenas + orden.rechazadas), rendimientoPct: porcentaje(orden.buenas, orden.planificadas) };
    if (!estandar) {
      return { orden: { ...base, costoEstandar: null, costoReal: null, variacion: null }, hallazgos: [crearHallazgo('SIN_ESTANDAR', 'alta', orden, { detalle: `No hay estándar para ${orden.producto}: la orden no se puede costear.` })] };
    }
    const materialReal = redondear(consumos.reduce((s, c) => s + c.cantidad * c.costo, 0));
    const materialEstandar = redondear([...estandar.materiales.values()].reduce((s, m) => s + m.cantidadPorUnidad * m.costoEstandar, 0) * orden.buenas);
    const manoDeObraEstandar = redondear(estandar.horasPorUnidad * estandar.tarifaHora * orden.buenas);
    // Sin horas registradas no hay ahorro de mano de obra: se toma el estándar y se avisa.
    const horasSinRegistrar = orden.horas === 0 && manoDeObraEstandar > 0;
    const manoDeObraReal = horasSinRegistrar ? manoDeObraEstandar : redondear(orden.horas * estandar.tarifaHora);
    const costoReal = redondear(materialReal + manoDeObraReal);
    const costoEstandar = redondear(materialEstandar + manoDeObraEstandar);
    const hallazgos = [...revisarMateriales(orden, consumos, estandar, opciones)];
    const fabricadas = orden.buenas + orden.rechazadas;
    const horasEstandar = estandar.horasPorUnidad * fabricadas;
    if (horasEstandar > 0 && (orden.horas - horasEstandar) / horasEstandar * 100 > opciones.toleranciaHorasPct) {
      hallazgos.push(crearHallazgo('HORAS_EXCEDIDAS', 'media', orden, {
        monto: redondear((orden.horas - horasEstandar) * estandar.tarifaHora),
        detalle: `${orden.horas} h contra ${redondear(horasEstandar)} h de estándar para ${fabricadas} fabricadas.`,
      }));
    }
    if (base.mermaPct > opciones.mermaMaximaPct) {
      hallazgos.push(crearHallazgo('MERMA_ALTA', 'alta', orden, {
        monto: redondear(orden.rechazadas * (costoEstandar / Math.max(orden.buenas, 1))),
        detalle: `${orden.rechazadas} rechazadas de ${orden.buenas + orden.rechazadas} (${base.mermaPct.toFixed(1)} %).`,
      }));
    } else if (orden.planificadas > 0 && base.rendimientoPct < opciones.rendimientoMinimoPct) {
      hallazgos.push(crearHallazgo('RENDIMIENTO_BAJO', 'media', orden, {
        detalle: `${orden.buenas} buenas de ${orden.planificadas} planificadas (${base.rendimientoPct.toFixed(1)} %).`,
      }));
    }
    if (horasSinRegistrar) {
      hallazgos.push(crearHallazgo('HORAS_SIN_REGISTRAR', 'media', orden, {
        detalle: 'Sin horas reales: la mano de obra se tomó al estándar y no cuenta como ahorro.',
      }));
    }
    if (consumos.length === 0) {
      hallazgos.push(crearHallazgo('OP_SIN_CONSUMOS', 'media', orden, {
        detalle: 'Sin consumos registrados: el costo real solo tiene mano de obra y su variación no entra en el total.',
      }));
    }
    const variacion = redondear(costoReal - costoEstandar);
    const costoUnitarioReal = orden.buenas > 0 ? redondear(costoReal / orden.buenas) : null;
    const costoUnitarioEstandar = orden.buenas > 0 ? redondear(costoEstandar / orden.buenas) : null;
    if (consumos.length > 0 && costoUnitarioReal !== null && costoUnitarioReal - costoUnitarioEstandar > opciones.toleranciaSoles / Math.max(orden.buenas, 1)) {
      hallazgos.push(crearHallazgo('COSTO_UNITARIO_SUPERIOR', 'alta', orden, {
        monto: variacion, detalle: `Costo unitario real ${costoUnitarioReal.toFixed(2)} contra ${costoUnitarioEstandar.toFixed(2)} de estándar; sobrecosto de ${variacion.toFixed(2)} en la orden.`,
      }));
    }
    return {
      orden: {
        ...base,
        materialReal, manoDeObraReal, materialEstandar, manoDeObraEstandar, costoReal, costoEstandar, variacion,
        variacionMaterial: redondear(materialReal - materialEstandar),
        variacionManoDeObra: redondear(manoDeObraReal - manoDeObraEstandar),
        costoUnitarioReal, costoUnitarioEstandar,
      },
      hallazgos,
    };
  }

  /* ---------- Agregados ---------- */

  function resumirProductos(ordenes) {
    const grupos = new Map();
    ordenes.forEach((o) => {
      const previo = grupos.get(o.producto) || { producto: o.producto, ordenes: 0, planificadas: 0, buenas: 0, rechazadas: 0, costoEstandar: 0, costoReal: 0, variacion: 0, conEstandar: o.tieneEstandar };
      grupos.set(o.producto, {
        ...previo,
        ordenes: previo.ordenes + 1,
        planificadas: previo.planificadas + o.planificadas,
        buenas: previo.buenas + o.buenas,
        rechazadas: previo.rechazadas + o.rechazadas,
        costoEstandar: redondear(previo.costoEstandar + (o.costoEstandar || 0)),
        costoReal: redondear(previo.costoReal + (o.costoReal || 0)),
        variacion: redondear(previo.variacion + (o.variacion || 0)),
      });
    });
    return [...grupos.values()]
      .map((p) => ({ ...p, mermaPct: porcentaje(p.rechazadas, p.buenas + p.rechazadas), variacionPct: porcentaje(p.variacion, p.costoEstandar) }))
      .sort((a, b) => b.variacion - a.variacion);
  }

  /* ---------- Entrada principal ---------- */

  /**
   * @param {{ ordenes: object, consumos: object, estandar: object, hojas?: object }} libro Lo que devolvió lectura.leerLibro.
   * @param {object} [opcionesDadas] Ver OPCIONES_POR_DEFECTO.
   * @returns {{ hallazgos: object[], porOrden: object[], porProducto: object[], resumen: object, avisos: string[] }}
   */
  function costear(libro, opcionesDadas = {}) {
    const opciones = { ...OPCIONES_POR_DEFECTO, ...opcionesDadas };
    const { porProducto: estandarPorProducto, avisos: avisosDeEstandar } = indexarEstandar(libro.estandar.registros);
    const { ordenes: ordenesFusionadas, avisos: avisosDeOrdenes } = fusionarOrdenes(libro.ordenes.registros);
    const consumosPorOp = indexarConsumos(libro.consumos.registros);
    const costeadas = ordenesFusionadas.map((o) => costearOrden(o, consumosPorOp.get(claveOp(o)) || [], estandarPorProducto.get(o.producto) || null, opciones));
    const porOrden = costeadas.map((c) => c.orden);
    const hallazgos = costeadas.flatMap((c) => c.hallazgos);
    const conEstandar = porOrden.filter((o) => o.tieneEstandar);
    const conConsumos = conEstandar.filter((o) => o.consumos > 0);
    const opsConocidas = new Set(ordenesFusionadas.map(claveOp));
    const consumosHuerfanos = libro.consumos.registros.filter((c) => !opsConocidas.has(claveOp(c)));
    const mayoriaHuerfana = libro.consumos.registros.length > 0 && consumosHuerfanos.length * 2 > libro.consumos.registros.length;
    const porTipo = hallazgos.reduce((c, h) => ({ ...c, [h.tipo]: (c[h.tipo] || 0) + 1 }), {});
    const avisos = [
      ...libro.ordenes.filasInvalidas.map((f) => `Fila ${f.fila} de órdenes descartada: ${f.motivo}.`),
      ...libro.consumos.filasInvalidas.map((f) => `Fila ${f.fila} de consumos descartada: ${f.motivo}.`),
      ...libro.estandar.filasInvalidas.map((f) => `Fila ${f.fila} de estándar descartada: ${f.motivo}.`),
      ...avisosDeOrdenes,
      ...avisosDeEstandar,
      ...(mayoriaHuerfana
        ? [`La mayoría de los consumos (${consumosHuerfanos.length} de ${libro.consumos.registros.length}) apuntan a órdenes que no están en la hoja de órdenes: revise que los códigos de OP coincidan entre hojas. El sobrecosto mostrado no es confiable.`]
        : consumosHuerfanos.length ? [`${consumosHuerfanos.length} filas de consumos apuntan a órdenes que no están en la hoja de órdenes y no se costearon.`] : []),
    ];
    return {
      hallazgos,
      porOrden,
      porProducto: resumirProductos(porOrden),
      resumen: {
        ordenes: porOrden.length,
        ordenesCosteadas: conEstandar.length,
        ordenesSinConsumos: conEstandar.length - conConsumos.length,
        buenas: porOrden.reduce((s, o) => s + o.buenas, 0),
        rechazadas: porOrden.reduce((s, o) => s + o.rechazadas, 0),
        // Mismo conjunto que el sobrecosto (órdenes con consumos), para que las tres cifras cuadren entre sí.
        costoEstandar: redondear(conConsumos.reduce((s, o) => s + o.costoEstandar, 0)),
        costoReal: redondear(conConsumos.reduce((s, o) => s + o.costoReal, 0)),
        // Una orden sin consumos registrados no entra: su variación negativa es falta de registro, no ahorro.
        sobrecostoTotal: redondear(conConsumos.reduce((s, o) => s + o.variacion, 0)),
        sobrecostoConTodas: redondear(conEstandar.reduce((s, o) => s + o.variacion, 0)),
        variacionMaterial: redondear(conConsumos.reduce((s, o) => s + o.variacionMaterial, 0)),
        variacionManoDeObra: redondear(conConsumos.reduce((s, o) => s + o.variacionManoDeObra, 0)),
        mermaPct: porcentaje(porOrden.reduce((s, o) => s + o.rechazadas, 0), porOrden.reduce((s, o) => s + o.buenas + o.rechazadas, 0)),
        porTipo,
        filasDescartadas: libro.ordenes.filasInvalidas.length + libro.consumos.filasInvalidas.length + libro.estandar.filasInvalidas.length,
      },
      avisos,
    };
  }

  /* ---------- CSV ---------- */

  const COLUMNAS_CSV = Object.freeze(['tipo', 'severidad', 'op', 'producto', 'material', 'monto', 'detalle', 'fila']);

  function celdaCsv(valor) {
    const texto = valor === null || valor === undefined ? '' : String(valor);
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

  return { ETIQUETAS, OPCIONES_POR_DEFECTO, COLUMNAS_CSV, costear, hallazgosACsv };
});
