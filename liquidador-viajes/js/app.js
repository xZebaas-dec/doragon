/* Interfaz: carga el Excel de viajes, liquida y muestra margen, facturación, tablas y hallazgos. */
(function () {
  'use strict';
  const { lectura, liquidacion, exportar, ejemplo } = window.LiquidadorViajes;
  const XLSX = window.XLSX;
  const TODOS = '';
  const PAUSA_PARA_PINTAR_MS = 30;
  const MAXIMO_FILAS_EN_PANTALLA = 500;
  const SEVERIDADES_POR_FILTRO = Object.freeze({ 'alta-media': ['alta', 'media'], alta: ['alta'], '': ['alta', 'media', 'baja'] });
  const ORDEN_SEVERIDAD = Object.freeze({ alta: 0, media: 1, baja: 2 });
  const soles = new Intl.NumberFormat('es-PE', { style: 'currency', currency: 'PEN' });
  const entero = new Intl.NumberFormat('es-PE');

  const ESTADO_INICIAL = Object.freeze({ libro: null, resultado: null, esEjemplo: false, ocupado: false });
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

  function marcarOcupado(ocupado) {
    actualizarEstado({ ocupado });
    ['archivos', 'boton-ejemplo', 'boton-limpiar'].forEach((id) => { $(id).disabled = ocupado; });
    if (!ocupado) $('boton-limpiar').disabled = estado.libro === null;
    $('zona-carga').classList.toggle('deshabilitada', ocupado);
  }

  /** setTimeout y no requestAnimationFrame: en una pestaña en segundo plano este último no se dispara. */
  function esperarPintado() {
    return new Promise((resolver) => setTimeout(resolver, PAUSA_PARA_PINTAR_MS));
  }

  /* ---------- Ajustes ---------- */

  function fechaDesdeInput(valor) {
    const partes = String(valor || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
    return partes ? new Date(Number(partes[1]), Number(partes[2]) - 1, Number(partes[3])) : null;
  }

  function fechaParaInput(fecha) {
    const dosDigitos = (n) => String(n).padStart(2, '0');
    return `${fecha.getFullYear()}-${dosDigitos(fecha.getMonth() + 1)}-${dosDigitos(fecha.getDate())}`;
  }

  function numeroDeCampo(id, porDefecto) {
    const texto = $(id).value.trim();
    const valor = Number(texto);
    return texto !== '' && Number.isFinite(valor) && valor >= 0 ? valor : porDefecto;
  }

  function leerOpciones() {
    const base = liquidacion.OPCIONES_POR_DEFECTO;
    return {
      fechaDeCorte: fechaDesdeInput($('fecha-corte').value) || undefined,
      margenMinimoPct: numeroDeCampo('margen-minimo', base.margenMinimoPct),
      diasParaCobrar: numeroDeCampo('dias-cobrar', base.diasParaCobrar),
      conIgv: $('con-igv').value === '1',
    };
  }

  /* ---------- Carga ---------- */

  function pintarListaArchivo(nombre, texto, clase) {
    const lista = $('lista-archivos');
    if (!nombre) {
      lista.replaceChildren();
      return;
    }
    const item = crear('li');
    item.append(crear('span', nombre, 'nombre'), crear('span', texto, `estado-archivo ${clase}`));
    lista.replaceChildren(item);
  }

  async function cargarArchivo(archivo) {
    if (!archivo || estado.ocupado) return;
    if (estado.esEjemplo) quitarArchivo();
    mostrarMensajes([]);
    marcarOcupado(true);
    pintarListaArchivo(archivo.name, 'leyendo…', '');
    actualizarEstado({ libro: null, resultado: null, esEjemplo: false });
    $('resultados').hidden = true;
    await esperarPintado();
    try {
      const libro = lectura.leerLibro(XLSX, await archivo.arrayBuffer(), archivo.name);
      actualizarEstado({ libro });
      pintarListaArchivo(archivo.name, `${libro.viajes.registros.length} viajes en "${libro.hoja}"`, 'listo');
      await liquidarYPintar();
    } catch (error) {
      pintarListaArchivo(archivo.name, 'no se pudo leer', 'error');
      mostrarMensajes([error instanceof lectura.ErrorDeLectura ? error.message : `No se pudo leer "${archivo.name}". (${error.message})`]);
    }
    marcarOcupado(false);
  }

  async function liquidarYPintar() {
    if (!estado.libro) {
      $('resultados').hidden = true;
      return;
    }
    $('resultados').hidden = false;
    $('cifra-margen').textContent = 'Calculando…';
    await esperarPintado();
    try {
      actualizarEstado({ resultado: liquidacion.liquidar(estado.libro, leerOpciones()) });
      pintarResultado();
    } catch (error) {
      actualizarEstado({ resultado: null });
      $('resultados').hidden = true;
      mostrarMensajes([`No se pudo completar la liquidación: ${error.message}.`]);
    }
  }

  function quitarArchivo() {
    actualizarEstado({ ...ESTADO_INICIAL });
    $('archivos').value = '';
    $('fecha-corte').value = fechaParaInput(new Date()); // la demo fija otro corte; un archivo real vuelve a hoy
    document.body.classList.remove('modo-demo');
    pintarListaArchivo(null);
    mostrarMensajes([]);
    $('resultados').hidden = true;
  }

  async function cargarEjemplo() {
    if (estado.ocupado) return;
    quitarArchivo();
    document.body.classList.add('modo-demo');
    marcarOcupado(true);
    try {
      const [archivo] = ejemplo.crearArchivosDeEjemplo(XLSX);
      const libro = lectura.leerLibro(XLSX, archivo.contenido, archivo.nombre);
      $('fecha-corte').value = fechaParaInput(ejemplo.FECHA_DE_CORTE);
      actualizarEstado({ libro, esEjemplo: true });
      pintarListaArchivo(archivo.nombre, `${libro.viajes.registros.length} viajes en "${libro.hoja}"`, 'listo');
      await liquidarYPintar();
    } catch (error) {
      mostrarMensajes([`No se pudo cargar el ejemplo: ${error.message}`]);
    }
    marcarOcupado(false);
  }

  async function recalcular() {
    if (!estado.libro || estado.ocupado) return;
    marcarOcupado(true);
    await liquidarYPintar();
    marcarOcupado(false);
  }

  /* ---------- Resultado ---------- */

  function celda(texto, clase) {
    return crear('td', texto, clase);
  }

  function filaVacia(columnas, texto) {
    const tr = crear('tr');
    const td = celda(texto, 'vacio');
    td.colSpan = columnas;
    tr.append(td);
    return tr;
  }

  function pintarCifras(resumen) {
    const cifra = $('cifra-margen');
    cifra.textContent = soles.format(resumen.margenNeto);
    cifra.classList.toggle('negativo', resumen.margenNeto < 0);
    cifra.classList.toggle('positivo', resumen.margenNeto > 0);
    $('leyenda-margen').textContent = `margen neto al ${liquidacion.fechaCorta(resumen.fechaDeCorte)} · ${resumen.margenPct.toFixed(1)} % del flete`;
    const pares = [
      ['Viajes', entero.format(resumen.viajes) + (resumen.viajesSinFlete ? ` (${resumen.viajesSinFlete} sin flete)` : '')],
      ['Flete sin IGV', soles.format(resumen.fleteTotal)],
      ['Gastos', soles.format(resumen.gastosTotal)],
      ['Por cobrar', soles.format(resumen.porCobrar)],
    ];
    $('cifras-secundarias').replaceChildren(...pares.map(([termino, valor]) => {
      const grupo = crear('div');
      grupo.append(crear('dt', termino), crear('dd', valor));
      return grupo;
    }));
  }

  function pintarFacturacion(resumen) {
    const faltante = resumen.detraccionEsperadaCobrada - resumen.detraccionDepositada;
    const bloques = [
      ['Total a cobrar con IGV', soles.format(resumen.totalConIgv), false],
      ['Detracción de lo cobrado', soles.format(resumen.detraccionEsperadaCobrada), false],
      ['Detracción depositada', soles.format(resumen.detraccionDepositada), faltante > 0.5],
      ['Cobrado', soles.format(resumen.cobrado), false],
    ];
    $('facturacion').replaceChildren(...bloques.map(([termino, valor, alerta]) => {
      const dl = crear('dl', null, `tramo${alerta ? ' alerta' : ''}`);
      dl.append(crear('dt', termino), crear('dd', valor));
      return dl;
    }));
  }

  function pintarNotas(resultado) {
    const notas = [...resultado.avisos];
    if (resultado.resumen.filasDescartadas) notas.push(`${resultado.resumen.filasDescartadas} filas descartadas por datos inválidos: el total puede estar incompleto.`);
    if (resultado.resumen.viajesPosteriores) notas.push(`${resultado.resumen.viajesPosteriores} viajes con fecha posterior al corte no entran en la liquidación.`);
    if (resultado.resumen.celdasIgnoradas) notas.push(`${resultado.resumen.celdasIgnoradas} celdas de gasto o cobro con texto ("-", "pendiente") se tomaron como vacías.`);
    if (!resultado.resumen.conIgv) notas.push('Régimen sin IGV: el total a cobrar es el flete y la detracción se calcula sobre él.');
    $('notas').replaceChildren(...notas.map((n) => crear('li', n)));
  }

  function pintarAgrupada(idTabla, grupos, campo) {
    const monto = (v) => celda(soles.format(v), 'num');
    const pct = (v) => celda(v === null ? '—' : `${v.toFixed(1)} %`, 'num');
    const filas = grupos.map((g) => {
      const tr = crear('tr');
      tr.append(celda(g[campo]), celda(entero.format(g.viajes), 'num'), monto(g.flete), monto(g.gastos), monto(g.margen), pct(g.margenPct));
      return tr;
    });
    const sumar = (k) => grupos.reduce((s, g) => s + g[k], 0);
    const flete = sumar('flete');
    const margen = sumar('margen');
    const total = crear('tr', null, 'total');
    total.append(celda('TOTAL'), celda(entero.format(sumar('viajes')), 'num'), monto(flete), monto(sumar('gastos')), monto(margen), pct(flete ? (margen / flete) * 100 : null));
    $(idTabla).tBodies[0].replaceChildren(...filas, total);
  }

  function llenarFiltro(id, opciones, etiquetaTodos) {
    const select = $(id);
    const previo = select.value;
    select.replaceChildren(...[[TODOS, etiquetaTodos], ...opciones].map(([valor, texto]) => {
      const opcion = crear('option', texto);
      opcion.value = valor;
      return opcion;
    }));
    if (opciones.some(([valor]) => valor === previo)) select.value = previo;
  }

  function hallazgosFiltrados() {
    const severidades = SEVERIDADES_POR_FILTRO[$('filtro-severidad').value];
    const tipo = $('filtro-tipo').value;
    const placa = $('filtro-placa').value;
    return estado.resultado.hallazgos
      .filter((h) => severidades.includes(h.severidad) && (tipo === TODOS || h.tipo === tipo) && (placa === TODOS || h.placa === placa))
      .sort((a, b) => ORDEN_SEVERIDAD[a.severidad] - ORDEN_SEVERIDAD[b.severidad] || b.monto - a.monto);
  }

  function filaDeHallazgo(h) {
    const tr = crear('tr');
    const tipo = celda();
    tipo.append(crear('span', liquidacion.ETIQUETAS[h.tipo], `etiqueta ${h.severidad}`));
    tr.append(
      tipo,
      celda(h.fecha ? liquidacion.fechaCorta(h.fecha) : '—'),
      celda(h.placa || '—'),
      celda(h.guia || '—'),
      celda(h.ruta || '—'),
      celda(h.detalle, 'detalle'),
      celda(h.monto > 0 ? soles.format(h.monto) : '—', 'num'),
    );
    return tr;
  }

  function pintarDetalle() {
    const visibles = hallazgosFiltrados();
    $('conteo-detalle').textContent = `(${entero.format(visibles.length)})`;
    const filas = visibles.slice(0, MAXIMO_FILAS_EN_PANTALLA).map(filaDeHallazgo);
    $('tabla-hallazgos').tBodies[0].replaceChildren(...(filas.length ? filas : [filaVacia(7, 'No hay hallazgos con este filtro.')]));
    const recortado = visibles.length > MAXIMO_FILAS_EN_PANTALLA;
    $('aviso-recorte').hidden = !recortado;
    $('aviso-recorte').textContent = recortado ? `Se muestran los primeros ${MAXIMO_FILAS_EN_PANTALLA}. La lista completa está en el Excel y en el CSV.` : '';
  }

  function pintarResultado() {
    const { resultado } = estado;
    $('aviso-demo').hidden = !estado.esEjemplo;
    pintarCifras(resultado.resumen);
    pintarFacturacion(resultado.resumen);
    pintarNotas(resultado);
    pintarAgrupada('tabla-unidades', resultado.porUnidad, 'placa');
    pintarAgrupada('tabla-conductores', resultado.porConductor, 'conductor');
    llenarFiltro('filtro-tipo', Object.keys(resultado.resumen.porTipo).map((t) => [t, liquidacion.ETIQUETAS[t]]), 'Todos');
    llenarFiltro('filtro-placa', resultado.porUnidad.map((u) => [u.placa, u.placa]), 'Todas');
    pintarDetalle();
  }

  /* ---------- Descargas ---------- */

  function descargar(contenido, nombre, tipo) {
    const url = URL.createObjectURL(new Blob([contenido], { type: tipo }));
    const enlace = crear('a');
    enlace.href = url;
    enlace.download = nombre;
    document.body.append(enlace);
    enlace.click();
    enlace.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function descargarCsv() {
    descargar(`﻿${liquidacion.hallazgosACsv(estado.resultado.hallazgos)}`, 'hallazgos-viajes.csv', 'text/csv;charset=utf-8');
  }

  function descargarExcel() {
    try {
      XLSX.writeFile(exportar.crearLibroDeResultado(XLSX, estado.resultado), 'liquidacion-viajes.xlsx', { compression: true });
    } catch (error) {
      mostrarMensajes([`No se pudo generar el Excel: ${error.message}`]);
    }
  }

  function prepararArrastre() {
    const zona = $('zona-carga');
    ['dragenter', 'dragover'].forEach((evento) => zona.addEventListener(evento, () => zona.classList.add('arrastrando')));
    ['dragleave', 'drop'].forEach((evento) => zona.addEventListener(evento, () => zona.classList.remove('arrastrando')));
    window.addEventListener('dragover', (e) => { if (!zona.contains(e.target)) e.preventDefault(); });
    window.addEventListener('drop', (e) => { if (!zona.contains(e.target)) e.preventDefault(); });
  }

  function iniciar() {
    if (!XLSX) {
      mostrarMensajes(['Esta copia no incluye el lector de Excel (vendor/xlsx.full.min.js). Sin él no se puede leer el archivo.']);
      $('archivos').disabled = true;
      $('boton-ejemplo').disabled = true;
      return;
    }
    $('fecha-corte').value = fechaParaInput(new Date());
    prepararArrastre();
    $('archivos').addEventListener('change', (e) => {
      const [archivo] = e.target.files;
      e.target.value = '';
      cargarArchivo(archivo);
    });
    $('boton-limpiar').addEventListener('click', quitarArchivo);
    $('boton-ejemplo').addEventListener('click', () => { cargarEjemplo(); });
    ['fecha-corte', 'margen-minimo', 'dias-cobrar', 'con-igv'].forEach((id) => $(id).addEventListener('change', () => { recalcular(); }));
    ['filtro-severidad', 'filtro-tipo', 'filtro-placa'].forEach((id) => $(id).addEventListener('change', pintarDetalle));
    $('boton-excel').addEventListener('click', descargarExcel);
    $('boton-csv').addEventListener('click', descargarCsv);
    $('boton-imprimir').addEventListener('click', () => window.print());
    const pideDemo = new URLSearchParams(window.location.search).get('demo') === '1' || window.location.hash === '#demo';
    if (pideDemo) cargarEjemplo();
  }

  iniciar();
})();
