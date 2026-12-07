/* Antigüedad de cuentas por cobrar: reglas puras sobre facturas y cobros, sin tocar el DOM. */
(function (raiz, fabrica) {
  'use strict';
  if (typeof module === 'object' && module.exports) {
    module.exports = fabrica(require('./lectura.js'));
  } else {
    raiz.CobranzasVencidas = raiz.CobranzasVencidas || {};
    raiz.CobranzasVencidas.antiguedad = fabrica(raiz.CobranzasVencidas.lectura);
  }
})(typeof self !== 'undefined' ? self : this, function (lectura) {
  'use strict';

  const ETIQUETAS = Object.freeze({
    VENCIDA_MAS_90: 'Vencida más de 90 días',
    VENCIDA_61_90: 'Vencida 61 a 90 días',
    VENCIDA_31_60: 'Vencida 31 a 60 días',
    VENCIDA_0_30: 'Vencida hasta 30 días',
    COMPROBANTE_DUPLICADO: 'Comprobante cargado dos veces',
    COMPROBANTE_CONFLICTO: 'Mismo comprobante, datos distintos',
    NOTA_DE_CREDITO: 'Total negativo (nota de crédito)',
    SOBREPAGO: 'Cobro mayor que la factura',
    PAGO_SIN_FACTURA: 'Cobro sin factura',
    RUC_INVALIDO: 'RUC inválido',
    CLIENTE_CONCENTRADO: 'Cliente concentra la cartera',
    SIN_VENCIMIENTO: 'Sin fecha de vencimiento',
  });

  const SEVERIDAD_POR_TRAMO = Object.freeze({ VENCIDA_0_30: 'baja', VENCIDA_31_60: 'media', VENCIDA_61_90: 'alta', VENCIDA_MAS_90: 'alta' });
  const TRAMOS = Object.freeze([
    { tipo: 'VENCIDA_0_30', hasta: 30, campo: 'tramo0a30' },
    { tipo: 'VENCIDA_31_60', hasta: 60, campo: 'tramo31a60' },
    { tipo: 'VENCIDA_61_90', hasta: 90, campo: 'tramo61a90' },
    { tipo: 'VENCIDA_MAS_90', hasta: Infinity, campo: 'tramoMas90' },
  ]);
  const OPCIONES_POR_DEFECTO = Object.freeze({
    fechaDeCorte: null, // null = hoy
    diasDeCreditoPorDefecto: 30,
    concentracionMaxima: 0.4, // un cliente con más del 40 % de la cartera vencida es un riesgo en sí mismo
    toleranciaCentimos: 0.5,
  });
  const MS_POR_DIA = 86400000;
  const soles = new Intl.NumberFormat('es-PE', { style: 'currency', currency: 'PEN' });

  function redondear(monto) {
    return Math.round(monto * 100) / 100;
  }

  function hoyAMedianoche() {
    const hoy = new Date();
    return new Date(hoy.getFullYear(), hoy.getMonth(), hoy.getDate());
  }

  /**
   * Días transcurridos entre el vencimiento y el corte; negativo si aún no vence.
   * @param {Date} vencimiento
   * @param {Date} corte
   * @returns {number}
   */
  function diasVencidos(vencimiento, corte) {
    return Math.round((corte.getTime() - vencimiento.getTime()) / MS_POR_DIA);
  }

  /**
   * @param {number} dias
   * @returns {'AL_DIA'|'VENCIDA_0_30'|'VENCIDA_31_60'|'VENCIDA_61_90'|'VENCIDA_MAS_90'}
   */
  function tramoDeAntiguedad(dias) {
    if (!Number.isFinite(dias) || dias <= 0) return 'AL_DIA';
    return TRAMOS.find((t) => dias <= t.hasta).tipo;
  }

  function crearHallazgo(tipo, severidad, factura, datos) {
    return {
      tipo, severidad,
      fila: factura ? factura.fila : null,
      ruc: factura ? factura.ruc : '',
      cliente: factura ? factura.cliente : '',
      comprobante: factura ? factura.comprobante : '',
      dias: null, monto: 0, detalle: '',
      ...datos,
    };
  }

  /* ---------- Preparación ---------- */

  function mismosDatos(a, b) {
    return a.total === b.total && lectura.normalizarTexto(a.cliente) === lectura.normalizarTexto(b.cliente) && a.ruc === b.ruc;
  }

  /**
   * Una factura cargada dos veces (mismos datos) se cuenta una sola y la copia queda como hallazgo.
   * Si el número se repite con otro total o cliente, no se descarta: puede ser otra deuda real, y se marca como conflicto.
   */
  function separarDuplicados(facturas) {
    const vistas = new Map();
    const unicas = [];
    const hallazgos = [];
    facturas.forEach((f) => {
      const original = vistas.get(f.comprobante);
      if (original && mismosDatos(original, f)) {
        hallazgos.push(crearHallazgo('COMPROBANTE_DUPLICADO', 'alta', f, {
          monto: f.total, detalle: `Ya estaba en la fila ${original.fila} con los mismos datos. Se cuenta una sola vez.`,
        }));
        return;
      }
      if (original) {
        hallazgos.push(crearHallazgo('COMPROBANTE_CONFLICTO', 'alta', f, {
          monto: f.total,
          detalle: `El mismo número está en la fila ${original.fila} con otro total o cliente. Se cuentan las dos; revise cuál es la correcta.`,
        }));
      } else {
        vistas.set(f.comprobante, f);
      }
      unicas.push(f);
    });
    return { unicas, hallazgos };
  }

  /** Al corte no existen las facturas emitidas después ni los cobros recibidos después. Un cobro sin fecha se aplica. */
  function recortarAlCorte(facturas, cobros, corte) {
    const vigentes = facturas.filter((f) => !f.emision || f.emision.getTime() <= corte.getTime());
    const aplicables = (cobros || []).filter((c) => !c.fecha || c.fecha.getTime() <= corte.getTime());
    return {
      facturas: vigentes,
      cobros: cobros ? aplicables : null,
      facturasPosteriores: facturas.length - vigentes.length,
      cobrosPosteriores: cobros ? cobros.length - aplicables.length : 0,
    };
  }

  /** Una nota de crédito (total negativo) baja la deuda del cliente: se aplica como cobro a sus facturas más antiguas. */
  function separarNotasDeCredito(facturas) {
    const notas = facturas.filter((f) => f.total < 0);
    const positivas = facturas.filter((f) => f.total >= 0);
    const hallazgos = notas.map((f) => crearHallazgo('NOTA_DE_CREDITO', 'baja', f, {
      monto: -f.total, detalle: `Total negativo de ${f.total.toFixed(2)}: se descontó de las facturas más antiguas del mismo cliente.`,
    }));
    return { positivas, notas, hallazgos };
  }

  function aplicarNotasDeCredito(facturas, notas) {
    if (notas.length === 0) return facturas;
    const saldoPorCliente = new Map();
    notas.forEach((n) => {
      const clave = claveDeCliente(n);
      saldoPorCliente.set(clave, (saldoPorCliente.get(clave) || 0) + -n.total);
    });
    const ordenadas = [...facturas].sort((a, b) => a.vencimiento.getTime() - b.vencimiento.getTime());
    const ajustadas = new Map();
    ordenadas.forEach((f) => {
      const clave = claveDeCliente(f);
      const credito = saldoPorCliente.get(clave) || 0;
      const aplicado = Math.min(credito, f.saldo);
      saldoPorCliente.set(clave, redondear(credito - aplicado));
      ajustadas.set(f, { ...f, saldo: redondear(f.saldo - aplicado), cobrado: redondear(f.cobrado + aplicado) });
    });
    return facturas.map((f) => ajustadas.get(f));
  }

  function completarVencimientos(facturas, opciones) {
    const avisos = [];
    const completas = facturas.map((f) => {
      if (f.vencimiento) return f;
      const vencimiento = new Date(f.emision.getTime());
      vencimiento.setDate(vencimiento.getDate() + opciones.diasDeCreditoPorDefecto);
      avisos.push(crearHallazgo('SIN_VENCIMIENTO', 'baja', f, {
        detalle: `Sin fecha de vencimiento: se asumieron ${opciones.diasDeCreditoPorDefecto} días desde la emisión.`,
      }));
      return { ...f, vencimiento, vencimientoAsumido: true };
    });
    return { facturas: completas, avisos };
  }

  function aplicarCobros(facturas, cobros, opciones) {
    const porComprobante = new Map(facturas.map((f) => [f.comprobante, 0]));
    const hallazgos = [];
    (cobros || []).forEach((c) => {
      if (!porComprobante.has(c.comprobante)) {
        hallazgos.push(crearHallazgo('PAGO_SIN_FACTURA', 'media', null, {
          fila: c.fila, comprobante: c.comprobante, monto: c.monto,
          detalle: 'El cobro no corresponde a ninguna factura cargada. Revise el número o agregue la factura.',
        }));
        return;
      }
      porComprobante.set(c.comprobante, porComprobante.get(c.comprobante) + c.monto);
    });
    const conSaldo = facturas.map((f) => {
      const cobrado = redondear(porComprobante.get(f.comprobante));
      const saldo = redondear(f.total - cobrado);
      if (saldo < -opciones.toleranciaCentimos) {
        hallazgos.push(crearHallazgo('SOBREPAGO', 'media', f, {
          monto: redondear(-saldo), detalle: `Se cobró ${cobrado.toFixed(2)} sobre una factura de ${f.total.toFixed(2)}.`,
        }));
      }
      return { ...f, cobrado, saldo: Math.max(saldo, 0) };
    });
    return { facturas: conSaldo, hallazgos };
  }

  function clasificar(facturas, corte) {
    return facturas.map((f) => {
      const dias = diasVencidos(f.vencimiento, corte);
      return { ...f, dias, tramo: tramoDeAntiguedad(dias) };
    });
  }

  /* ---------- Reglas ---------- */

  function revisarVencidas(facturas) {
    return facturas
      .filter((f) => f.tramo !== 'AL_DIA' && f.saldo > 0)
      .map((f) => crearHallazgo(f.tramo, SEVERIDAD_POR_TRAMO[f.tramo], f, {
        dias: f.dias, monto: f.saldo,
        detalle: `Venció el ${fechaCorta(f.vencimiento)}${f.vencimientoAsumido ? ' (plazo asumido)' : ''}; saldo ${f.saldo.toFixed(2)}` +
          (f.cobrado > 0 ? ` tras cobros por ${f.cobrado.toFixed(2)}.` : '.'),
      }));
  }

  /** Un RUC mal escrito se avisa una vez por cliente: es el mismo error en todas sus facturas. */
  function revisarRuc(facturas) {
    const vistos = new Set();
    return facturas.flatMap((f) => {
      if (!lectura.esRucCandidato(f.ruc) || lectura.validarRuc(f.ruc) || vistos.has(f.ruc)) return [];
      vistos.add(f.ruc);
      return [crearHallazgo('RUC_INVALIDO', 'media', f, {
        detalle: `El RUC ${f.ruc} no pasa el dígito verificador de SUNAT. Corríjalo antes de emitir o reclamar.`,
      })];
    });
  }

  function revisarConcentracion(porCliente, carteraVencida, opciones) {
    // Con un solo deudor la concentración es 100 % por definición: no es señal de nada.
    if (carteraVencida <= 0 || porCliente.filter((c) => c.vencido > 0).length < 2) return [];
    return porCliente
      .filter((c) => c.vencido / carteraVencida > opciones.concentracionMaxima)
      .map((c) => crearHallazgo('CLIENTE_CONCENTRADO', 'media', null, {
        ruc: c.ruc, cliente: c.cliente, monto: c.vencido,
        detalle: `Concentra el ${Math.round((c.vencido / carteraVencida) * 100)} % de la cartera vencida. Un solo impago pesa demasiado.`,
      }));
  }

  /* ---------- Agregados ---------- */

  function claveDeCliente(f) {
    return lectura.esRucCandidato(f.ruc) ? String(f.ruc).trim() : lectura.normalizarTexto(f.cliente);
  }

  function resumirClientes(facturas) {
    const grupos = new Map();
    facturas.forEach((f) => {
      const clave = claveDeCliente(f);
      const previo = grupos.get(clave) || {
        clave, ruc: f.ruc, cliente: f.cliente, vendedor: f.vendedor, facturas: 0, facturado: 0, cobrado: 0,
        alDia: 0, tramo0a30: 0, tramo31a60: 0, tramo61a90: 0, tramoMas90: 0, vencido: 0, diasMaximo: 0, comprobantesVencidos: [],
      };
      const campo = f.tramo === 'AL_DIA' ? 'alDia' : TRAMOS.find((t) => t.tipo === f.tramo).campo;
      const vencidaConSaldo = f.tramo !== 'AL_DIA' && f.saldo > 0;
      grupos.set(clave, {
        ...previo,
        facturas: previo.facturas + 1,
        facturado: redondear(previo.facturado + f.total),
        cobrado: redondear(previo.cobrado + f.cobrado),
        [campo]: redondear(previo[campo] + f.saldo),
        vencido: redondear(previo.vencido + (vencidaConSaldo ? f.saldo : 0)),
        diasMaximo: vencidaConSaldo ? Math.max(previo.diasMaximo, f.dias) : previo.diasMaximo,
        comprobantesVencidos: vencidaConSaldo ? [...previo.comprobantesVencidos, { comprobante: f.comprobante, saldo: f.saldo, dias: f.dias }] : previo.comprobantesVencidos,
      });
    });
    return [...grupos.values()].sort((a, b) => b.vencido - a.vencido || a.cliente.localeCompare(b.cliente));
  }

  /** A quién cobrar primero: suma de saldo × días de cada factura vencida. Una deuda vieja y grande sube al tope. */
  function priorizar(porCliente) {
    return porCliente
      .filter((c) => c.vencido > 0)
      .map((c) => ({ ...c, puntaje: Math.round(c.comprobantesVencidos.reduce((s, x) => s + x.saldo * x.dias, 0)) }))
      .sort((a, b) => b.puntaje - a.puntaje);
  }

  function fechaCorta(fecha) {
    const dd = String(fecha.getDate()).padStart(2, '0');
    const mm = String(fecha.getMonth() + 1).padStart(2, '0');
    return `${dd}/${mm}/${fecha.getFullYear()}`;
  }

  /**
   * Texto listo para pegar en un mensaje al cliente. Sin enlaces ni teléfonos: eso lo pone quien lo envía.
   * @param {object} cliente Fila de porCliente.
   * @param {{ empresa?: string }} [datos]
   * @returns {string}
   */
  function textoDeRecordatorio(cliente, datos = {}) {
    const empresa = datos.empresa || 'nuestra empresa';
    const lineas = cliente.comprobantesVencidos
      .slice()
      .sort((a, b) => b.dias - a.dias)
      .map((c) => `- ${c.comprobante}: ${soles.format(c.saldo)} (${c.dias} ${c.dias === 1 ? 'día' : 'días'} de vencida)`);
    return [
      `Estimados ${cliente.cliente}:`,
      '',
      `Les escribimos de ${empresa} para recordarles que tienen pendiente de pago:`,
      ...lineas,
      '',
      `Total pendiente: ${soles.format(cliente.vencido)}.`,
      'Si ya realizaron el pago, por favor envíennos el comprobante para actualizar su cuenta. Gracias.',
    ].join('\n');
  }

  /* ---------- Entrada principal ---------- */

  /**
   * @param {{ facturas: { registros: object[], filasInvalidas: object[] }, cobros: object|null }} libro Lo que devolvió lectura.leerLibro.
   * @param {{ fechaDeCorte?: Date, diasDeCreditoPorDefecto?: number, concentracionMaxima?: number }} [opcionesDadas]
   * @returns {{ hallazgos: object[], facturas: object[], porCliente: object[], prioridad: object[], resumen: object, avisos: string[] }}
   */
  function analizar(libro, opcionesDadas = {}) {
    const opciones = { ...OPCIONES_POR_DEFECTO, ...opcionesDadas };
    const corte = opciones.fechaDeCorte || hoyAMedianoche();
    const alCorte = recortarAlCorte(libro.facturas.registros, libro.cobros && libro.cobros.registros, corte);
    const { unicas, hallazgos: deDuplicados } = separarDuplicados(alCorte.facturas);
    const { positivas, notas, hallazgos: deNotas } = separarNotasDeCredito(unicas);
    const conVencimiento = completarVencimientos(positivas, opciones);
    const conCobros = aplicarCobros(conVencimiento.facturas, alCorte.cobros, opciones);
    const facturas = clasificar(aplicarNotasDeCredito(conCobros.facturas, notas), corte);
    const porCliente = resumirClientes(facturas);
    const carteraVencida = redondear(porCliente.reduce((s, c) => s + c.vencido, 0));
    const hallazgos = [
      ...revisarVencidas(facturas),
      ...deDuplicados,
      ...deNotas,
      ...conCobros.hallazgos,
      ...revisarRuc(facturas),
      ...revisarConcentracion(porCliente, carteraVencida, opciones),
      ...conVencimiento.avisos,
    ];
    const totalFacturado = redondear(facturas.reduce((s, f) => s + f.total, 0));
    const porTipo = hallazgos.reduce((c, h) => ({ ...c, [h.tipo]: (c[h.tipo] || 0) + 1 }), {});
    const avisos = [
      ...libro.facturas.filasInvalidas.map((f) => `Fila ${f.fila} de ${libro.hojaFacturas || 'facturas'} descartada: ${f.motivo}.`),
      ...((libro.cobros && libro.cobros.filasInvalidas) || []).map((f) => `Fila ${f.fila} de ${libro.hojaCobros || 'cobros'} descartada: ${f.motivo}.`),
    ];
    return {
      hallazgos,
      facturas,
      porCliente,
      prioridad: priorizar(porCliente),
      resumen: {
        fechaDeCorte: corte,
        clientes: porCliente.length,
        facturas: facturas.length,
        totalFacturado,
        cobrado: redondear(facturas.reduce((s, f) => s + f.cobrado, 0)),
        porCobrar: redondear(facturas.reduce((s, f) => s + f.saldo, 0)),
        carteraVencida,
        porcentajeVencido: totalFacturado > 0 ? redondear((carteraVencida / totalFacturado) * 100) : 0,
        porTramo: Object.fromEntries(TRAMOS.map((t) => [t.tipo, redondear(porCliente.reduce((s, c) => s + c[t.campo], 0))])),
        porTipo,
        hayCobros: Boolean(libro.cobros),
        facturasPosteriores: alCorte.facturasPosteriores,
        cobrosPosteriores: alCorte.cobrosPosteriores,
        filasDescartadas: libro.facturas.filasInvalidas.length + ((libro.cobros && libro.cobros.filasInvalidas.length) || 0),
      },
      avisos,
    };
  }

  /* ---------- CSV ---------- */

  const COLUMNAS_CSV = Object.freeze(['tipo', 'severidad', 'cliente', 'ruc', 'comprobante', 'dias', 'monto', 'detalle', 'fila']);

  /** Comillas cuando hace falta y apóstrofo ante =, +, -, @, tabulador o retorno para que Excel no lo ejecute como fórmula. */
  function celdaCsv(valor) {
    const texto = valor === null || valor === undefined ? '' : String(valor);
    const seguro = /^[=+\-@\t\r]/.test(texto) && typeof valor !== 'number' ? `'${texto}` : texto;
    return /[;"\r\n]/.test(seguro) ? `"${seguro.replace(/"/g, '""')}"` : seguro;
  }

  /**
   * @param {object[]} hallazgos
   * @returns {string} CSV separado por punto y coma, como lo abre Excel en Perú.
   */
  function hallazgosACsv(hallazgos) {
    const filas = hallazgos.map((h) => COLUMNAS_CSV.map((c) => celdaCsv(c === 'tipo' ? ETIQUETAS[h.tipo] : h[c])).join(';'));
    // "sep=;" le dice a Excel el separador, sea cual sea la configuración regional de Windows.
    return `sep=;\r\n${[COLUMNAS_CSV.join(';'), ...filas].join('\r\n')}\r\n`;
  }

  return { ETIQUETAS, TRAMOS, OPCIONES_POR_DEFECTO, COLUMNAS_CSV, diasVencidos, tramoDeAntiguedad, analizar, textoDeRecordatorio, hallazgosACsv, fechaCorta };
});
