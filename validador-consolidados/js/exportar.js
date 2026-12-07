/* Arma el Excel de resultado: RESUMEN, HALLAZGOS y una hoja LIMPIO por cada tipo de tabla. */
(function (raiz, fabrica) {
  'use strict';
  if (typeof module === 'object' && module.exports) {
    module.exports = fabrica(require('./lectura.js'), require('./validaciones.js'));
  } else {
    const espacio = raiz.ValidadorConsolidados;
    espacio.exportar = fabrica(espacio.lectura, espacio.validaciones);
  }
})(typeof self !== 'undefined' ? self : this, function (lectura, validaciones) {
  'use strict';

  const LARGO_MAXIMO_DE_HOJA = 31;
  const SEMAFORO_TEXTO = Object.freeze({ rojo: 'Rojo', ambar: 'Ámbar', verde: 'Verde' });

  /**
   * Excel no acepta nombres de hoja de más de 31 caracteres, con [ ] : * ? / \ ni repetidos.
   * @param {string[]} nombres
   * @returns {string[]}
   */
  function nombresDeHojaUnicos(nombres) {
    const usados = new Set();
    return nombres.map((nombre) => {
      const base = nombre.replace(/[[\]:*?/\\]/g, ' ').trim().slice(0, LARGO_MAXIMO_DE_HOJA);
      let candidato = base;
      for (let n = 2; usados.has(candidato.toUpperCase()); n += 1) {
        const sufijo = ` (${n})`;
        candidato = base.slice(0, LARGO_MAXIMO_DE_HOJA - sufijo.length) + sufijo;
      }
      usados.add(candidato.toUpperCase());
      return candidato;
    });
  }

  function hojaResumen(XLSX, resultado) {
    const filas = resultado.hojas.map((h) => ({
      Archivo: h.archivo,
      Hoja: h.hoja,
      Oculta: h.oculta ? 'Sí' : 'No',
      'Columna de monto': h.columnaMonto || '(no detectada)',
      'Filas con datos': h.filasConDatos,
      'Total real': h.totales.real,
      'Total oculto': h.totales.oculto,
      'Total visible': h.totales.visible,
      Hallazgos: h.hallazgos,
      Semáforo: SEMAFORO_TEXTO[h.semaforo],
    }));
    return XLSX.utils.json_to_sheet(filas);
  }

  function hojaHallazgos(XLSX, hallazgos) {
    const filas = hallazgos.map((h) => ({
      Tipo: validaciones.ETIQUETAS[h.tipo],
      Severidad: h.severidad,
      Archivo: h.archivo,
      Hoja: h.hoja,
      Fila: h.fila === null ? '' : h.fila,
      Código: h.clave,
      Monto: h.monto,
      Detalle: h.detalle,
    }));
    const encabezado = ['Tipo', 'Severidad', 'Archivo', 'Hoja', 'Fila', 'Código', 'Monto', 'Detalle'];
    return XLSX.utils.json_to_sheet(filas, { header: encabezado });
  }

  function marcasPorFila(hallazgos) {
    const marcas = new Map();
    hallazgos.filter((h) => h.fila !== null).forEach((h) => {
      const clave = `${h.archivo}::${h.hoja}::${h.fila}`;
      marcas.set(clave, [...(marcas.get(clave) || []), validaciones.ETIQUETAS[h.tipo]]);
    });
    return marcas;
  }

  function esFilaVacia(fila, periodo) {
    return fila.celdas.every((c, i) => periodo.has(i) || lectura.esCeldaVacia(c));
  }

  function filasLimpias(hoja, marcas) {
    return hoja.filas
      .filter((f) => !f.oculta && !esFilaVacia(f, hoja.columnas.periodo))
      .map((f) => {
        const revisar = (marcas.get(`${hoja.archivo}::${hoja.nombre}::${f.fila}`) || []).join(' · ');
        return [hoja.archivo, hoja.nombre, f.fila, revisar, ...f.celdas];
      });
  }

  /** Hojas visibles con tabla, agrupadas por columnas iguales (por ejemplo, Resguardos 1Q y 2Q). */
  function gruposDeTablas(libros) {
    const grupos = new Map();
    libros.flatMap((l) => l.hojas).filter((h) => h.columnas && !h.oculta).forEach((h) => {
      const clave = validaciones.firma(h);
      grupos.set(clave, [...(grupos.get(clave) || []), h]);
    });
    return [...grupos.values()];
  }

  /**
   * @param {object} XLSX Biblioteca SheetJS.
   * @param {object[]} libros Lo que devolvió lectura.leerLibro por cada archivo.
   * @param {object} resultado Lo que devolvió validaciones.validar.
   * @returns {object} Libro de SheetJS listo para XLSX.writeFile.
   */
  function crearLibroDeResultado(XLSX, libros, resultado) {
    const libro = XLSX.utils.book_new();
    const marcas = marcasPorFila(resultado.hallazgos);
    const grupos = gruposDeTablas(libros);
    const nombres = nombresDeHojaUnicos(['RESUMEN', 'HALLAZGOS', ...grupos.map((g) => `LIMPIO - ${g[0].nombre}`)]);
    XLSX.utils.book_append_sheet(libro, hojaResumen(XLSX, resultado), nombres[0]);
    XLSX.utils.book_append_sheet(libro, hojaHallazgos(XLSX, resultado.hallazgos), nombres[1]);
    grupos.forEach((hojas, i) => {
      const encabezado = ['ARCHIVO', 'HOJA', 'FILA_ORIGEN', 'REVISAR', ...hojas[0].encabezado];
      const filas = hojas.flatMap((h) => filasLimpias(h, marcas));
      XLSX.utils.book_append_sheet(libro, XLSX.utils.aoa_to_sheet([encabezado, ...filas], { cellDates: true }), nombres[i + 2]);
    });
    return libro;
  }

  return { crearLibroDeResultado, nombresDeHojaUnicos };
});
