/* Lectura del Excel de producción: órdenes, consumos y estándar, con alias de columnas. */
(function (raiz, fabrica) {
  'use strict';
  if (typeof module === 'object' && module.exports) {
    module.exports = fabrica();
  } else {
    raiz.CosteoOrdenes = raiz.CosteoOrdenes || {};
    raiz.CosteoOrdenes.lectura = fabrica();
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

  /** Hojas que se reconocen por nombre. Si no coincide ninguna, se toman la 1.ª, 2.ª y 3.ª en ese orden. */
  const NOMBRES_DE_HOJA = Object.freeze({
    ordenes: /ORDEN|^OP\b|PRODUCCION|LOTE/,
    consumos: /CONSUMO|MATERIAL|INSUMO|VALE|SALIDA/,
    estandar: /ESTANDAR|RECETA|BOM|FORMULA|FICHA/,
  });

  /** Columnas esperadas por hoja. `alias` son encabezados alternativos ya normalizados. 'cantidad' vacía vale 0; 'numero' vacío es error. */
  const ESQUEMAS = Object.freeze({
    ordenes: [
      { nombre: 'op', tipo: 'texto', obligatorio: true, alias: ['orden', 'n_op', 'nro_op', 'numero_op', 'orden_de_produccion', 'n_orden', 'lote', 'codigo'] },
      { nombre: 'producto', tipo: 'texto', obligatorio: true, alias: ['articulo', 'item', 'codigo_producto', 'sku', 'modelo', 'referencia'] },
      { nombre: 'fecha', tipo: 'fecha', obligatorio: false, alias: ['fecha_inicio', 'fecha_de_inicio', 'fecha_cierre', 'fecha_de_cierre', 'inicio', 'cierre'] },
      { nombre: 'planificadas', tipo: 'numero', obligatorio: true, alias: ['unidades_planificadas', 'cantidad', 'cantidad_planificada', 'planificado', 'programado', 'unidades_programadas', 'plan'] },
      { nombre: 'buenas', tipo: 'numero', obligatorio: true, alias: ['unidades_buenas', 'buenas', 'conformes', 'aprobadas', 'producido', 'unidades_producidas', 'ok', 'cantidad_buena'] },
      { nombre: 'rechazadas', tipo: 'cantidad', obligatorio: false, alias: ['unidades_rechazadas', 'scrap', 'merma', 'rechazo', 'defectuosas', 'no_conformes', 'desecho'] },
      { nombre: 'horas', tipo: 'cantidad', obligatorio: false, alias: ['horas_reales', 'horas_hombre', 'hh', 'horas_trabajadas', 'tiempo', 'horas_mod'] },
    ],
    consumos: [
      { nombre: 'op', tipo: 'texto', obligatorio: true, alias: ['orden', 'n_op', 'nro_op', 'numero_op', 'orden_de_produccion', 'n_orden', 'lote'] },
      { nombre: 'material', tipo: 'texto', obligatorio: true, alias: ['insumo', 'materia_prima', 'componente', 'articulo', 'item', 'codigo_material', 'descripcion'] },
      { nombre: 'cantidad', tipo: 'numero', obligatorio: true, permiteNegativo: true, alias: ['cant', 'consumo', 'cantidad_consumida', 'unidades', 'qty'] },
      { nombre: 'costo', tipo: 'numero', obligatorio: true, alias: ['costo_unitario', 'precio', 'precio_unitario', 'costo_unit', 'valor_unitario', 'pu'] },
    ],
    estandar: [
      { nombre: 'producto', tipo: 'texto', obligatorio: true, alias: ['articulo', 'item', 'codigo_producto', 'sku', 'modelo', 'referencia'] },
      { nombre: 'material', tipo: 'texto', obligatorio: true, alias: ['insumo', 'materia_prima', 'componente', 'codigo_material', 'descripcion'] },
      { nombre: 'cantidadPorUnidad', tipo: 'numero', obligatorio: true, alias: ['cantidad_por_unidad', 'cantidad', 'consumo_unitario', 'cant_x_unidad', 'cantidad_estandar', 'por_unidad'] },
      { nombre: 'costoEstandar', tipo: 'numero', obligatorio: true, alias: ['costo_unitario_estandar', 'costo_estandar', 'costo_unitario', 'precio_estandar', 'costo', 'precio'] },
      { nombre: 'horasPorUnidad', tipo: 'cantidad', obligatorio: false, alias: ['horas_por_unidad', 'horas_estandar', 'hh_por_unidad', 'tiempo_estandar', 'horas'] },
      { nombre: 'tarifaHora', tipo: 'cantidad', obligatorio: false, alias: ['tarifa_hora', 'costo_hora', 'tarifa', 'costo_hh', 'valor_hora'] },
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
      // "1,250" son miles; "0,125" es decimal: un cero inicial nunca lleva separador de miles.
      const esSeparadorDeMiles = /^-?[1-9]\d{0,2}(,\d{3})+$/.test(texto);
      return esSeparadorDeMiles ? texto.replace(/,/g, '') : texto.replace(',', '.');
    }
    return texto;
  }

  function fechaValida(anio, mes, dia) {
    const fecha = new Date(anio, mes - 1, dia);
    const coincide = fecha.getFullYear() === anio && fecha.getMonth() === mes - 1 && fecha.getDate() === dia;
    return coincide ? fecha : null;
  }

  /**
   * Fecha desde una celda: Date, número de serie de Excel o texto dd/mm/aaaa o aaaa-mm-dd.
   * @param {unknown} valor
   * @returns {Date|null}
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

  /**
   * "OP-1001", "1001", "001001" y "N° 1001" son la misma orden: se compara por la parte numérica sin ceros a la izquierda.
   * Un código sin parte numérica pura ("OP-A7") se deja como está.
   * @param {unknown} valor
   * @returns {string}
   */
  function claveDeOp(valor) {
    const texto = normalizarTexto(valor);
    const numerica = texto.match(/^(?:OP|ORDEN|N[°ºO.]*|NRO\.?)?[\s\-_#:]*0*(\d+)(?:\.0+)?$/);
    return numerica ? numerica[1] : texto;
  }

  function claveDeEncabezado(valor) {
    return normalizarTexto(valor).toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
  }

  function ubicarColumnas(encabezados, esquema, nombreHoja) {
    const claves = encabezados.map(claveDeEncabezado);
    const posiciones = {};
    const faltantes = [];
    esquema.forEach((campo) => {
      const indice = claves.findIndex((clave) => clave === claveDeEncabezado(campo.nombre) || campo.alias.includes(clave));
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
      if (texto === '' && campo.obligatorio) return { error: `${campo.nombre} vacío` };
      return { valor: normalizarTexto(texto) };
    }
    if (campo.tipo === 'fecha') {
      const fecha = parsearFecha(valorCrudo);
      if (fecha === null && texto !== '') return { error: `fecha "${texto}" no se reconoce` };
      return { valor: fecha };
    }
    if (texto === '') return campo.tipo === 'cantidad' || !campo.obligatorio ? { valor: 0 } : { error: `${campo.nombre} vacío` };
    const numero = parsearNumero(valorCrudo);
    if (Number.isNaN(numero)) return { error: `${campo.nombre} "${texto}" no es un número válido` };
    if (numero < 0 && !campo.permiteNegativo) return { error: `${campo.nombre} negativo (${texto})` };
    return { valor: numero };
  }

  function leerFila(celdas, esquema, posiciones, numeroDeFila) {
    const registro = { fila: numeroDeFila };
    const errores = [];
    esquema.forEach((campo) => {
      const indice = posiciones[campo.nombre];
      if (indice === -1) {
        registro[campo.nombre] = campo.tipo === 'texto' ? '' : campo.tipo === 'fecha' ? null : 0;
        return;
      }
      const resultado = leerCelda(campo, celdas[indice]);
      if (resultado.error) errores.push(resultado.error);
      else registro[campo.nombre] = resultado.valor;
    });
    if (errores.length > 0) return { error: errores.join('; ') };
    // La OP se muestra como viene ("OP-1001") y se empareja por su clave ("1001").
    return { registro: 'op' in registro ? { ...registro, claveOp: claveDeOp(registro.op) } : registro };
  }

  /**
   * @param {unknown[][]} matriz Primera fila con encabezados.
   * @param {'ordenes'|'consumos'|'estandar'} tipoDeHoja
   * @returns {{ registros: object[], filasInvalidas: { fila: number, motivo: string }[] }}
   * @throws {ErrorDeLectura}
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
      else registros.push(resultado.registro);
    });
    if (registros.length === 0 && tipoDeHoja !== 'consumos') {
      const primero = filasInvalidas[0];
      throw new ErrorDeLectura(primero
        ? `No se pudo usar ninguna fila de ${tipoDeHoja}. Primer problema, en la fila ${primero.fila}: ${primero.motivo}.`
        : `La hoja de ${tipoDeHoja} no tiene filas de datos.`);
    }
    return { registros, filasInvalidas };
  }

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

  /** Asigna una hoja a cada rol por nombre; las que no coinciden se reparten en orden a los roles que falten. */
  function asignarHojas(nombres) {
    const roles = ['ordenes', 'consumos', 'estandar'];
    const asignadas = {};
    const libres = [...nombres];
    // El estándar se busca primero: "MATERIAL ESTANDAR" contiene MATERIAL y no debe tomarse como consumos.
    ['estandar', 'consumos', 'ordenes'].forEach((rol) => {
      const indice = libres.findIndex((n) => NOMBRES_DE_HOJA[rol].test(normalizarTexto(n)));
      if (indice !== -1) asignadas[rol] = libres.splice(indice, 1)[0];
    });
    roles.forEach((rol) => {
      if (!asignadas[rol] && libres.length) asignadas[rol] = libres.shift();
    });
    return asignadas;
  }

  /**
   * Lee el libro de producción: ORDENES, CONSUMOS y ESTANDAR (las tres obligatorias; consumos puede estar vacía).
   * @param {object} XLSX Biblioteca SheetJS.
   * @param {ArrayBuffer|Uint8Array} contenido
   * @param {string} archivo Nombre del archivo, para los mensajes.
   * @returns {{ archivo: string, hojas: object, ordenes: object, consumos: object, estandar: object }}
   * @throws {ErrorDeLectura}
   */
  function leerLibro(XLSX, contenido, archivo) {
    const bytes = contenido instanceof Uint8Array ? contenido : new Uint8Array(contenido);
    const libro = abrirLibro(XLSX, bytes, archivo);
    const hojas = asignarHojas(libro.SheetNames);
    const faltan = ['ordenes', 'consumos', 'estandar'].filter((rol) => !hojas[rol]);
    if (faltan.length) {
      throw new ErrorDeLectura(`El libro necesita tres hojas: órdenes, consumos y estándar. No se encontró: ${faltan.join(', ')}. Hojas presentes: ${libro.SheetNames.join(', ')}.`);
    }
    const matriz = (nombre) => XLSX.utils.sheet_to_json(libro.Sheets[nombre], { header: 1, raw: true, defval: '' });
    return {
      archivo,
      hojas,
      ordenes: filasARegistros(matriz(hojas.ordenes), 'ordenes'),
      consumos: filasARegistros(matriz(hojas.consumos), 'consumos'),
      estandar: filasARegistros(matriz(hojas.estandar), 'estandar'),
    };
  }

  return { ErrorDeLectura, ESQUEMAS, normalizarTexto, parsearNumero, parsearFecha, claveDeOp, filasARegistros, leerLibro };
});
