/* Interfaz: carga los Excel, ejecuta las validaciones y muestra semáforo, detalle y descargas. */
(function () {
  'use strict';
  const { lectura, validaciones, exportar, ejemplo } = window.ValidadorConsolidados;
  const XLSX = window.XLSX;
  const TODOS = '';
  const PAUSA_PARA_PINTAR_MS = 30;
  const MAXIMO_FILAS_EN_PANTALLA = 500; // el resto va completo en el Excel y el CSV
  const SEVERIDADES_POR_FILTRO = Object.freeze({ 'alta-media': ['alta', 'media'], alta: ['alta'], '': ['alta', 'media', 'baja'] });
  const ORDEN_SEVERIDAD = Object.freeze({ alta: 0, media: 1, baja: 2 });
  const TEXTO_SEMAFORO = Object.freeze({ rojo: 'Revisar', ambar: 'Atención', verde: 'Bien' });
  const soles = new Intl.NumberFormat('es-PE', { style: 'currency', currency: 'PEN' });
  const entero = new Intl.NumberFormat('es-PE');

  const ESTADO_INICIAL = Object.freeze({ libros: [], resultado: null, montoPorHoja: {}, esEjemplo: false, ocupado: false });
  let estado = ESTADO_INICIAL;

  function actualizarEstado(cambios) {
    estado = Object.freeze({ ...estado, ...cambios });
  }

  function $(id) {
    return document.getElementById(id);
  }

  function crear(etiqueta, texto, clase) {
    const nodo = document.createElement(etiqueta);
    if (texto !== undefined && texto !== null) nodo.textContent = String(texto);
    if (clase) nodo.className = clase;
    return nodo;
  }

  function mostrarMensajes(mensajes) {
    $('mensajes').replaceChildren(...mensajes.map((m) => crear('p', m)));
  }

  /** Mientras se lee o se revisa, no se aceptan otros archivos ni la demo: evita mezclar dos cargas. */
  function marcarOcupado(ocupado) {
    actualizarEstado({ ocupado });
    ['archivos', 'boton-ejemplo', 'boton-limpiar'].forEach((id) => { $(id).disabled = ocupado; });
    if (!ocupado) $('boton-limpiar').disabled = estado.libros.length === 0;
    $('zona-carga').classList.toggle('deshabilitada', ocupado);
  }

  /** Quita las columnas de monto elegidas a mano para un archivo que se vuelve a cargar: su estructura pudo cambiar. */
  function sinCorreccionesDe(archivo) {
    return Object.fromEntries(Object.entries(estado.montoPorHoja).filter(([clave]) => !clave.startsWith(`${archivo}::`)));
  }

  /**
   * Deja que el navegador pinte el estado "leyendo" antes de un trabajo largo.
   * Sin requestAnimationFrame: en una pestaña en segundo plano no se dispara y la revisión quedaría detenida.
   */
  function esperarPintado() {
    return new Promise((resolver) => setTimeout(resolver, PAUSA_PARA_PINTAR_MS));
  }

  /* ---------- Carga de archivos ---------- */

  function pintarListaArchivos(enCurso) {
    const filas = [...estado.libros.map((l) => [l.archivo, `${l.hojas.length} hojas`, 'listo']), ...enCurso];
    $('lista-archivos').replaceChildren(...filas.map(([nombre, texto, clase]) => {
      const item = crear('li');
      item.append(crear('span', nombre, 'nombre'), crear('span', texto, `estado-archivo ${clase}`));
      return item;
    }));
    $('boton-limpiar').disabled = estado.libros.length === 0;
  }

  async function leerUno(archivo) {
    try {
      return { libro: lectura.leerLibro(XLSX, await archivo.arrayBuffer(), archivo.name) };
    } catch (error) {
      const mensaje = error instanceof lectura.ErrorDeLectura ? error.message : `No se pudo leer "${archivo.name}". (${error.message})`;
      return { error: { nombre: archivo.name, mensaje } };
    }
  }

  /** Lee uno por uno para mostrar avance: un consolidado de 80 mil filas tarda varios segundos. */
  function agregarLibro(libro) {
    const reemplaza = estado.libros.some((l) => l.archivo === libro.archivo);
    actualizarEstado({
      libros: [...estado.libros.filter((l) => l.archivo !== libro.archivo), libro],
      montoPorHoja: sinCorreccionesDe(libro.archivo),
    });
    return reemplaza ? `"${libro.archivo}" ya estaba cargado: se reemplazó por el nuevo. Si son dos archivos distintos, renombre uno.` : null;
  }

  async function cargarArchivos(archivos) {
    if (archivos.length === 0 || estado.ocupado) return;
    if (estado.esEjemplo) quitarArchivos();
    mostrarMensajes([]);
    marcarOcupado(true);
    const errores = [];
    const avisos = [];
    for (const [i, archivo] of archivos.entries()) {
      const pendientes = archivos.slice(i + 1).map((a) => [a.name, 'en cola', '']);
      pintarListaArchivos([[archivo.name, 'leyendo', 'leyendo'], ...pendientes]);
      await esperarPintado();
      const { libro, error } = await leerUno(archivo);
      if (error) errores.push(error);
      else avisos.push(agregarLibro(libro));
    }
    pintarListaArchivos(errores.map((e) => [e.nombre, 'no se pudo leer', 'error']));
    mostrarMensajes([...errores.map((e) => e.mensaje), ...avisos.filter(Boolean)]);
    await validarYPintar();
    marcarOcupado(false);
  }

  async function validarYPintar() {
    if (estado.libros.length === 0) {
      $('resultados').hidden = true;
      return;
    }
    $('resultados').hidden = false;
    $('cifra-riesgo').textContent = 'Revisando…';
    await esperarPintado();
    try {
      actualizarEstado({ resultado: validaciones.validar(estado.libros, { montoPorHoja: estado.montoPorHoja }) });
      pintarResultado();
    } catch (error) {
      $('cifra-riesgo').textContent = '—';
      mostrarMensajes([`No se pudo completar la revisión: ${error.message}. Quite el último archivo cargado y vuelva a intentarlo.`]);
    }
  }

  function quitarArchivos() {
    actualizarEstado({ ...ESTADO_INICIAL });
    $('archivos').value = '';
    document.body.classList.remove('modo-demo');
    pintarListaArchivos([]);
    mostrarMensajes([]);
    $('resultados').hidden = true;
  }

  async function cargarEjemplo() {
    if (estado.ocupado) return;
    quitarArchivos();
    document.body.classList.add('modo-demo');
    const libros = ejemplo.crearArchivosDeEjemplo(XLSX).map((a) => lectura.leerLibro(XLSX, a.contenido, a.nombre));
    actualizarEstado({ libros, esEjemplo: true });
    pintarListaArchivos([]);
    await validarYPintar();
  }

  /* ---------- Resultado ---------- */

  function celda(texto, clase) {
    return crear('td', texto, clase);
  }

  function pintarCifras(resultado) {
    const { resumen } = resultado;
    const cifra = $('cifra-riesgo');
    cifra.textContent = soles.format(resumen.enRiesgo);
    cifra.classList.toggle('sin-riesgo', resumen.enRiesgo === 0);
    const altos = resultado.hallazgos.filter((h) => h.severidad === 'alta').length;
    const pares = [
      ['Archivos', resumen.archivos],
      ['Hojas revisadas', resumen.hojas],
      ['Oculto en filas', soles.format(resumen.montoOculto)],
      ['Hallazgos altos', entero.format(altos)],
      ...(resumen.montoEnHojasCopiadas ? [['En hojas copiadas', soles.format(resumen.montoEnHojasCopiadas)]] : []),
    ];
    $('cifras-secundarias').replaceChildren(...pares.map(([termino, valor]) => {
      const grupo = crear('div');
      grupo.append(crear('dt', termino), crear('dd', valor));
      return grupo;
    }));
  }

  function luz(semaforo) {
    return crear('span', TEXTO_SEMAFORO[semaforo], `luz ${semaforo}`);
  }

  function selectorDeMonto(hoja) {
    const select = crear('select');
    select.setAttribute('aria-label', `Columna de monto de ${hoja.hoja}`);
    const opciones = [[-1, '(ninguna)'], ...hoja.encabezado.flatMap((nombre, i) => (nombre ? [[i, nombre]] : []))];
    opciones.forEach(([valor, texto]) => {
      const opcion = crear('option', texto);
      opcion.value = String(valor);
      opcion.selected = valor === hoja.indiceMonto;
      select.append(opcion);
    });
    select.dataset.clave = hoja.clave;
    select.addEventListener('change', async () => {
      if (estado.ocupado) return;
      actualizarEstado({ montoPorHoja: { ...estado.montoPorHoja, [hoja.clave]: Number(select.value) } });
      marcarOcupado(true);
      await validarYPintar();
      marcarOcupado(false);
      // La tabla se vuelve a pintar entera: el foco regresa al mismo selector para quien usa teclado.
      const mismo = [...$('tabla-hojas').querySelectorAll('select')].find((s) => s.dataset.clave === hoja.clave);
      if (mismo) mismo.focus();
    });
    return select;
  }

  function filaDeArchivo(archivo) {
    const tr = crear('tr', null, 'fila-archivo');
    const enRiesgo = archivo.enRiesgo > 0 ? ` · ${soles.format(archivo.enRiesgo)} en riesgo` : '';
    const td = celda(`${archivo.archivo}${enRiesgo}`);
    td.colSpan = 6;
    const estadoTd = celda();
    estadoTd.append(luz(archivo.semaforo));
    tr.append(estadoTd, td);
    return tr;
  }

  function filaDeHoja(hoja) {
    const tr = crear('tr', null, 'fila-hoja');
    const estadoTd = celda();
    estadoTd.append(luz(hoja.semaforo));
    const nombre = celda(hoja.hoja);
    if (hoja.oculta) nombre.append(crear('span', 'oculta', 'oculta-tag'));
    const monto = celda(hoja.tabular ? null : '—');
    if (hoja.tabular) monto.append(selectorDeMonto(hoja));
    tr.append(
      estadoTd, nombre, monto,
      celda(entero.format(hoja.filasConDatos), 'num'),
      celda(hoja.columnaMonto ? soles.format(hoja.totales.real) : '—', 'num'),
      celda(hoja.totales.oculto ? soles.format(hoja.totales.oculto) : '—', 'num'),
      celda(hoja.hallazgos, 'num'),
    );
    return tr;
  }

  function pintarHojas(resultado) {
    const filas = resultado.archivos.flatMap((archivo) => [
      filaDeArchivo(archivo),
      ...resultado.hojas.filter((h) => h.archivo === archivo.archivo).map(filaDeHoja),
    ]);
    $('tabla-hojas').tBodies[0].replaceChildren(...filas);
  }

  function llenarFiltro(id, opciones, etiquetaTodos) {
    const select = $(id);
    const previo = select.value;
    const nodos = [[TODOS, etiquetaTodos], ...opciones].map(([valor, texto]) => {
      const opcion = crear('option', texto);
      opcion.value = valor;
      return opcion;
    });
    select.replaceChildren(...nodos);
    if (opciones.some(([valor]) => valor === previo)) select.value = previo;
  }

  function hallazgosFiltrados() {
    const severidades = SEVERIDADES_POR_FILTRO[$('filtro-severidad').value];
    const tipo = $('filtro-tipo').value;
    const archivo = $('filtro-archivo').value;
    return estado.resultado.hallazgos
      .filter((h) => severidades.includes(h.severidad) && (tipo === TODOS || h.tipo === tipo) && (archivo === TODOS || h.archivo === archivo))
      .sort((a, b) => ORDEN_SEVERIDAD[a.severidad] - ORDEN_SEVERIDAD[b.severidad]);
  }

  function filaDeHallazgo(h) {
    const tr = crear('tr');
    const tipo = celda();
    tipo.append(crear('span', validaciones.ETIQUETAS[h.tipo], `etiqueta ${h.severidad}`));
    tr.append(
      tipo,
      celda(`${h.archivo} · ${h.hoja}`),
      celda(h.fila === null ? '—' : h.fila, 'num'),
      celda(h.clave || '—'),
      celda(h.detalle, 'detalle'),
      celda(h.monto > 0 ? soles.format(h.monto) : '—', 'num'),
    );
    return tr;
  }

  function pintarDetalle() {
    const visibles = hallazgosFiltrados();
    $('conteo-detalle').textContent = `(${entero.format(visibles.length)})`;
    const filas = visibles.slice(0, MAXIMO_FILAS_EN_PANTALLA).map(filaDeHallazgo);
    if (filas.length === 0) {
      const vacio = celda('No hay hallazgos con este filtro.', 'vacio');
      vacio.colSpan = 6;
      filas.push(crear('tr'));
      filas[0].append(vacio);
    }
    $('tabla-hallazgos').tBodies[0].replaceChildren(...filas);
    const recortado = visibles.length > MAXIMO_FILAS_EN_PANTALLA;
    $('aviso-recorte').hidden = !recortado;
    $('aviso-recorte').textContent = recortado
      ? `Se muestran los primeros ${MAXIMO_FILAS_EN_PANTALLA}. La lista completa está en el Excel revisado y en el CSV.`
      : '';
  }

  function pintarResultado() {
    const { resultado } = estado;
    $('aviso-demo').hidden = !estado.esEjemplo;
    pintarCifras(resultado);
    pintarHojas(resultado);
    llenarFiltro('filtro-tipo', Object.keys(resultado.resumen.porTipo).map((t) => [t, validaciones.ETIQUETAS[t]]), 'Todos');
    llenarFiltro('filtro-archivo', resultado.archivos.map((a) => [a.archivo, a.archivo]), 'Todos');
    pintarDetalle();
  }

  /* ---------- Descargas ---------- */

  function descargarCsv() {
    // Siempre completo, como el Excel: un filtro en pantalla no debe dejar hallazgos fuera del archivo.
    const contenido = `﻿${validaciones.hallazgosACsv(estado.resultado.hallazgos)}`;
    const url = URL.createObjectURL(new Blob([contenido], { type: 'text/csv;charset=utf-8' }));
    const enlace = crear('a');
    enlace.href = url;
    enlace.download = 'hallazgos-consolidados.csv';
    document.body.append(enlace);
    enlace.click();
    enlace.remove();
    // Revocar en el mismo instante puede cancelar la descarga en Firefox y Safari.
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function descargarExcel() {
    try {
      const libro = exportar.crearLibroDeResultado(XLSX, estado.libros, estado.resultado);
      XLSX.writeFile(libro, 'consolidado-revisado.xlsx', { compression: true });
    } catch (error) {
      mostrarMensajes([`No se pudo generar el Excel revisado: ${error.message}`]);
    }
  }

  /* ---------- Arrastrar y soltar ---------- */

  function prepararArrastre() {
    const zona = $('zona-carga');
    ['dragenter', 'dragover'].forEach((evento) => zona.addEventListener(evento, () => zona.classList.add('arrastrando')));
    ['dragleave', 'drop'].forEach((evento) => zona.addEventListener(evento, () => zona.classList.remove('arrastrando')));
    // Fuera de la zona, soltar un archivo no debe abrirlo en la pestaña y perder lo cargado.
    window.addEventListener('dragover', (e) => { if (!zona.contains(e.target)) e.preventDefault(); });
    window.addEventListener('drop', (e) => { if (!zona.contains(e.target)) e.preventDefault(); });
  }

  function iniciar() {
    if (!XLSX) {
      mostrarMensajes(['Esta copia no incluye el lector de Excel (vendor/xlsx.full.min.js). Sin él no se pueden revisar filas ocultas.']);
      $('archivos').disabled = true;
      $('boton-ejemplo').disabled = true;
      return;
    }
    prepararArrastre();
    $('archivos').addEventListener('change', (e) => {
      const archivos = [...e.target.files];
      e.target.value = ''; // permite volver a elegir el mismo archivo después de corregirlo
      cargarArchivos(archivos);
    });
    $('boton-limpiar').addEventListener('click', quitarArchivos);
    $('boton-ejemplo').addEventListener('click', () => { cargarEjemplo(); });
    ['filtro-severidad', 'filtro-tipo', 'filtro-archivo'].forEach((id) => $(id).addEventListener('change', pintarDetalle));
    $('boton-excel').addEventListener('click', descargarExcel);
    $('boton-csv').addEventListener('click', descargarCsv);
    $('boton-imprimir').addEventListener('click', () => window.print());
    const pideDemo = new URLSearchParams(window.location.search).get('demo') === '1' || window.location.hash === '#demo';
    if (pideDemo) cargarEjemplo();
  }

  iniciar();
})();
