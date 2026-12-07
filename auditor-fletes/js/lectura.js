/* Lectura y validación de los archivos de entrada (CSV o matrices leídas de Excel). */
(function (raiz, fabrica) {
  'use strict';
  if (typeof module === 'object' && module.exports) {
    module.exports = fabrica();
  } else {
    raiz.AuditorFletes = raiz.AuditorFletes || {};
    raiz.AuditorFletes.lectura = fabrica();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  class ErrorDeLectura extends Error {
    constructor(mensaje) {
      super(mensaje);
      this.name = 'ErrorDeLectura';
    }
  }

  const NOMBRES_DE_ARCHIVO = Object.freeze({
    tarifario: 'tarifario',
    facturas: 'facturas de flete',
    despachos: 'despachos',
  });

  const CAMPOS_DE_DINERO = new Set(['tarifa', 'importe', 'total']);
  /** Un tráiler carga unas 30 t; un peso mayor a esto suele ser un separador decimal mal leído. */
  const PESO_MAXIMO_PLAUSIBLE_TN = 60;

  const MODALIDADES = Object.freeze({
    VIAJE: 'VIAJE',
    'POR VIAJE': 'VIAJE',
    TONELADA: 'TONELADA',
    'POR TONELADA': 'TONELADA',
    TN: 'TONELADA',
    TM: 'TONELADA',
  });

  /** Columnas esperadas por archivo. `alias` son encabezados alternativos ya normalizados. */
  const ESQUEMAS = Object.freeze({
    tarifario: [
      { nombre: 'origen', tipo: 'texto', obligatorio: true, alias: [] },
      { nombre: 'destino', tipo: 'texto', obligatorio: true, alias: [] },
      { nombre: 'tipo_unidad', tipo: 'texto', obligatorio: true, alias: ['tipo_de_unidad', 'unidad', 'vehiculo', 'tipo_vehiculo'] },
      { nombre: 'modalidad', tipo: 'modalidad', obligatorio: true, alias: ['tipo_tarifa', 'cobro_por'] },
      { nombre: 'tarifa', tipo: 'numero', obligatorio: true, alias: ['tarifa_s', 'tarifa_soles', 'precio', 'tarifa_sin_igv'] },
    ],
    facturas: [
      { nombre: 'n_factura', tipo: 'texto', obligatorio: true, alias: ['factura', 'nro_factura', 'numero_factura', 'comprobante'] },
      { nombre: 'fecha', tipo: 'texto', obligatorio: true, alias: ['fecha_emision', 'fecha_factura'] },
      { nombre: 'ruc', tipo: 'texto', obligatorio: true, alias: ['ruc_transportista', 'ruc_proveedor'] },
      { nombre: 'transportista', tipo: 'texto', obligatorio: true, alias: ['proveedor', 'razon_social'] },
      { nombre: 'n_guia', tipo: 'texto', obligatorio: true, alias: ['guia', 'nro_guia', 'numero_guia', 'guia_remision'] },
      { nombre: 'origen', tipo: 'texto', obligatorio: true, alias: [] },
      { nombre: 'destino', tipo: 'texto', obligatorio: true, alias: [] },
      { nombre: 'tipo_unidad', tipo: 'texto', obligatorio: true, alias: ['tipo_de_unidad', 'unidad', 'vehiculo', 'tipo_vehiculo'] },
      { nombre: 'peso_tn', tipo: 'numero', obligatorio: true, alias: ['peso', 'peso_tm', 'toneladas', 'peso_t'] },
      { nombre: 'importe', tipo: 'numero', obligatorio: true, alias: ['importe_sin_igv', 'valor_venta', 'subtotal', 'base_imponible'] },
      { nombre: 'igv', tipo: 'numero', obligatorio: true, alias: [] },
      { nombre: 'total', tipo: 'numero', obligatorio: true, alias: ['importe_total', 'total_factura'] },
      { nombre: 'detraccion', tipo: 'numero', obligatorio: false, alias: ['detraccion_depositada', 'deposito_detraccion'] },
    ],
    despachos: [
      { nombre: 'n_guia', tipo: 'texto', obligatorio: true, alias: ['guia', 'nro_guia', 'numero_guia', 'guia_remision'] },
      { nombre: 'fecha', tipo: 'texto', obligatorio: true, alias: ['fecha_despacho', 'fecha_emision'] },
      { nombre: 'origen', tipo: 'texto', obligatorio: true, alias: [] },
      { nombre: 'destino', tipo: 'texto', obligatorio: true, alias: [] },
      { nombre: 'peso_tn', tipo: 'numero', obligatorio: true, alias: ['peso', 'peso_tm', 'toneladas', 'peso_t'] },
    ],
  });

  /**
   * Mayúsculas, sin tildes y sin espacios sobrantes; sirve para comparar rutas y unidades.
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
      return ultimaComa > ultimoPunto
        ? texto.replace(/\./g, '').replace(',', '.')
        : texto.replace(/,/g, '');
    }
    if (ultimaComa !== -1) {
      const esSeparadorDeMiles = /^-?\d{1,3}(,\d{3})+$/.test(texto);
      return esSeparadorDeMiles ? texto.replace(/,/g, '') : texto.replace(',', '.');
    }
    return texto;
  }

  function detectarDelimitador(texto) {
    const finDeLinea = texto.search(/\r?\n/);
    const primeraLinea = (finDeLinea === -1 ? texto : texto.slice(0, finDeLinea)).replace(/"[^"]*"/g, '');
    const candidatos = [';', '\t', ','];
    const conteos = candidatos.map((c) => primeraLinea.split(c).length - 1);
    return candidatos[conteos.indexOf(Math.max(...conteos))];
  }

  /**
   * Convierte texto CSV en una matriz de celdas. Detecta coma, punto y coma o tabulador.
   * @param {string} textoCrudo
   * @returns {string[][]}
   */
  function parsearCsv(textoCrudo) {
    const texto = String(textoCrudo).replace(/^﻿/, '');
    const delimitador = detectarDelimitador(texto);
    const filas = [];
    let fila = [];
    let celda = '';
    let entreComillas = false;

    for (let i = 0; i < texto.length; i += 1) {
      const caracter = texto[i];
      if (entreComillas) {
        if (caracter === '"' && texto[i + 1] === '"') {
          celda += '"';
          i += 1;
        } else if (caracter === '"') {
          entreComillas = false;
        } else {
          celda += caracter;
        }
      } else if (caracter === '"' && celda === '') {
        entreComillas = true;
      } else if (caracter === delimitador) {
        fila.push(celda);
        celda = '';
      } else if (caracter === '\n' || caracter === '\r') {
        if (caracter === '\r' && texto[i + 1] === '\n') i += 1;
        fila.push(celda);
        filas.push(fila);
        fila = [];
        celda = '';
      } else {
        celda += caracter;
      }
    }
    if (entreComillas) {
      throw new ErrorDeLectura(
        `El archivo tiene una comilla (") que se abre en la fila ${filas.length + 1} y no se cierra. Corrija esa celda y cargue el archivo de nuevo.`,
      );
    }
    if (celda !== '' || fila.length > 0) {
      fila.push(celda);
      filas.push(fila);
    }
    return filas;
  }

  function claveDeEncabezado(valor) {
    return normalizarTexto(valor).toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
  }

  function ubicarColumnas(encabezados, esquema, nombreArchivo) {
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
        `Al archivo de ${nombreArchivo} le faltan estas columnas: ${detalle.join('; ')}. ` +
          `En la primera fila se encontró: ${encabezados.map((e) => String(e).trim()).filter(Boolean).join(', ')}. ` +
          'El peso debe estar en toneladas y los montos en soles.',
      );
    }
    return posiciones;
  }

  function leerCelda(campo, valorCrudo, columnaPresente) {
    const texto = valorCrudo === null || valorCrudo === undefined ? '' : String(valorCrudo).trim();
    if (campo.tipo === 'texto') {
      return texto === '' ? { error: `${campo.nombre} está vacío` } : { valor: texto };
    }
    if (campo.tipo === 'modalidad') {
      const modalidad = MODALIDADES[normalizarTexto(texto)];
      return modalidad ? { valor: modalidad } : { error: `modalidad "${texto}" no es VIAJE ni TONELADA` };
    }
    if (!columnaPresente) return { valor: null };
    if (texto === '' && !campo.obligatorio) return { valor: 0 };
    const numero = parsearNumero(valorCrudo);
    if (Number.isNaN(numero) || numero < 0) return { error: `${campo.nombre} "${texto}" no es un número válido` };
    return { valor: numero, aviso: avisoDeNumeroDudoso(campo.nombre, texto, numero) };
  }

  /** Un separador mal interpretado multiplica o divide por mil y altera el monto reclamable. */
  function avisoDeNumeroDudoso(nombre, texto, numero) {
    if (CAMPOS_DE_DINERO.has(nombre) && /^\D*\d{1,3}\.\d{3}$/.test(texto)) {
      return `${nombre} "${texto}" se leyó como ${numero} soles; si quiso decir ${numero * 1000}, escríbalo sin punto`;
    }
    if (nombre === 'peso_tn' && numero > PESO_MAXIMO_PLAUSIBLE_TN) {
      return `peso_tn "${texto}" se leyó como ${numero} toneladas; revise si el decimal está escrito con punto`;
    }
    return null;
  }

  function leerFila(celdas, esquema, posiciones, numeroDeFila) {
    const registro = { fila: numeroDeFila };
    const errores = [];
    const avisos = [];
    esquema.forEach((campo) => {
      const indice = posiciones[campo.nombre];
      const resultado = leerCelda(campo, indice === -1 ? '' : celdas[indice], indice !== -1);
      if (resultado.error) errores.push(resultado.error);
      else registro[campo.nombre] = resultado.valor;
      if (resultado.aviso) avisos.push(`Fila ${numeroDeFila}: ${resultado.aviso}.`);
    });
    return errores.length > 0 ? { error: errores.join('; ') } : { registro, avisos };
  }

  /**
   * Convierte la matriz de un archivo en registros validados.
   * @param {unknown[][]} matriz Primera fila con encabezados.
   * @param {'tarifario'|'facturas'|'despachos'} tipoDeArchivo
   * @returns {{ registros: object[], filasInvalidas: { fila: number, motivo: string }[], avisos: string[] }}
   * @throws {ErrorDeLectura} Si faltan columnas obligatorias o no queda ninguna fila válida.
   */
  function filasARegistros(matriz, tipoDeArchivo) {
    const esquema = ESQUEMAS[tipoDeArchivo];
    if (!esquema) throw new ErrorDeLectura(`Tipo de archivo desconocido: ${tipoDeArchivo}.`);
    const nombreArchivo = NOMBRES_DE_ARCHIVO[tipoDeArchivo];
    if (!Array.isArray(matriz) || matriz.length === 0) {
      throw new ErrorDeLectura(`El archivo de ${nombreArchivo} está vacío.`);
    }
    const posiciones = ubicarColumnas(matriz[0], esquema, nombreArchivo);
    const registros = [];
    const filasInvalidas = [];
    const avisos = [];
    matriz.slice(1).forEach((celdas, indice) => {
      const estaVacia = celdas.every((c) => c === null || c === undefined || String(c).trim() === '');
      if (estaVacia) return;
      const numeroDeFila = indice + 2;
      const resultado = leerFila(celdas, esquema, posiciones, numeroDeFila);
      if (resultado.error) {
        filasInvalidas.push({ fila: numeroDeFila, motivo: resultado.error });
      } else {
        registros.push(resultado.registro);
        avisos.push(...resultado.avisos);
      }
    });
    if (registros.length === 0 && filasInvalidas.length === 0) {
      throw new ErrorDeLectura(`El archivo de ${nombreArchivo} no tiene filas de datos.`);
    }
    if (registros.length === 0) {
      throw new ErrorDeLectura(
        `No se pudo usar ninguna fila del archivo de ${nombreArchivo}. Primer problema, en la fila ${filasInvalidas[0].fila}: ${filasInvalidas[0].motivo}.`,
      );
    }
    return { registros, filasInvalidas, avisos };
  }

  return { ErrorDeLectura, ESQUEMAS, normalizarTexto, parsearNumero, parsearCsv, filasARegistros };
});
