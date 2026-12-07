/* Lectura del Excel de viajes: alias de columnas, fechas y montos. */
(function (raiz, fabrica) {
  'use strict';
  if (typeof module === 'object' && module.exports) {
    module.exports = fabrica();
  } else {
    raiz.LiquidadorViajes = raiz.LiquidadorViajes || {};
    raiz.LiquidadorViajes.lectura = fabrica();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  class ErrorDeLectura extends Error {
    constructor(mensaje) {
      super(mensaje);
      this.name = 'ErrorDeLectura';
    }
  }

  const SERIAL_EXCEL_MINIMO = 20000; // 1954
  const SERIAL_EXCEL_MAXIMO = 80000; // 2119
  const DIAS_ENTRE_1900_Y_1970 = 25569;
  const MS_POR_DIA = 86400000;

  /** Columnas esperadas. `alias` son encabezados alternativos ya normalizados (ver claveDeEncabezado). Los gastos ausentes valen 0. */
  const ESQUEMA = Object.freeze([
    { nombre: 'fecha', tipo: 'fecha', obligatorio: true, alias: ['fecha_viaje', 'fecha_salida', 'fecha_de_salida', 'dia', 'f_viaje'] },
    { nombre: 'placa', tipo: 'texto', obligatorio: true, alias: ['unidad', 'vehiculo', 'camion', 'tracto', 'n_placa', 'nro_placa', 'movil'] },
    { nombre: 'conductor', tipo: 'texto', obligatorio: false, alias: ['chofer', 'piloto', 'operador', 'nombre_conductor'] },
    { nombre: 'origen', tipo: 'texto', obligatorio: true, alias: ['desde', 'salida', 'punto_de_origen', 'ciudad_origen'] },
    { nombre: 'destino', tipo: 'texto', obligatorio: true, alias: ['hasta', 'llegada', 'punto_de_destino', 'ciudad_destino'] },
    { nombre: 'cliente', tipo: 'texto', obligatorio: false, alias: ['razon_social', 'empresa', 'generador', 'remitente'] },
    { nombre: 'guia', tipo: 'texto', obligatorio: false, alias: ['gr', 'guia_de_remision', 'guia_remision', 'n_guia', 'nro_guia', 'guia_transportista', 'grt', 'numero_guia'] },
    { nombre: 'flete', tipo: 'numero', obligatorio: false, alias: ['tarifa', 'flete_pactado', 'precio', 'valor_flete', 'flete_s', 'flete_sin_igv', 'monto_flete'] },
    { nombre: 'peajes', tipo: 'gasto', obligatorio: false, alias: ['peaje', 'pedagio'] },
    { nombre: 'combustible', tipo: 'gasto', obligatorio: false, alias: ['gasolina', 'diesel', 'petroleo', 'combustible_s', 'gasto_combustible', 'costo_combustible'] },
    { nombre: 'viaticos', tipo: 'gasto', obligatorio: false, alias: ['viatico', 'alimentacion', 'viaticos_s', 'gasto_viaticos'] },
    { nombre: 'otros', tipo: 'gasto', obligatorio: false, alias: ['otros_gastos', 'extras', 'estiba', 'cochera', 'imprevistos', 'varios'] },
    { nombre: 'cobrado', tipo: 'numero', obligatorio: false, alias: ['pagado', 'monto_cobrado', 'importe_cobrado', 'total_cobrado', 'cobro'] },
    { nombre: 'detraccion', tipo: 'numero', obligatorio: false, alias: ['detraccion_depositada', 'deposito_detraccion', 'spot', 'detraccion_s', 'deposito_spot'] },
  ]);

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

  /** "31/02" o "12/31" no se desplazan a otro mes: se rechazan. */
  function fechaValida(anio, mes, dia) {
    const fecha = new Date(anio, mes - 1, dia);
    const coincide = fecha.getFullYear() === anio && fecha.getMonth() === mes - 1 && fecha.getDate() === dia;
    return coincide ? fecha : null;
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

  function claveDeEncabezado(valor) {
    return normalizarTexto(valor).toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
  }

  function ubicarColumnas(encabezados) {
    const claves = encabezados.map(claveDeEncabezado);
    const posiciones = {};
    const faltantes = [];
    ESQUEMA.forEach((campo) => {
      const indice = claves.findIndex((clave) => clave === campo.nombre || campo.alias.includes(clave));
      posiciones[campo.nombre] = indice;
      if (indice === -1 && campo.obligatorio) faltantes.push(campo.nombre);
    });
    if (faltantes.length > 0) {
      const detalle = faltantes.map((nombre) => {
        const alias = ESQUEMA.find((c) => c.nombre === nombre).alias;
        return alias.length > 0 ? `${nombre} (también se acepta: ${alias.join(', ')})` : nombre;
      });
      throw new ErrorDeLectura(
        `A la hoja de viajes le faltan estas columnas: ${detalle.join('; ')}. ` +
          `En la primera fila se encontró: ${encabezados.map((e) => String(e).trim()).filter(Boolean).join(', ')}.`,
      );
    }
    return posiciones;
  }

  function leerCelda(campo, valorCrudo) {
    const texto = valorCrudo === null || valorCrudo === undefined ? '' : String(valorCrudo).trim();
    if (campo.tipo === 'texto') {
      return texto === '' && campo.obligatorio ? { error: `${campo.nombre} vacío` } : { valor: texto };
    }
    if (campo.tipo === 'fecha') {
      const fecha = parsearFecha(valorCrudo);
      return fecha === null ? { error: texto === '' ? 'fecha vacía' : `fecha "${texto}" no se reconoce` } : { valor: fecha };
    }
    if (texto === '') return { valor: campo.tipo === 'gasto' ? 0 : null };
    const numero = parsearNumero(valorCrudo);
    if (!Number.isNaN(numero)) return { valor: numero };
    // "-", "N/A" o "pendiente" en un gasto o en cobrado no invalidan el viaje: valen vacío y se cuentan.
    if (!campo.obligatorio) return { valor: campo.tipo === 'gasto' ? 0 : null, ignorada: true };
    return { error: `${campo.nombre} "${texto}" no es un número válido` };
  }

  function leerFila(celdas, posiciones, numeroDeFila) {
    const registro = { fila: numeroDeFila };
    const errores = [];
    let ignoradas = 0;
    ESQUEMA.forEach((campo) => {
      const indice = posiciones[campo.nombre];
      if (indice === -1) {
        registro[campo.nombre] = campo.tipo === 'texto' ? '' : campo.tipo === 'gasto' ? 0 : null;
        return;
      }
      const resultado = leerCelda(campo, celdas[indice]);
      if (resultado.error) errores.push(resultado.error);
      else registro[campo.nombre] = resultado.valor;
      if (resultado.ignorada) ignoradas += 1;
    });
    return errores.length > 0 ? { error: errores.join('; ') } : { registro, ignoradas };
  }

  /**
   * Convierte la matriz de la hoja en viajes validados.
   * @param {unknown[][]} matriz Primera fila con encabezados.
   * @returns {{ registros: object[], filasInvalidas: { fila: number, motivo: string }[], celdasIgnoradas: number }}
   * @throws {ErrorDeLectura}
   */
  function filasARegistros(matriz) {
    if (!Array.isArray(matriz) || matriz.length === 0) throw new ErrorDeLectura('La hoja de viajes está vacía.');
    const posiciones = ubicarColumnas(matriz[0]);
    const registros = [];
    const filasInvalidas = [];
    let celdasIgnoradas = 0;
    matriz.slice(1).forEach((celdas, indice) => {
      const estaVacia = celdas.every((c) => c === null || c === undefined || String(c).trim() === '');
      if (estaVacia) return;
      const numeroDeFila = indice + 2;
      const resultado = leerFila(celdas, posiciones, numeroDeFila);
      if (resultado.error) filasInvalidas.push({ fila: numeroDeFila, motivo: resultado.error });
      else {
        registros.push(resultado.registro);
        celdasIgnoradas += resultado.ignoradas;
      }
    });
    if (registros.length === 0) {
      const primero = filasInvalidas[0];
      throw new ErrorDeLectura(primero
        ? `No se pudo usar ninguna fila. Primer problema, en la fila ${primero.fila}: ${primero.motivo}.`
        : 'La hoja de viajes no tiene filas de datos.');
    }
    return { registros, filasInvalidas, celdasIgnoradas };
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

  /**
   * Lee la hoja de viajes: la que se llame VIAJES (o parecido) o, si no, la primera.
   * @param {object} XLSX Biblioteca SheetJS.
   * @param {ArrayBuffer|Uint8Array} contenido
   * @param {string} archivo Nombre del archivo, para los mensajes.
   * @returns {{ archivo: string, hoja: string, viajes: { registros: object[], filasInvalidas: object[] } }}
   * @throws {ErrorDeLectura}
   */
  function leerLibro(XLSX, contenido, archivo) {
    const bytes = contenido instanceof Uint8Array ? contenido : new Uint8Array(contenido);
    const libro = abrirLibro(XLSX, bytes, archivo);
    const hoja = libro.SheetNames.find((n) => /VIAJE|RUTA|SERVICIO|FLETE|LIQUID/.test(normalizarTexto(n))) || libro.SheetNames[0];
    const matriz = XLSX.utils.sheet_to_json(libro.Sheets[hoja], { header: 1, raw: true, defval: '' });
    return { archivo, hoja, viajes: filasARegistros(matriz) };
  }

  return { ErrorDeLectura, ESQUEMA, normalizarTexto, parsearNumero, parsearFecha, filasARegistros, leerLibro };
});
