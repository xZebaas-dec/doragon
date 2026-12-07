/* Lectura del Excel de facturas y cobros: hojas, alias de columnas, fechas, RUC y comprobantes. */
(function (raiz, fabrica) {
  'use strict';
  if (typeof module === 'object' && module.exports) {
    module.exports = fabrica();
  } else {
    raiz.CobranzasVencidas = raiz.CobranzasVencidas || {};
    raiz.CobranzasVencidas.lectura = fabrica();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  class ErrorDeLectura extends Error {
    constructor(mensaje) {
      super(mensaje);
      this.name = 'ErrorDeLectura';
    }
  }

  const LARGO_DE_NUMERO_DE_COMPROBANTE = 8;
  const SERIAL_EXCEL_MINIMO = 20000; // 1954; un número menor no es una fecha de facturación
  const SERIAL_EXCEL_MAXIMO = 80000; // 2119
  const DIAS_ENTRE_1900_Y_1970 = 25569;
  const MS_POR_DIA = 86400000;
  const FACTORES_RUC = Object.freeze([5, 4, 3, 2, 7, 6, 5, 4, 3, 2]);

  /** Hojas que se reconocen por nombre; si no coincide ninguna, la primera hoja es FACTURAS. */
  const NOMBRES_DE_HOJA = Object.freeze({
    facturas: /FACTUR|VENTA|CARTERA|CUENTAS|CXC|POR COBRAR/,
    cobros: /COBRO|PAGO|CANCEL|ABONO/,
  });

  /** Columnas esperadas por hoja. `alias` son encabezados alternativos ya normalizados (ver claveDeEncabezado). */
  const ESQUEMAS = Object.freeze({
    facturas: [
      { nombre: 'ruc', tipo: 'texto', obligatorio: false, alias: ['n_ruc', 'nro_ruc', 'numero_ruc', 'ruc_cliente', 'ruc_dni', 'doc_identidad'] },
      { nombre: 'cliente', tipo: 'texto', obligatorio: true, alias: ['razon_social', 'nombre', 'nombre_cliente', 'razon_social_cliente'] },
      { nombre: 'comprobante', tipo: 'texto', obligatorio: true, alias: ['factura', 'n_factura', 'nro_factura', 'numero_factura', 'serie_numero', 'documento_n', 'n_comprobante', 'nro_comprobante', 'numero'] },
      { nombre: 'emision', tipo: 'fecha', obligatorio: true, alias: ['fecha', 'fecha_emision', 'fecha_factura', 'f_emision', 'emitido'] },
      { nombre: 'vencimiento', tipo: 'fecha', obligatorio: false, alias: ['vence', 'fecha_vencimiento', 'f_vencimiento', 'fecha_de_vencimiento', 'vcto'] },
      { nombre: 'dias_credito', tipo: 'numero', obligatorio: false, alias: ['plazo', 'dias', 'credito', 'plazo_dias', 'dias_de_credito', 'condicion'] },
      { nombre: 'total', tipo: 'numero', obligatorio: true, alias: ['importe', 'monto', 'importe_total', 'total_factura', 'valor', 'total_s'] },
      { nombre: 'vendedor', tipo: 'texto', obligatorio: false, alias: ['zona', 'ruta', 'ejecutivo', 'asesor', 'responsable'] },
    ],
    cobros: [
      { nombre: 'comprobante', tipo: 'texto', obligatorio: true, alias: ['factura', 'n_factura', 'nro_factura', 'numero_factura', 'serie_numero', 'documento', 'referencia', 'n_comprobante'] },
      { nombre: 'fecha', tipo: 'fecha', obligatorio: false, alias: ['fecha_pago', 'fecha_cobro', 'fecha_de_pago', 'pagado_el', 'f_pago'] },
      { nombre: 'monto', tipo: 'numero', obligatorio: true, alias: ['importe', 'pago', 'cobrado', 'abono', 'total', 'monto_pagado', 'importe_pagado'] },
    ],
  });

  /**
   * Mayúsculas, sin tildes y sin espacios sobrantes.
   * @param {unknown} valor
   * @returns {string}
   */
  function normalizarTexto(valor) {
    if (valor === null || valor === undefined) return '';
    return String(valor)
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .toUpperCase()
      .replace(/\s+/g, ' ')
      .trim();
  }

  /**
   * Convierte "1,250.50", "1.250,50", "S/ 4,200" o 320 en número. Devuelve NaN si no es un número.
   * Copiado de auditor-fletes/js/lectura.js para que cada micro app funcione sola.
   * @param {unknown} valor
   * @returns {number}
   */
  function parsearNumero(valor) {
    if (typeof valor === 'number') return valor;
    if (valor === null || valor === undefined) return NaN;
    const limpio = String(valor).replace(/S\/\.?/gi, '').replace(/\s/g, '');
    if (!/^-?[\d.,]+$/.test(limpio) || !/\d/.test(limpio)) return NaN;
    return Number(aFormatoDecimalConPunto(limpio));
  }

  function aFormatoDecimalConPunto(texto) {
    const ultimaComa = texto.lastIndexOf(',');
    const ultimoPunto = texto.lastIndexOf('.');
    if (ultimaComa !== -1 && ultimoPunto !== -1) {
      return ultimaComa > ultimoPunto ? texto.replace(/\./g, '').replace(',', '.') : texto.replace(/,/g, '');
    }
    if (ultimaComa !== -1) {
      const esSeparadorDeMiles = /^-?\d{1,3}(,\d{3})+$/.test(texto);
      return esSeparadorDeMiles ? texto.replace(/,/g, '') : texto.replace(',', '.');
    }
    return texto;
  }

  /**
   * Fecha desde una celda: Date, número de serie de Excel o texto dd/mm/aaaa, dd-mm-aa o aaaa-mm-dd.
   * @param {unknown} valor
   * @returns {Date|null} Fecha local a medianoche, o null si no se reconoce.
   */
  function parsearFecha(valor) {
    if (valor instanceof Date) {
      return Number.isNaN(valor.getTime()) ? null : new Date(valor.getFullYear(), valor.getMonth(), valor.getDate());
    }
    if (typeof valor === 'number' && valor > SERIAL_EXCEL_MINIMO && valor < SERIAL_EXCEL_MAXIMO) {
      const utc = new Date(Math.round((valor - DIAS_ENTRE_1900_Y_1970) * MS_POR_DIA));
      return new Date(utc.getUTCFullYear(), utc.getUTCMonth(), utc.getUTCDate());
    }
    const texto = String(valor === null || valor === undefined ? '' : valor).trim();
    const latino = texto.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2}|\d{4})$/);
    if (latino) {
      const anio = Number(latino[3]);
      return fechaValida(anio < 100 ? 2000 + anio : anio, Number(latino[2]), Number(latino[1]));
    }
    const iso = texto.match(/^(\d{4})-(\d{2})-(\d{2})/);
    return iso ? fechaValida(Number(iso[1]), Number(iso[2]), Number(iso[3])) : null;
  }

  /** "31/02" o "12/31" no se desplazan a otro mes: se rechazan. */
  function fechaValida(anio, mes, dia) {
    const fecha = new Date(anio, mes - 1, dia);
    const coincide = fecha.getFullYear() === anio && fecha.getMonth() === mes - 1 && fecha.getDate() === dia;
    return coincide ? fecha : null;
  }

  /**
   * Solo un valor de 11 dígitos es un RUC a validar. Un DNI (8 dígitos) o una celda vacía no se juzgan.
   * @param {unknown} valor
   * @returns {boolean}
   */
  function esRucCandidato(valor) {
    return /^\d{11}$/.test(String(valor === null || valor === undefined ? '' : valor).trim());
  }

  /**
   * Dígito verificador del RUC (módulo 11 de SUNAT). Copiado de doragon/cotizador.html.
   * @param {unknown} valor Texto o número; Excel suele guardar el RUC como número.
   * @returns {boolean}
   */
  function validarRuc(valor) {
    const ruc = String(valor === null || valor === undefined ? '' : valor).trim();
    if (!/^\d{11}$/.test(ruc)) return false;
    const suma = FACTORES_RUC.reduce((total, factor, i) => total + factor * Number(ruc[i]), 0);
    return (11 - (suma % 11)) % 10 === Number(ruc[10]);
  }

  /**
   * "F001-123", "f001 - 0000123" y "F001-00000123" son el mismo comprobante.
   * @param {unknown} valor
   * @returns {string} "F001-00000123", o "" si está vacío.
   */
  function normalizarComprobante(valor) {
    const texto = normalizarTexto(valor).replace(/\s*[\s/_.\-]+\s*/g, '-').replace(/^-|-$/g, '');
    if (texto === '') return '';
    const partes = texto.match(/^([A-Z0-9]+)-(\d+)$/);
    if (!partes) return texto;
    return `${partes[1]}-${partes[2].padStart(LARGO_DE_NUMERO_DE_COMPROBANTE, '0')}`;
  }

  function claveDeEncabezado(valor) {
    return normalizarTexto(valor).toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
  }

  function ubicarColumnas(encabezados, esquema, nombreHoja) {
    const claves = encabezados.map(claveDeEncabezado);
    const posiciones = {};
    const faltantes = [];
    esquema.forEach((campo) => {
      const indice = claves.findIndex((clave) => clave === campo.nombre || campo.alias.includes(clave));
      posiciones[campo.nombre] = indice;
      if (indice === -1 && campo.obligatorio) faltantes.push(campo.nombre);
    });
    if (faltantes.length > 0) {
      const detalle = faltantes.map((nombre) => {
        const alias = esquema.find((c) => c.nombre === nombre).alias;
        return alias.length > 0 ? `${nombre} (también se acepta: ${alias.join(', ')})` : nombre;
      });
      throw new ErrorDeLectura(
        `A la hoja de ${nombreHoja} le faltan estas columnas: ${detalle.join('; ')}. ` +
          `En la primera fila se encontró: ${encabezados.map((e) => String(e).trim()).filter(Boolean).join(', ')}.`,
      );
    }
    return posiciones;
  }

  function leerCelda(campo, valorCrudo) {
    const texto = valorCrudo === null || valorCrudo === undefined ? '' : String(valorCrudo).trim();
    if (campo.tipo === 'texto') {
      if (campo.nombre === 'comprobante') return normalizarComprobante(texto) === '' ? { error: 'comprobante vacío' } : { valor: normalizarComprobante(texto) };
      return texto === '' && campo.obligatorio ? { error: `${campo.nombre} vacío` } : { valor: texto };
    }
    if (campo.tipo === 'fecha') {
      const fecha = parsearFecha(valorCrudo);
      if (fecha === null && texto !== '' && campo.obligatorio) return { error: `${campo.nombre} "${texto}" no es una fecha` };
      if (fecha === null && campo.obligatorio) return { error: `${campo.nombre} vacío` };
      return { valor: fecha };
    }
    if (texto === '' && !campo.obligatorio) return { valor: null };
    const numero = parsearNumero(valorCrudo);
    if (!Number.isNaN(numero)) return { valor: numero };
    // Una columna opcional con texto ("Contado", "Crédito 45 días") no invalida la factura: se toma el número si lo hay.
    if (!campo.obligatorio) {
      const dentro = texto.match(/\d+/);
      return { valor: dentro ? Number(dentro[0]) : null };
    }
    return { error: `${campo.nombre} "${texto}" no es un número válido` };
  }

  function leerFila(celdas, esquema, posiciones, numeroDeFila) {
    const registro = { fila: numeroDeFila };
    const errores = [];
    esquema.forEach((campo) => {
      const indice = posiciones[campo.nombre];
      if (indice === -1) {
        registro[campo.nombre] = campo.tipo === 'texto' ? '' : null;
        return;
      }
      const resultado = leerCelda(campo, celdas[indice]);
      if (resultado.error) errores.push(resultado.error);
      else registro[campo.nombre] = resultado.valor;
    });
    return errores.length > 0 ? { error: errores.join('; ') } : { registro };
  }

  /** Sin columna de vencimiento, se calcula con los días de crédito de la fila; sin ninguno, queda null. */
  function completarVencimiento(registro) {
    if (registro.vencimiento || !registro.emision || registro.dias_credito === null) return registro;
    const vencimiento = new Date(registro.emision.getTime());
    vencimiento.setDate(vencimiento.getDate() + registro.dias_credito);
    return { ...registro, vencimiento };
  }

  /**
   * Convierte la matriz de una hoja en registros validados.
   * @param {unknown[][]} matriz Primera fila con encabezados.
   * @param {'facturas'|'cobros'} tipoDeHoja
   * @returns {{ registros: object[], filasInvalidas: { fila: number, motivo: string }[] }}
   * @throws {ErrorDeLectura} Si faltan columnas obligatorias o no queda ninguna fila válida.
   */
  function filasARegistros(matriz, tipoDeHoja) {
    const esquema = ESQUEMAS[tipoDeHoja];
    if (!Array.isArray(matriz) || matriz.length === 0) throw new ErrorDeLectura(`La hoja de ${tipoDeHoja} está vacía.`);
    const posiciones = ubicarColumnas(matriz[0], esquema, tipoDeHoja);
    const registros = [];
    const filasInvalidas = [];
    matriz.slice(1).forEach((celdas, indice) => {
      const estaVacia = celdas.every((c) => c === null || c === undefined || String(c).trim() === '');
      if (estaVacia) return;
      const numeroDeFila = indice + 2;
      const resultado = leerFila(celdas, esquema, posiciones, numeroDeFila);
      if (resultado.error) filasInvalidas.push({ fila: numeroDeFila, motivo: resultado.error });
      else registros.push(tipoDeHoja === 'facturas' ? completarVencimiento(resultado.registro) : resultado.registro);
    });
    if (registros.length === 0) {
      const primero = filasInvalidas[0];
      throw new ErrorDeLectura(
        primero
          ? `No se pudo usar ninguna fila de ${tipoDeHoja}. Primer problema, en la fila ${primero.fila}: ${primero.motivo}.`
          : `La hoja de ${tipoDeHoja} no tiene filas de datos.`,
      );
    }
    return { registros, filasInvalidas };
  }

  /** .xlsx es un zip ("PK"); .xls es un documento OLE. */
  function esExcel(bytes) {
    const zip = bytes[0] === 0x50 && bytes[1] === 0x4b;
    const ole = bytes[0] === 0xd0 && bytes[1] === 0xcf && bytes[2] === 0x11 && bytes[3] === 0xe0;
    return zip || ole;
  }

  function abrirLibro(XLSX, bytes, archivo) {
    if (!esExcel(bytes)) {
      throw new ErrorDeLectura(`"${archivo}" no es un Excel (.xlsx o .xls). Ábralo en Excel y guárdelo como libro de Excel.`);
    }
    try {
      return XLSX.read(bytes, { type: 'array', cellDates: true });
    } catch (error) {
      throw new ErrorDeLectura(`No se pudo abrir "${archivo}": ${error.message}. Si tiene contraseña, quítesela y cárguelo de nuevo.`);
    }
  }

  function buscarHoja(libro, patron, excluida) {
    return libro.SheetNames.find((n) => n !== excluida && patron.test(normalizarTexto(n))) || null;
  }

  function matrizDe(XLSX, libro, nombre) {
    return XLSX.utils.sheet_to_json(libro.Sheets[nombre], { header: 1, raw: true, defval: '' });
  }

  /**
   * Lee el libro de cartera: una hoja de facturas (obligatoria) y una de cobros (opcional).
   * @param {object} XLSX Biblioteca SheetJS.
   * @param {ArrayBuffer|Uint8Array} contenido
   * @param {string} archivo Nombre del archivo, para los mensajes.
   * @returns {{ archivo: string, hojaFacturas: string, hojaCobros: string|null, facturas: object, cobros: object|null }}
   * @throws {ErrorDeLectura}
   */
  function leerLibro(XLSX, contenido, archivo) {
    const bytes = contenido instanceof Uint8Array ? contenido : new Uint8Array(contenido);
    const libro = abrirLibro(XLSX, bytes, archivo);
    // Cobros se busca primero: "COBROS DE VENTAS" también contiene VENTA y no debe tomarse como facturas.
    const hojaCobros = buscarHoja(libro, NOMBRES_DE_HOJA.cobros, null);
    const hojaFacturas = buscarHoja(libro, NOMBRES_DE_HOJA.facturas, hojaCobros) || libro.SheetNames.find((n) => n !== hojaCobros) || libro.SheetNames[0];
    return {
      archivo,
      hojaFacturas,
      hojaCobros,
      facturas: filasARegistros(matrizDe(XLSX, libro, hojaFacturas), 'facturas'),
      cobros: hojaCobros ? filasARegistros(matrizDe(XLSX, libro, hojaCobros), 'cobros') : null,
    };
  }

  return { ErrorDeLectura, ESQUEMAS, normalizarTexto, parsearNumero, parsearFecha, validarRuc, esRucCandidato, normalizarComprobante, filasARegistros, leerLibro };
});
