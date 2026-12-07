/* Lectura de libros Excel: hojas, encabezado, columnas clave y estado oculto de cada fila. */
(function (raiz, fabrica) {
  'use strict';
  if (typeof module === 'object' && module.exports) {
    module.exports = fabrica();
  } else {
    raiz.ValidadorConsolidados = raiz.ValidadorConsolidados || {};
    raiz.ValidadorConsolidados.lectura = fabrica();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  class ErrorDeLectura extends Error {
    constructor(mensaje) {
      super(mensaje);
      this.name = 'ErrorDeLectura';
    }
  }

  /** Filas de título que se revisan antes de dar la hoja por "no tabular". */
  const FILAS_PARA_BUSCAR_ENCABEZADO = 20;
  const MINIMO_DE_COLUMNAS_CON_NOMBRE = 2;

  // Los alias se comparan con el encabezado normalizado (ver claveDeColumna), en orden de preferencia.
  const ALIAS_MONTO = ['TOTAL OC', 'TOTAL ADIDAS', 'TOTAL FLETE', 'TOTAL FETE', 'VENTA', 'TOTAL', 'MONTO', 'IMPORTE', 'IMPORTE TOTAL', 'TOTAL A FACTURAR'];
  const ALIAS_FECHA = ['FECHA DE ENTREGA', 'FECHA', 'FECHA DE REPARTO', 'FECHA DE CARGA', 'FECHA DE SERVICIO', 'FECHA DE DESPACHO'];
  const ALIAS_ID = ['PO', 'OC', 'N SERVICIO', 'N DE SERVICIO', 'GUIA', 'N GUIA', 'GUIA DE REMISION', 'DN', 'PEDIDO', 'N PEDIDO'];
  const PATRON_PERIODO = /^(MES|QUINCENA|PERIODO|SEMANA)( FUENTE)?$/;
  const MESES = Object.freeze(
    ['ENERO', 'FEBRERO', 'MARZO', 'ABRIL', 'MAYO', 'JUNIO', 'JULIO', 'AGOSTO', 'SE(P)?TIEMBRE', 'OCTUBRE', 'NOVIEMBRE', 'DICIEMBRE']
      .map((nombre) => new RegExp(`(^|[^A-Z])${nombre}([^A-Z]|$)`)),
  );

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

  /** "N° Servicio" → "N SERVICIO"; "Destino (Base)" → "DESTINO BASE". */
  function claveDeColumna(valor) {
    return normalizarTexto(valor).replace(/[^A-Z0-9]+/g, ' ').trim();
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
   * Reconoce la quincena en una celda o en un nombre de archivo: "1Q", "2C", "Primera quincena", "del 16 al 31".
   * @param {unknown} texto
   * @returns {'1Q'|'2Q'|null}
   */
  function quincenaDesdeTexto(texto) {
    const t = normalizarTexto(texto);
    if (t === '') return null;
    const corto = t.match(/(?:^|[^A-Z0-9])([12])\s?[QC](?![A-Z0-9])/);
    if (corto) return `${corto[1]}Q`;
    if (/PRIMERA QUINCENA|1RA QUINCENA|DEL 0?1 AL 15/.test(t)) return '1Q';
    if (/SEGUNDA QUINCENA|2DA QUINCENA|DEL 16 AL (28|29|30|31)/.test(t)) return '2Q';
    return null;
  }

  /**
   * Mes escrito con letras en una celda ("ABRIL") o en un nombre de archivo ("Consolidado - Abril 2026.xlsx").
   * @param {unknown} texto
   * @returns {number|null} De 1 a 12.
   */
  function mesDesdeTexto(texto) {
    const t = normalizarTexto(texto);
    const indice = MESES.findIndex((patron) => patron.test(t));
    return indice === -1 ? null : indice + 1;
  }

  /**
   * Año de cuatro cifras (20xx) suelto en un texto, como en "Consolidado - Abril 2026.xlsx".
   * @param {unknown} texto
   * @returns {number|null}
   */
  function anioDesdeTexto(texto) {
    const encontrado = String(texto || '').match(/(?:^|[^0-9])(20\d{2})(?![0-9])/);
    return encontrado ? Number(encontrado[1]) : null;
  }

  function esCeldaVacia(valor) {
    return valor === null || valor === undefined || (typeof valor === 'string' && valor.trim() === '');
  }

  function celdasConNombre(fila) {
    return (fila || []).filter((c) => typeof c === 'string' && /[A-Za-zÁÉÍÓÚÑáéíóúñ]/.test(c)).length;
  }

  /**
   * Índice (base 0) de la fila de encabezados: la que más celdas de texto tiene entre las primeras filas.
   * @param {unknown[][]} matriz
   * @returns {number} -1 si ninguna fila tiene al menos dos nombres de columna.
   */
  function ubicarEncabezado(matriz) {
    let mejor = -1;
    let mejorConteo = MINIMO_DE_COLUMNAS_CON_NOMBRE - 1;
    matriz.slice(0, FILAS_PARA_BUSCAR_ENCABEZADO).forEach((fila, indice) => {
      const conteo = celdasConNombre(fila);
      if (conteo > mejorConteo) {
        mejor = indice;
        mejorConteo = conteo;
      }
    });
    return mejor;
  }

  function buscarPorAlias(claves, alias) {
    for (const nombre of alias) {
      const indice = claves.indexOf(nombre);
      if (indice !== -1) return indice;
    }
    return -1;
  }

  /** Último recurso: la columna más a la derecha que empiece con TOTAL o mencione venta o flete. */
  function buscarMontoPorPatron(claves) {
    for (let i = claves.length - 1; i >= 0; i -= 1) {
      if (/^TOTAL\b|VENTA|FLETE|IMPORTE|MONTO/.test(claves[i]) && claves[i] !== 'TOTAL GENERAL') return i;
    }
    return -1;
  }

  /**
   * Ubica las columnas que usan las validaciones.
   * @param {unknown[]} encabezado
   * @returns {{ monto: number, fecha: number, id: number, quincena: number, mes: number, periodo: Set<number> }} -1 si no existe.
   */
  function detectarColumnas(encabezado) {
    const claves = encabezado.map(claveDeColumna);
    const montoPorAlias = buscarPorAlias(claves, ALIAS_MONTO);
    const fechaPorAlias = buscarPorAlias(claves, ALIAS_FECHA);
    return {
      monto: montoPorAlias !== -1 ? montoPorAlias : buscarMontoPorPatron(claves),
      fecha: fechaPorAlias !== -1 ? fechaPorAlias : claves.findIndex((c) => c.startsWith('FECHA')),
      id: buscarPorAlias(claves, ALIAS_ID),
      quincena: claves.indexOf('QUINCENA'),
      mes: claves.indexOf('MES'),
      periodo: new Set(claves.flatMap((c, i) => (PATRON_PERIODO.test(c) ? [i] : []))),
    };
  }

  function rangoDeFilas(referencia, XLSX) {
    if (!referencia) return null;
    const rango = XLSX.utils.decode_range(referencia);
    return { desde: rango.s.r + 1, hasta: rango.e.r + 1 };
  }

  function construirFilas(matriz, primeraFila, inicio, hojaExcel, filtro) {
    const propiedades = hojaExcel['!rows'] || [];
    return matriz.slice(inicio).map((celdas, i) => {
      const fila = primeraFila + inicio + i;
      const oculta = Boolean(propiedades[fila - 1] && propiedades[fila - 1].hidden);
      const porFiltro = oculta && filtro !== null && fila > filtro.desde && fila <= filtro.hasta;
      return { fila, celdas, oculta, porFiltro };
    });
  }

  function leerHoja(XLSX, hojaExcel, nombre, oculta, archivo) {
    const base = { archivo, nombre, oculta, autofiltro: null, filaEncabezado: null, encabezado: [], columnas: null, filas: [] };
    if (!hojaExcel || !hojaExcel['!ref']) return base;
    const autofiltro = hojaExcel['!autofilter'] ? hojaExcel['!autofilter'].ref : null;
    const matriz = XLSX.utils.sheet_to_json(hojaExcel, { header: 1, raw: true, defval: '', blankrows: true });
    const primeraFila = XLSX.utils.decode_range(hojaExcel['!ref']).s.r + 1;
    const indiceEncabezado = ubicarEncabezado(matriz);
    const filtro = rangoDeFilas(autofiltro, XLSX);
    if (indiceEncabezado === -1) {
      return { ...base, autofiltro, filas: construirFilas(matriz, primeraFila, 0, hojaExcel, filtro) };
    }
    const encabezado = matriz[indiceEncabezado].map((c) => (c instanceof Date ? '' : String(c).trim()));
    return {
      ...base,
      autofiltro,
      filaEncabezado: primeraFila + indiceEncabezado,
      encabezado,
      columnas: detectarColumnas(encabezado),
      filas: construirFilas(matriz, primeraFila, indiceEncabezado + 1, hojaExcel, filtro),
    };
  }

  /** .xlsx es un zip ("PK"); .xls es un documento OLE. Cualquier otra cosa no tiene filas ocultas que revisar. */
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
      return XLSX.read(bytes, { type: 'array', cellStyles: true, cellDates: true });
    } catch (error) {
      throw new ErrorDeLectura(`No se pudo abrir "${archivo}": ${error.message}. Si tiene contraseña, quítesela y cárguelo de nuevo.`);
    }
  }

  /**
   * Lee todas las hojas de un libro Excel.
   * @param {object} XLSX Biblioteca SheetJS.
   * @param {ArrayBuffer|Uint8Array} contenido
   * @param {string} archivo Nombre del archivo; también se busca ahí la quincena.
   * @returns {{ archivo: string, quincena: '1Q'|'2Q'|null, mes: number|null, anio: number|null, hojas: object[] }}
   * @throws {ErrorDeLectura}
   */
  function leerLibro(XLSX, contenido, archivo) {
    const bytes = contenido instanceof Uint8Array ? contenido : new Uint8Array(contenido);
    const libro = abrirLibro(XLSX, bytes, archivo);
    const visibilidad = (libro.Workbook && libro.Workbook.Sheets) || [];
    const hojas = libro.SheetNames.map((nombre, i) => {
      const oculta = Boolean(visibilidad[i] && visibilidad[i].Hidden);
      return leerHoja(XLSX, libro.Sheets[nombre], nombre, oculta, archivo);
    });
    return { archivo, quincena: quincenaDesdeTexto(archivo), mes: mesDesdeTexto(archivo), anio: anioDesdeTexto(archivo), hojas };
  }

  return {
    ErrorDeLectura,
    normalizarTexto,
    claveDeColumna,
    parsearNumero,
    quincenaDesdeTexto,
    mesDesdeTexto,
    anioDesdeTexto,
    esCeldaVacia,
    ubicarEncabezado,
    detectarColumnas,
    leerLibro,
  };
});
