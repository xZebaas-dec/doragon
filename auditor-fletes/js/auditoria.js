/* Reglas de auditoría: cruza facturas de flete contra tarifario, despachos y detracción. */
(function (raiz, fabrica) {
  'use strict';
  if (typeof module === 'object' && module.exports) {
    module.exports = fabrica(require('./lectura.js'));
  } else {
    raiz.AuditorFletes = raiz.AuditorFletes || {};
    raiz.AuditorFletes.auditoria = fabrica(raiz.AuditorFletes.lectura);
  }
})(typeof self !== 'undefined' ? self : this, function (lectura) {
  'use strict';
  const { normalizarTexto } = lectura;

  const TIPOS = Object.freeze({
    SOBRECOBRO: 'SOBRECOBRO',
    GUIA_DUPLICADA: 'GUIA_DUPLICADA',
    SIN_TARIFA: 'SIN_TARIFA',
    GUIA_NO_ENCONTRADA: 'GUIA_NO_ENCONTRADA',
    PESO_DIFERENTE: 'PESO_DIFERENTE',
    IGV_INCORRECTO: 'IGV_INCORRECTO',
    TOTAL_INCORRECTO: 'TOTAL_INCORRECTO',
    DETRACCION_FALTANTE: 'DETRACCION_FALTANTE',
    DETRACCION_INSUFICIENTE: 'DETRACCION_INSUFICIENTE',
    COBRO_MENOR: 'COBRO_MENOR',
  });

  const ETIQUETAS = Object.freeze({
    SOBRECOBRO: 'Sobrecobro contra tarifario',
    GUIA_DUPLICADA: 'Guía facturada más de una vez',
    SIN_TARIFA: 'Ruta sin tarifa pactada',
    GUIA_NO_ENCONTRADA: 'Guía que no figura en despachos',
    PESO_DIFERENTE: 'Peso facturado mayor al despachado',
    IGV_INCORRECTO: 'IGV distinto al 18%',
    TOTAL_INCORRECTO: 'Total que no cuadra',
    DETRACCION_FALTANTE: 'Detracción sin depósito',
    DETRACCION_INSUFICIENTE: 'Detracción menor a la esperada',
    COBRO_MENOR: 'Cobro menor al tarifario',
  });

  /** Valores por defecto; la interfaz permite cambiarlos. Tasas vigentes a noviembre de 2026. */
  const OPCIONES_POR_DEFECTO = Object.freeze({
    toleranciaSoles: 1,
    toleranciaPesoPct: 2,
    toleranciaCentimos: 0.05,
    tasaIgv: 0.18,
    tasaDetraccion: 0.04,
    minimoDetraccion: 400,
  });

  function redondear2(numero) {
    return Math.round((numero + Number.EPSILON) * 100) / 100;
  }

  function claveDeTarifa(registro) {
    return [registro.origen, registro.destino, registro.tipo_unidad].map(normalizarTexto).join('|');
  }

  function indexarTarifario(tarifario) {
    const indice = new Map();
    const avisos = [];
    tarifario.forEach((tarifa) => {
      const clave = claveDeTarifa(tarifa);
      if (indice.has(clave)) {
        avisos.push(`El tarifario repite la ruta ${clave.replace(/\|/g, ' / ')}; se usó la primera tarifa.`);
      } else {
        indice.set(clave, tarifa);
      }
    });
    return { indice, avisos };
  }

  /** "EG01 - 123" y "eg01-123" son la misma guía. */
  function claveDeGuia(numeroDeGuia) {
    return normalizarTexto(numeroDeGuia).replace(/\s+/g, '');
  }

  function indexarDespachos(despachos) {
    const indice = new Map();
    const avisos = [];
    despachos.forEach((despacho) => {
      const clave = claveDeGuia(despacho.n_guia);
      if (indice.has(clave)) {
        avisos.push(`Los despachos repiten la guía ${despacho.n_guia}; se usó la primera fila.`);
      } else {
        indice.set(clave, despacho);
      }
    });
    return { indice, avisos };
  }

  function crearHallazgo(tipo, severidad, factura, datos) {
    return {
      tipo,
      severidad,
      fila: factura.fila,
      n_factura: factura.n_factura,
      fecha: factura.fecha,
      ruc: factura.ruc,
      transportista: factura.transportista,
      n_guia: factura.n_guia,
      ruta: `${normalizarTexto(factura.origen)} - ${normalizarTexto(factura.destino)}`,
      unidad: 'S/',
      esperado: null,
      facturado: null,
      diferencia: 0,
      ...datos,
    };
  }

  function revisarTarifa(factura, tarifa, despacho, opciones) {
    if (!tarifa) {
      return [crearHallazgo(TIPOS.SIN_TARIFA, 'media', factura, {
        detalle: `No hay tarifa pactada para ${normalizarTexto(factura.tipo_unidad)} en esta ruta.`,
        facturado: factura.importe,
      })];
    }
    const peso = despacho ? despacho.peso_tn : factura.peso_tn;
    const esperado = redondear2(tarifa.modalidad === 'TONELADA' ? tarifa.tarifa * peso : tarifa.tarifa);
    const diferencia = redondear2(factura.importe - esperado);
    const base = tarifa.modalidad === 'TONELADA' ? `${tarifa.tarifa} por tonelada × ${peso} t` : 'tarifa por viaje';
    if (diferencia > opciones.toleranciaSoles) {
      return [crearHallazgo(TIPOS.SOBRECOBRO, 'alta', factura, {
        detalle: `Facturó S/ ${factura.importe.toFixed(2)} y lo pactado es S/ ${esperado.toFixed(2)} (${base}).`,
        esperado, facturado: factura.importe, diferencia,
      })];
    }
    if (-diferencia > opciones.toleranciaSoles) {
      return [crearHallazgo(TIPOS.COBRO_MENOR, 'info', factura, {
        detalle: `Facturó S/ ${(-diferencia).toFixed(2)} menos que lo pactado (${base}). Solo informativo.`,
        esperado, facturado: factura.importe,
      })];
    }
    return [];
  }

  function revisarDespacho(factura, despacho, hayDespachos, opciones) {
    if (!hayDespachos) return [];
    if (!despacho) {
      return [crearHallazgo(TIPOS.GUIA_NO_ENCONTRADA, 'media', factura, {
        detalle: 'La guía facturada no figura en el registro de despachos.',
        facturado: factura.importe,
      })];
    }
    const exceso = factura.peso_tn - despacho.peso_tn;
    const limite = (despacho.peso_tn * opciones.toleranciaPesoPct) / 100;
    if (exceso <= limite) return [];
    return [crearHallazgo(TIPOS.PESO_DIFERENTE, 'media', factura, {
      detalle: `Facturó ${factura.peso_tn} t y se despacharon ${despacho.peso_tn} t.`,
      unidad: 't', esperado: despacho.peso_tn, facturado: factura.peso_tn,
    })];
  }

  function revisarImpuestos(factura, opciones) {
    const hallazgos = [];
    const igvEsperado = redondear2(factura.importe * opciones.tasaIgv);
    if (Math.abs(factura.igv - igvEsperado) > opciones.toleranciaCentimos) {
      hallazgos.push(crearHallazgo(TIPOS.IGV_INCORRECTO, 'media', factura, {
        detalle: `El IGV debería ser S/ ${igvEsperado.toFixed(2)} y figura S/ ${factura.igv.toFixed(2)}.`,
        esperado: igvEsperado, facturado: factura.igv,
      }));
    }
    const totalEsperado = redondear2(factura.importe + factura.igv);
    if (Math.abs(factura.total - totalEsperado) > opciones.toleranciaCentimos) {
      hallazgos.push(crearHallazgo(TIPOS.TOTAL_INCORRECTO, 'media', factura, {
        detalle: `Importe más IGV suma S/ ${totalEsperado.toFixed(2)} y el total dice S/ ${factura.total.toFixed(2)}.`,
        esperado: totalEsperado, facturado: factura.total,
      }));
    }
    return hallazgos;
  }

  function revisarDetraccion(factura, opciones) {
    if (factura.detraccion === null || factura.detraccion === undefined) return [];
    if (factura.total <= opciones.minimoDetraccion) return [];
    const esperada = Math.round(factura.total * opciones.tasaDetraccion);
    if (factura.detraccion >= esperada - 0.5) return [];
    const sinDeposito = factura.detraccion <= 0;
    return [crearHallazgo(sinDeposito ? TIPOS.DETRACCION_FALTANTE : TIPOS.DETRACCION_INSUFICIENTE, 'alta', factura, {
      detalle: sinDeposito
        ? `Operación sujeta a detracción (S/ ${esperada}) sin depósito registrado.`
        : `Depósito de S/ ${factura.detraccion.toFixed(2)}; se esperaba S/ ${esperada}.`,
      esperado: esperada, facturado: factura.detraccion,
    })];
  }

  function auditarFactura(factura, contexto) {
    const { indiceTarifas, indiceDespachos, guiasVistas, opciones } = contexto;
    const guia = claveDeGuia(factura.n_guia);
    const despacho = indiceDespachos.get(guia);
    const impuestos = [...revisarImpuestos(factura, opciones), ...revisarDetraccion(factura, opciones)];
    const cobrosPrevios = guiasVistas.get(guia) || [];
    const delMismoTransportista = cobrosPrevios.find((cobro) => cobro.ruc === factura.ruc);
    if (delMismoTransportista) {
      const duplicada = crearHallazgo(TIPOS.GUIA_DUPLICADA, 'alta', factura, {
        detalle: `La guía ya fue cobrada en la factura ${delMismoTransportista.n_factura}.`,
        esperado: 0, facturado: factura.importe, diferencia: redondear2(factura.importe),
      });
      return [duplicada, ...impuestos];
    }
    // Otro RUC con el mismo número puede ser un tramo distinto o una coincidencia de serie: se avisa sin monto.
    const deOtroTransportista = cobrosPrevios.length === 0 ? [] : [crearHallazgo(TIPOS.GUIA_DUPLICADA, 'media', factura, {
      detalle: `Otro transportista ya cobró esta guía en la factura ${cobrosPrevios[0].n_factura}. Revise si es el mismo despacho.`,
      facturado: factura.importe,
    })];
    return [
      ...deOtroTransportista,
      ...revisarTarifa(factura, indiceTarifas.get(claveDeTarifa(factura)), despacho, opciones),
      ...revisarDespacho(factura, despacho, indiceDespachos.size > 0, opciones),
      ...impuestos,
    ];
  }

  function resumirPorTransportista(facturas, hallazgos) {
    const grupos = new Map();
    facturas.forEach((f) => {
      const previo = grupos.get(f.ruc) || { ruc: f.ruc, transportista: f.transportista, lineas: 0, facturado: 0, reclamable: 0, hallazgos: 0 };
      grupos.set(f.ruc, { ...previo, lineas: previo.lineas + 1, facturado: redondear2(previo.facturado + f.importe) });
    });
    hallazgos.forEach((h) => {
      const previo = grupos.get(h.ruc);
      grupos.set(h.ruc, { ...previo, hallazgos: previo.hallazgos + 1, reclamable: redondear2(previo.reclamable + h.diferencia) });
    });
    return [...grupos.values()].sort((a, b) => b.reclamable - a.reclamable || b.hallazgos - a.hallazgos);
  }

  function resumir(facturas, hallazgos) {
    const porTipo = hallazgos.reduce((conteo, h) => ({ ...conteo, [h.tipo]: (conteo[h.tipo] || 0) + 1 }), {});
    return {
      lineas: facturas.length,
      totalFacturado: redondear2(facturas.reduce((suma, f) => suma + f.importe, 0)),
      totalReclamable: redondear2(hallazgos.reduce((suma, h) => suma + h.diferencia, 0)),
      lineasConHallazgo: new Set(hallazgos.map((h) => h.fila)).size,
      porTipo,
      detraccionRevisada: facturas.some((f) => f.detraccion !== null && f.detraccion !== undefined),
    };
  }

  /**
   * Audita las facturas de flete. Los montos reclamables se expresan sin IGV.
   * @param {{ tarifario: object[], facturas: object[], despachos?: object[], opciones?: object }} entrada
   * @returns {{ hallazgos: object[], resumen: object, porTransportista: object[], avisos: string[] }}
   */
  function auditar(entrada) {
    const { tarifario, facturas, despachos = [], opciones: opcionesDelUsuario = {} } = entrada || {};
    if (!Array.isArray(tarifario) || tarifario.length === 0) throw new Error('Falta cargar el tarifario.');
    if (!Array.isArray(facturas) || facturas.length === 0) throw new Error('Falta cargar las facturas de flete.');
    const opciones = { ...OPCIONES_POR_DEFECTO, ...opcionesDelUsuario };
    const { indice: indiceTarifas, avisos: avisosDeTarifario } = indexarTarifario(tarifario);
    const { indice: indiceDespachos, avisos: avisosDeDespachos } = indexarDespachos(despachos);
    const avisos = [...avisosDeTarifario, ...avisosDeDespachos];
    const contexto = { indiceTarifas, indiceDespachos, guiasVistas: new Map(), opciones };

    const hallazgos = [];
    facturas.forEach((factura) => {
      hallazgos.push(...auditarFactura(factura, contexto));
      const guia = claveDeGuia(factura.n_guia);
      const cobrosPrevios = contexto.guiasVistas.get(guia) || [];
      contexto.guiasVistas.set(guia, [...cobrosPrevios, { ruc: factura.ruc, n_factura: factura.n_factura }]);
    });

    return {
      hallazgos,
      resumen: resumir(facturas, hallazgos),
      porTransportista: resumirPorTransportista(facturas, hallazgos),
      avisos,
    };
  }

  const COLUMNAS_CSV = ['tipo', 'n_factura', 'fecha', 'ruc', 'transportista', 'n_guia', 'ruta', 'detalle', 'unidad', 'esperado', 'facturado', 'diferencia'];
  const COLUMNAS_NUMERICAS = new Set(['esperado', 'facturado', 'diferencia']);

  function celdaCsv(columna, valor) {
    if (COLUMNAS_NUMERICAS.has(columna)) return typeof valor === 'number' ? valor.toFixed(2) : '';
    const texto = valor === null || valor === undefined ? '' : String(valor);
    // Un texto que empieza con = + - @ se ejecutaría como fórmula al abrir el CSV en Excel.
    const seguro = /^[=+\-@\t\r]/.test(texto) ? `'${texto}` : texto;
    return /[";\r\n]/.test(seguro) ? `"${seguro.replace(/"/g, '""')}"` : seguro;
  }

  /**
   * Hallazgos como CSV con punto y coma, listo para abrir en Excel.
   * @param {object[]} hallazgos
   * @returns {string}
   */
  function hallazgosACsv(hallazgos) {
    const filas = hallazgos.map((h) => COLUMNAS_CSV.map((columna) => celdaCsv(columna, h[columna])).join(';'));
    return [COLUMNAS_CSV.join(';'), ...filas].join('\r\n') + '\r\n';
  }

  return { TIPOS, ETIQUETAS, OPCIONES_POR_DEFECTO, COLUMNAS_CSV, auditar, hallazgosACsv };
});
