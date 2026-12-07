/* Validaciones de consolidados: cada función recibe hojas leídas y devuelve hallazgos, sin tocar el DOM. */
(function (raiz, fabrica) {
  'use strict';
  if (typeof module === 'object' && module.exports) {
    module.exports = fabrica(require('./lectura.js'));
  } else {
    raiz.ValidadorConsolidados = raiz.ValidadorConsolidados || {};
    raiz.ValidadorConsolidados.validaciones = fabrica(raiz.ValidadorConsolidados.lectura);
  }
})(typeof self !== 'undefined' ? self : this, function (lectura) {
  'use strict';

  const ETIQUETAS = Object.freeze({
    FILA_OCULTA: 'Fila oculta',
    CLAVE_SOLO_OCULTA: 'Código solo en filas ocultas',
    DUPLICADO: 'Duplicado en la misma hoja',
    DUPLICADO_ENTRE_HOJAS: 'Repetida en otra hoja o archivo',
    HOJA_REPETIDA: 'Hoja copiada de otro archivo',
    SIN_MONTO: 'Filas sin monto',
    FECHA_FUERA_DE_QUINCENA: 'Fecha fuera de la quincena',
    AUTOFILTRO: 'Autofiltro activo',
    FILAS_VACIAS: 'Filas vacías',
    HOJA_OCULTA: 'Hoja oculta',
  });
  const SEMAFORO = Object.freeze({ alta: 'rojo', media: 'ambar' });
  const FILAS_LISTADAS = 10;
  const PATRON_FILA_DE_TOTAL = /^(TOTAL|TOTALES|TOTAL GENERAL|SUBTOTAL|SUB TOTAL)$/;
  const MESES = Object.freeze(['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'setiembre', 'octubre', 'noviembre', 'diciembre']);
  const PROPORCION_HOJA_REPETIDA = 0.9;
  const MINIMO_FILAS_HOJA_REPETIDA = 3;
  const DIA_FIN_PRIMERA_QUINCENA = 15;
  const ANIO_MINIMO_DE_FECHA_REAL = 1901;
  const MESES_DE_REZAGO_TOLERADOS = 1; // entregas de fin de mes que se facturan al mes siguiente
  const SERIAL_EXCEL_MINIMO = 20000; // 1954; un número menor no es una fecha de facturación
  const SERIAL_EXCEL_MAXIMO = 80000; // 2119
  const DIAS_ENTRE_1900_Y_1970 = 25569;
  const MS_POR_DIA = 86400000;

  function redondear(monto) {
    return Math.round(monto * 100) / 100;
  }

  /** "1 fila", "3 filas". */
  function filas(cantidad) {
    return `${cantidad} ${cantidad === 1 ? 'fila' : 'filas'}`;
  }

  function listarFilas(lista) {
    const numeros = lista.slice(0, FILAS_LISTADAS).map((f) => f.fila).join(', ');
    return lista.length > FILAS_LISTADAS ? `${numeros} y ${lista.length - FILAS_LISTADAS} más` : numeros;
  }

  /** Es alta solo si hay plata de por medio; sin monto queda para revisar. */
  function severidadPorMonto(monto) {
    return monto > 0 ? 'alta' : 'media';
  }

  function crearHallazgo(tipo, severidad, hoja, datos) {
    return { tipo, severidad, archivo: hoja.archivo, hoja: hoja.nombre, fila: null, clave: '', monto: 0, detalle: '', ...datos };
  }

  /* ---------- Preparación: monto, contenido y huella de cada fila ---------- */

  function valorDeHuella(valor) {
    if (valor instanceof Date) return String(valor.getTime());
    return lectura.esCeldaVacia(valor) ? '' : String(valor).trim();
  }

  /** Las filas de total del propio Excel no son cobros: no suman, no se comparan y no se piden monto. */
  function esFilaDeTotal(celdas) {
    return celdas.some((c) => typeof c === 'string' && PATRON_FILA_DE_TOTAL.test(lectura.normalizarTexto(c)));
  }

  function prepararFila(fila, columnas) {
    if (esFilaDeTotal(fila.celdas)) return { ...fila, vacia: false, esTotal: true, monto: null, huella: null, id: '' };
    const utiles = fila.celdas.filter((_, i) => !columnas.periodo.has(i));
    const llenas = utiles.filter((c) => !lectura.esCeldaVacia(c)).length;
    const crudo = columnas.monto === -1 ? '' : fila.celdas[columnas.monto];
    const numero = lectura.esCeldaVacia(crudo) ? NaN : lectura.parsearNumero(crudo);
    const monto = Number.isNaN(numero) ? null : numero;
    // Sin monto no hay cobro que se repita: así no se marcan como duplicadas las filas de solo código.
    const comparable = columnas.monto === -1 ? llenas >= 2 : monto !== null;
    const huella = comparable ? JSON.stringify(utiles.map(valorDeHuella)) : null;
    const id = columnas.id === -1 ? '' : valorDeHuella(fila.celdas[columnas.id]);
    return { ...fila, vacia: llenas === 0, esTotal: false, monto, huella, id };
  }

  function prepararHoja(hoja, libro, montoPorHoja) {
    const clave = `${hoja.archivo}::${hoja.nombre}`;
    const periodoDelArchivo = { quincenaArchivo: libro.quincena || null, mesArchivo: libro.mes || null, anioArchivo: libro.anio || null };
    if (!hoja.columnas) return { ...hoja, ...periodoDelArchivo, clave, filas: [] };
    const correccion = montoPorHoja[clave];
    const columnas = Number.isInteger(correccion) ? { ...hoja.columnas, monto: correccion } : hoja.columnas;
    return { ...hoja, ...periodoDelArchivo, clave, columnas, filas: hoja.filas.map((f) => prepararFila(f, columnas)) };
  }

  /* ---------- Validaciones por hoja ---------- */

  /** Una hoja oculta suele ser de referencia: se informa una vez, con lo que contiene, sin revisarla fila por fila. */
  function revisarHojaOculta(hoja) {
    const conDatos = hoja.filas.filter((f) => !f.vacia);
    const suma = conDatos.reduce((total, f) => total + (f.monto || 0), 0);
    let detalle = 'La hoja está oculta.';
    if (conDatos.length) {
      detalle += ` Tiene ${filas(conDatos.length)} con datos`;
      if (hoja.columnas && hoja.columnas.monto !== -1) detalle += ` que suman ${suma.toFixed(2)} en "${hoja.encabezado[hoja.columnas.monto]}"`;
      detalle += '; si no es de referencia, revise si deben entrar en la facturación.';
    }
    // Con montos no puede quedar en verde: una hoja de facturación escondida es justo lo que se busca.
    return [crearHallazgo('HOJA_OCULTA', suma !== 0 ? 'media' : 'baja', hoja, { monto: redondear(suma), detalle })];
  }

  function revisarAutofiltro(hoja) {
    if (!hoja.autofiltro) return [];
    const escondidas = hoja.filas.filter((f) => f.porFiltro && !f.vacia).length;
    const detalle = `Autofiltro en ${hoja.autofiltro}` + (escondidas ? `; esconde ${filas(escondidas)} con datos.` : '; no esconde filas con datos.');
    return [crearHallazgo('AUTOFILTRO', escondidas ? 'media' : 'baja', hoja, { detalle })];
  }

  function revisarFilasOcultas(hoja) {
    return hoja.filas
      .filter((f) => f.oculta && !f.vacia)
      .map((f) => crearHallazgo('FILA_OCULTA', severidadPorMonto(f.monto), hoja, {
        fila: f.fila,
        clave: f.id,
        monto: f.monto || 0,
        detalle: f.porFiltro ? 'Escondida por el autofiltro.' : 'Ocultada a mano.',
      }));
  }

  function revisarFilasVacias(hoja) {
    const ultimaConDatos = hoja.filas.reduce((ultima, f, i) => (f.vacia ? ultima : i), -1);
    const enMedio = hoja.filas.slice(0, ultimaConDatos + 1).filter((f) => f.vacia);
    const alFinal = hoja.filas.length - ultimaConDatos - 1;
    if (enMedio.length + alFinal === 0) return [];
    const partes = [];
    if (enMedio.length) partes.push(`${filas(enMedio.length)} vacías entre los datos (${listarFilas(enMedio)})`);
    if (alFinal) partes.push(`${filas(alFinal)} vacías al final del rango usado, probablemente con formato`);
    return [crearHallazgo('FILAS_VACIAS', 'baja', hoja, { detalle: `${partes.join('; ')}.` })];
  }

  function revisarSinMonto(hoja) {
    if (hoja.columnas.monto === -1) return [];
    const sinMonto = hoja.filas.filter((f) => !f.vacia && !f.esTotal && f.monto === null);
    if (sinMonto.length === 0) return [];
    const columna = hoja.encabezado[hoja.columnas.monto];
    return [crearHallazgo('SIN_MONTO', 'media', hoja, {
      detalle: `${filas(sinMonto.length)} con datos pero sin número en "${columna}" (${sinMonto.length === 1 ? 'fila' : 'filas'} ${listarFilas(sinMonto)}).`,
    })];
  }

  function revisarDuplicados(hoja) {
    const primeras = new Map();
    return hoja.filas.flatMap((f) => {
      if (f.huella === null) return [];
      if (!primeras.has(f.huella)) {
        primeras.set(f.huella, f.fila);
        return [];
      }
      return [crearHallazgo('DUPLICADO', severidadPorMonto(f.monto), hoja, {
        fila: f.fila, clave: f.id, monto: f.monto || 0, detalle: `Igual a la fila ${primeras.get(f.huella)}.`,
      })];
    });
  }

  function revisarClavesSoloOcultas(hoja) {
    if (hoja.columnas.id === -1) return [];
    const visibles = new Set(hoja.filas.filter((f) => !f.oculta && f.id).map((f) => f.id));
    const columna = hoja.encabezado[hoja.columnas.id];
    return hoja.filas
      .filter((f) => f.oculta && f.id && !visibles.has(f.id))
      .map((f) => crearHallazgo('CLAVE_SOLO_OCULTA', 'alta', hoja, {
        fila: f.fila, clave: f.id, monto: f.monto || 0, detalle: `"${f.id}" no aparece en ninguna fila visible de la columna ${columna}.`,
      }));
  }

  /**
   * Día y mes de una celda de fecha: Date, número de serie de Excel o texto dd/mm/aaaa o aaaa-mm-dd.
   * @param {unknown} valor
   * @returns {{ dia: number, mes: number, anio: number }|null} mes de 1 a 12.
   */
  function partesDeFecha(valor) {
    if (valor instanceof Date) {
      return Number.isNaN(valor.getTime()) ? null : { dia: valor.getDate(), mes: valor.getMonth() + 1, anio: valor.getFullYear() };
    }
    if (typeof valor === 'number' && valor > SERIAL_EXCEL_MINIMO && valor < SERIAL_EXCEL_MAXIMO) {
      const fecha = new Date(Math.round((valor - DIAS_ENTRE_1900_Y_1970) * MS_POR_DIA));
      return { dia: fecha.getUTCDate(), mes: fecha.getUTCMonth() + 1, anio: fecha.getUTCFullYear() };
    }
    const texto = String(valor).trim();
    const latino = texto.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2}|\d{4})$/);
    if (latino) {
      const anio = Number(latino[3]);
      return { dia: Number(latino[1]), mes: Number(latino[2]), anio: anio < 100 ? 2000 + anio : anio };
    }
    const iso = texto.match(/^(\d{4})-(\d{2})-(\d{2})/);
    return iso ? { dia: Number(iso[3]), mes: Number(iso[2]), anio: Number(iso[1]) } : null;
  }

  /** Meses de distancia, dando la vuelta al año: diciembre y enero están a 1. */
  function distanciaEnMeses(a, b) {
    const diferencia = Math.abs(a - b);
    return Math.min(diferencia, 12 - diferencia);
  }

  /** Con año conocido (del nombre del archivo) compara meses absolutos; sin año, da la vuelta al año. */
  function mesFueraDePeriodo(partes, mesDeclarado, anioDeclarado) {
    if (!mesDeclarado) return null;
    if (anioDeclarado) {
      const distancia = Math.abs(partes.anio * 12 + partes.mes - (anioDeclarado * 12 + mesDeclarado));
      if (distancia <= MESES_DE_REZAGO_TOLERADOS) return null;
      return `de ${MESES[mesDeclarado - 1]} ${anioDeclarado} con fecha de ${MESES[partes.mes - 1]} ${partes.anio}`;
    }
    if (distanciaEnMeses(partes.mes, mesDeclarado) <= MESES_DE_REZAGO_TOLERADOS) return null;
    return `de ${MESES[mesDeclarado - 1]} con fecha de ${MESES[partes.mes - 1]}`;
  }

  function fueraDeQuincena(fila, hoja) {
    const { fecha, quincena, mes } = hoja.columnas;
    const partes = fila.vacia ? null : partesDeFecha(fila.celdas[fecha]);
    if (!partes) return null;
    // Excel guarda la fecha 0 como 30/12/1899: no es otro mes, es una fecha que no se llenó o una fórmula que dio 0.
    if (partes.anio < ANIO_MINIMO_DE_FECHA_REAL) return { fila, grupo: 'con la fecha en cero (Excel la muestra como 1899 o 1900)' };
    const mesDeclarado = (mes !== -1 && lectura.mesDesdeTexto(fila.celdas[mes])) || hoja.mesArchivo;
    const fueraDeMes = mesFueraDePeriodo(partes, mesDeclarado, hoja.anioArchivo);
    if (fueraDeMes) return { fila, grupo: fueraDeMes };
    const declarada = (quincena !== -1 && lectura.quincenaDesdeTexto(fila.celdas[quincena])) || hoja.quincenaArchivo;
    if (!declarada) return null;
    const real = partes.dia <= DIA_FIN_PRIMERA_QUINCENA ? '1ra' : '2da';
    if ((declarada === '1Q') === (real === '1ra')) return null;
    return { fila, grupo: `en ${declarada} con fecha de la ${real} quincena de ${MESES[partes.mes - 1]}` };
  }

  /** Un solo hallazgo por hoja, agrupado por mes y quincena real: el rezago normal y los errores de digitación se ven por separado. */
  function revisarFechas(hoja) {
    if (hoja.columnas.fecha === -1) return [];
    const fuera = hoja.filas.map((f) => fueraDeQuincena(f, hoja)).filter(Boolean);
    if (fuera.length === 0) return [];
    const grupos = new Map();
    fuera.forEach(({ grupo }) => grupos.set(grupo, (grupos.get(grupo) || 0) + 1));
    const resumen = [...grupos].sort((a, b) => b[1] - a[1]).map(([grupo, n]) => `${n} ${grupo}`).join('; ');
    return [crearHallazgo('FECHA_FUERA_DE_QUINCENA', 'media', hoja, {
      detalle: `${filas(fuera.length)} con "${hoja.encabezado[hoja.columnas.fecha]}" fuera de su quincena: ${resumen}. ` +
        `${fuera.length === 1 ? 'Fila' : 'Filas'} ${listarFilas(fuera.map((f) => f.fila))}.`,
    })];
  }

  function revisarHoja(hoja) {
    if (hoja.oculta) return revisarHojaOculta(hoja);
    if (!hoja.columnas) return revisarAutofiltro(hoja);
    return [
      ...revisarFilasOcultas(hoja),
      ...revisarClavesSoloOcultas(hoja),
      ...revisarDuplicados(hoja),
      ...revisarSinMonto(hoja),
      ...revisarFechas(hoja),
      ...revisarAutofiltro(hoja),
      ...revisarFilasVacias(hoja),
    ];
  }

  /* ---------- Validación entre hojas y archivos ---------- */

  /** Dos hojas se comparan solo si tienen las mismas columnas, sin contar mes y quincena. */
  function firma(hoja) {
    return hoja.encabezado.filter((_, i) => !hoja.columnas.periodo.has(i)).map(lectura.claveDeColumna).join('|');
  }

  function revisarEntreHojas(hojas) {
    const grupos = new Map();
    hojas.filter((h) => h.columnas && !h.oculta).forEach((h) => {
      const clave = firma(h);
      grupos.set(clave, [...(grupos.get(clave) || []), h]);
    });
    return [...grupos.values()].filter((g) => g.length > 1).flatMap(compararGrupo);
  }

  /** Filas únicas (por huella) de una hoja, en orden. Las repetidas dentro de la hoja ya las marca revisarDuplicados. */
  function filasUnicas(hoja) {
    const propias = new Map();
    hoja.filas.forEach((f) => {
      if (f.huella !== null && !propias.has(f.huella)) propias.set(f.huella, f);
    });
    return propias;
  }

  function hallazgosDeCoincidencias(hoja, coincidencias, totalUnicas) {
    // Si casi toda la hoja ya está en otra, es una copia (una tabla de parámetros, por ejemplo), no cobros repetidos.
    if (totalUnicas >= MINIMO_FILAS_HOJA_REPETIDA && coincidencias.length / totalUnicas >= PROPORCION_HOJA_REPETIDA) {
      const { original } = coincidencias[0];
      const suma = redondear(coincidencias.reduce((total, c) => total + (c.fila.monto || 0), 0));
      const montoTexto = suma ? ` Esas filas suman ${suma.toFixed(2)}.` : '';
      return [crearHallazgo('HOJA_REPETIDA', 'media', hoja, {
        monto: suma,
        detalle: `${coincidencias.length} de ${totalUnicas} filas son iguales a "${original.hoja}" en ${original.archivo}.${montoTexto} ` +
          'Si es una tabla de referencia, ignórelo; si es facturación, se estaría cobrando dos veces.',
      })];
    }
    return coincidencias.map(({ fila, original }) => crearHallazgo('DUPLICADO_ENTRE_HOJAS', severidadPorMonto(fila.monto), hoja, {
      fila: fila.fila, clave: fila.id, monto: fila.monto || 0,
      detalle: `Igual a la fila ${original.fila} de "${original.hoja}" en ${original.archivo}.`,
    }));
  }

  function compararGrupo(hojas) {
    const vistas = new Map();
    return hojas.flatMap((hoja) => {
      const propias = filasUnicas(hoja);
      const coincidencias = [...propias].flatMap(([huella, fila]) => (vistas.has(huella) ? [{ fila, original: vistas.get(huella) }] : []));
      propias.forEach((f, huella) => {
        if (!vistas.has(huella)) vistas.set(huella, { archivo: hoja.archivo, hoja: hoja.nombre, fila: f.fila });
      });
      return coincidencias.length ? hallazgosDeCoincidencias(hoja, coincidencias, propias.size) : [];
    });
  }

  /* ---------- Resumen ---------- */

  function totales(hoja) {
    const sumar = (filas) => redondear(filas.reduce((suma, f) => suma + (f.monto || 0), 0));
    const real = sumar(hoja.filas);
    const oculto = sumar(hoja.filas.filter((f) => f.oculta));
    return { real, oculto, visible: redondear(real - oculto) };
  }

  function semaforo(hallazgos) {
    if (hallazgos.some((h) => h.severidad === 'alta')) return SEMAFORO.alta;
    return hallazgos.some((h) => h.severidad === 'media') ? SEMAFORO.media : 'verde';
  }

  /** Suma cada fila una sola vez aunque tenga varios hallazgos altos (oculta y además código solo oculto). */
  function montoEnRiesgo(hallazgos) {
    const filas = new Map();
    hallazgos
      .filter((h) => h.severidad === 'alta' && h.fila !== null)
      .forEach((h) => filas.set(`${h.archivo}::${h.hoja}::${h.fila}`, h.monto));
    return redondear([...filas.values()].reduce((suma, m) => suma + m, 0));
  }

  function resumirHoja(hoja, hallazgos) {
    const propios = hallazgos.filter((h) => h.archivo === hoja.archivo && h.hoja === hoja.nombre);
    return {
      clave: hoja.clave,
      archivo: hoja.archivo,
      hoja: hoja.nombre,
      oculta: hoja.oculta,
      tabular: Boolean(hoja.columnas),
      encabezado: hoja.encabezado,
      indiceMonto: hoja.columnas ? hoja.columnas.monto : -1,
      columnaMonto: hoja.columnas && hoja.columnas.monto !== -1 ? hoja.encabezado[hoja.columnas.monto] : null,
      filasConDatos: hoja.filas.filter((f) => !f.vacia).length,
      totales: totales(hoja),
      hallazgos: propios.length,
      semaforo: semaforo(propios),
    };
  }

  function resumirArchivo(libro, hallazgos) {
    const propios = hallazgos.filter((h) => h.archivo === libro.archivo);
    return { archivo: libro.archivo, quincena: libro.quincena, hallazgos: propios.length, enRiesgo: montoEnRiesgo(propios), semaforo: semaforo(propios) };
  }

  /**
   * Valida uno o más libros leídos con lectura.leerLibro.
   * @param {{ archivo: string, quincena: string|null, hojas: object[] }[]} libros
   * @param {{ montoPorHoja?: Record<string, number> }} [opciones] Columna de monto elegida a mano, por "archivo::hoja".
   * @returns {{ hallazgos: object[], hojas: object[], archivos: object[], resumen: object }}
   */
  function validar(libros, opciones = {}) {
    const montoPorHoja = opciones.montoPorHoja || {};
    const hojas = libros.flatMap((l) => l.hojas.map((h) => prepararHoja(h, l, montoPorHoja)));
    const hallazgos = [...hojas.flatMap(revisarHoja), ...revisarEntreHojas(hojas)];
    const porTipo = hallazgos.reduce((conteo, h) => ({ ...conteo, [h.tipo]: (conteo[h.tipo] || 0) + 1 }), {});
    return {
      hallazgos,
      hojas: hojas.map((h) => resumirHoja(h, hallazgos)),
      archivos: libros.map((l) => resumirArchivo(l, hallazgos)),
      resumen: {
        archivos: libros.length,
        hojas: hojas.length,
        hallazgos: hallazgos.length,
        porTipo,
        enRiesgo: montoEnRiesgo(hallazgos),
        // Aparte del monto en riesgo: una tabla de parámetros copiada también cae aquí y no es un cobro.
        montoEnHojasCopiadas: redondear(hallazgos.filter((h) => h.tipo === 'HOJA_REPETIDA').reduce((s, h) => s + h.monto, 0)),
        montoOculto: redondear(hojas.reduce((suma, h) => suma + totales(h).oculto, 0)),
      },
    };
  }

  /* ---------- CSV ---------- */

  const COLUMNAS_CSV = Object.freeze(['tipo', 'severidad', 'archivo', 'hoja', 'fila', 'clave', 'monto', 'detalle']);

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
    return `${[COLUMNAS_CSV.join(';'), ...filas].join('\r\n')}\r\n`;
  }

  return { ETIQUETAS, COLUMNAS_CSV, validar, hallazgosACsv, partesDeFecha, firma };
});
