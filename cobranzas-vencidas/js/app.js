/* Interfaz: carga el Excel, calcula la antigüedad y muestra prioridad, tramos, hallazgos y descargas. */
(function () {
  'use strict';
  const { lectura, antiguedad, exportar, ejemplo } = window.CobranzasVencidas;
  const XLSX = window.XLSX;
  const TODOS = '';
  const PAUSA_PARA_PINTAR_MS = 30;
  const MAXIMO_FILAS_EN_PANTALLA = 500; // el resto va completo en el Excel y el CSV
  const AVISO_COPIADO_MS = 1500;
  const SEVERIDADES_POR_FILTRO = Object.freeze({ 'alta-media': ['alta', 'media'], alta: ['alta'], '': ['alta', 'media', 'baja'] });
  const ORDEN_SEVERIDAD = Object.freeze({ alta: 0, media: 1, baja: 2 });
  const CLASE_POR_TRAMO = Object.freeze({ VENCIDA_0_30: 't0', VENCIDA_31_60: 't1', VENCIDA_61_90: 't2', VENCIDA_MAS_90: 't3' });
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

  /** Mientras se lee o se calcula, no se aceptan otros archivos ni la demo. */
  function marcarOcupado(ocupado) {
    actualizarEstado({ ocupado });
    ['archivos', 'boton-ejemplo', 'boton-limpiar'].forEach((id) => { $(id).disabled = ocupado; });
    if (!ocupado) $('boton-limpiar').disabled = estado.libro === null;
    $('zona-carga').classList.toggle('deshabilitada', ocupado);
  }

  /** Deja que el navegador pinte antes de un trabajo largo. Con setTimeout, no con requestAnimationFrame: en segundo plano este último no se dispara. */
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

  function leerOpciones() {
    const textoDias = $('dias-credito').value.trim();
    const dias = Number(textoDias);
    return {
      fechaDeCorte: fechaDesdeInput($('fecha-corte').value) || undefined,
      // Campo vacío = valor por defecto; Number('') daría 0 y todo quedaría vencido.
      diasDeCreditoPorDefecto: textoDias !== '' && Number.isInteger(dias) && dias >= 0 ? dias : antiguedad.OPCIONES_POR_DEFECTO.diasDeCreditoPorDefecto,
    };
  }

  function datosDeEmpresa() {
    const empresa = $('nombre-empresa').value.trim();
    return empresa ? { empresa } : {};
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
    // El resultado anterior se descarta antes de leer: si algo falla, no debe quedar un Excel viejo detrás de los botones.
    actualizarEstado({ libro: null, resultado: null, esEjemplo: false });
    $('resultados').hidden = true;
    await esperarPintado();
    try {
      const libro = lectura.leerLibro(XLSX, await archivo.arrayBuffer(), archivo.name);
      actualizarEstado({ libro, esEjemplo: false });
      pintarListaArchivo(archivo.name, describirLibro(libro), 'listo');
      await analizarYPintar();
    } catch (error) {
      actualizarEstado({ libro: null, resultado: null });
      pintarListaArchivo(archivo.name, 'no se pudo leer', 'error');
      $('resultados').hidden = true;
      mostrarMensajes([error instanceof lectura.ErrorDeLectura ? error.message : `No se pudo leer "${archivo.name}". (${error.message})`]);
    }
    marcarOcupado(false);
  }

  function describirLibro(libro) {
    const facturas = `${libro.facturas.registros.length} facturas`;
    return libro.cobros ? `${facturas}, ${libro.cobros.registros.length} cobros` : `${facturas}, sin hoja de cobros`;
  }

  async function analizarYPintar() {
    if (!estado.libro) {
      $('resultados').hidden = true;
      return;
    }
    $('resultados').hidden = false;
    $('cifra-vencida').textContent = 'Calculando…';
    await esperarPintado();
    try {
      actualizarEstado({ resultado: antiguedad.analizar(estado.libro, leerOpciones()) });
      pintarResultado();
    } catch (error) {
      actualizarEstado({ resultado: null });
      $('resultados').hidden = true;
      mostrarMensajes([`No se pudo completar el cálculo: ${error.message}.`]);
    }
  }

  function quitarArchivo() {
    actualizarEstado({ ...ESTADO_INICIAL });
    $('archivos').value = '';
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
      // La demo tiene un corte fijo para que las cifras no cambien con el calendario.
      $('fecha-corte').value = fechaParaInput(ejemplo.FECHA_DE_CORTE);
      if (!$('nombre-empresa').value) $('nombre-empresa').value = 'Distribuidora Mantaro (ficticio)';
      actualizarEstado({ libro, esEjemplo: true });
      pintarListaArchivo(archivo.nombre, describirLibro(libro), 'listo');
      await analizarYPintar();
    } catch (error) {
      mostrarMensajes([`No se pudo cargar el ejemplo: ${error.message}`]);
    }
    marcarOcupado(false);
  }

  async function recalcular() {
    if (!estado.libro || estado.ocupado) return;
    marcarOcupado(true);
    await analizarYPintar();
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
    const cifra = $('cifra-vencida');
    cifra.textContent = soles.format(resumen.carteraVencida);
    cifra.classList.toggle('sin-vencidas', resumen.carteraVencida === 0);
    $('leyenda-vencida').textContent = `vencido al ${antiguedad.fechaCorta(resumen.fechaDeCorte)} · ${resumen.porcentajeVencido.toFixed(1)} % de lo facturado`;
    const pares = [
      ['Facturado', soles.format(resumen.totalFacturado)],
      ['Cobrado', resumen.hayCobros ? soles.format(resumen.cobrado) : 'sin hoja de cobros'],
      ['Por cobrar', soles.format(resumen.porCobrar)],
      ['Clientes', entero.format(resumen.clientes)],
    ];
    $('cifras-secundarias').replaceChildren(...pares.map(([termino, valor]) => {
      const grupo = crear('div');
      grupo.append(crear('dt', termino), crear('dd', valor));
      return grupo;
    }));
  }

  function pintarTramos(resumen) {
    $('tramos').replaceChildren(...antiguedad.TRAMOS.map((t) => {
      const dl = crear('dl', null, `tramo ${CLASE_POR_TRAMO[t.tipo]}`);
      dl.append(crear('dt', antiguedad.ETIQUETAS[t.tipo]), crear('dd', soles.format(resumen.porTramo[t.tipo])));
      return dl;
    }));
  }

  function pintarNotas(resultado) {
    const { resumen } = resultado;
    const notas = [...resultado.avisos];
    if (!resumen.hayCobros) notas.push('No se cargó hoja de cobros: toda factura cuenta como pendiente hasta que la marque pagada.');
    if (resumen.facturasPosteriores) notas.push(`${resumen.facturasPosteriores} facturas emitidas después del corte no entran en el cálculo.`);
    if (resumen.cobrosPosteriores) notas.push(`${resumen.cobrosPosteriores} cobros con fecha posterior al corte no se aplicaron.`);
    if (resumen.filasDescartadas) notas.push(`${resumen.filasDescartadas} filas descartadas por datos inválidos: el total puede estar incompleto. Vea el detalle arriba.`);
    $('notas').replaceChildren(...notas.map((n) => crear('li', n)));
  }

  async function copiarRecordatorio(cliente, boton) {
    const texto = antiguedad.textoDeRecordatorio(cliente, datosDeEmpresa());
    try {
      await navigator.clipboard.writeText(texto);
      boton.textContent = 'Copiado';
      boton.classList.add('copiado');
      setTimeout(() => {
        boton.textContent = 'Copiar recordatorio';
        boton.classList.remove('copiado');
      }, AVISO_COPIADO_MS);
    } catch (error) {
      // Sin permiso de portapapeles (iframe o navegador antiguo): el texto queda en pantalla para copiarlo a mano.
      mostrarTextoParaCopiar(texto);
    }
  }

  function mostrarTextoParaCopiar(texto) {
    const caja = $('texto-copiar');
    caja.value = texto;
    caja.hidden = false;
    caja.focus();
    caja.select();
  }

  function filaDePrioridad(cliente, orden) {
    const tr = crear('tr');
    const boton = crear('button', 'Copiar recordatorio', 'copiar');
    boton.type = 'button';
    boton.addEventListener('click', () => copiarRecordatorio(cliente, boton));
    const accion = celda();
    accion.append(boton);
    tr.append(
      celda(orden, 'num'),
      celda(cliente.cliente),
      celda(soles.format(cliente.vencido), 'num'),
      celda(entero.format(cliente.diasMaximo), 'num'),
      celda(cliente.comprobantesVencidos.map((c) => c.comprobante).join(', '), 'comprobantes'),
      accion,
    );
    return tr;
  }

  function pintarPrioridad(resultado) {
    const filas = resultado.prioridad.map((c, i) => filaDePrioridad(c, i + 1));
    $('tabla-prioridad').tBodies[0].replaceChildren(...(filas.length ? filas : [filaVacia(6, 'Nadie tiene saldo vencido al corte.')]));
  }

  function pintarAntiguedad(resultado) {
    const monto = (valor) => celda(valor ? soles.format(valor) : '—', 'num');
    const filas = resultado.porCliente.map((c) => {
      const tr = crear('tr');
      tr.append(celda(c.cliente), monto(c.alDia), monto(c.tramo0a30), monto(c.tramo31a60), monto(c.tramo61a90), monto(c.tramoMas90), monto(c.vencido));
      return tr;
    });
    const { porTramo, carteraVencida } = resultado.resumen;
    const alDia = resultado.porCliente.reduce((s, c) => s + c.alDia, 0);
    const total = crear('tr', null, 'total');
    total.append(celda('TOTAL'), monto(alDia), monto(porTramo.VENCIDA_0_30), monto(porTramo.VENCIDA_31_60), monto(porTramo.VENCIDA_61_90), monto(porTramo.VENCIDA_MAS_90), monto(carteraVencida));
    $('tabla-antiguedad').tBodies[0].replaceChildren(...filas, total);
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
    return estado.resultado.hallazgos
      .filter((h) => severidades.includes(h.severidad) && (tipo === TODOS || h.tipo === tipo))
      .sort((a, b) => ORDEN_SEVERIDAD[a.severidad] - ORDEN_SEVERIDAD[b.severidad] || b.monto - a.monto);
  }

  function filaDeHallazgo(h) {
    const tr = crear('tr');
    const tipo = celda();
    tipo.append(crear('span', antiguedad.ETIQUETAS[h.tipo], `etiqueta ${h.severidad}`));
    tr.append(
      tipo,
      celda(h.cliente || '—'),
      celda(h.comprobante || '—'),
      celda(h.dias === null ? '—' : entero.format(h.dias), 'num'),
      celda(h.detalle, 'detalle'),
      celda(h.monto > 0 ? soles.format(h.monto) : '—', 'num'),
    );
    return tr;
  }

  function pintarDetalle() {
    const visibles = hallazgosFiltrados();
    $('conteo-detalle').textContent = `(${entero.format(visibles.length)})`;
    const filas = visibles.slice(0, MAXIMO_FILAS_EN_PANTALLA).map(filaDeHallazgo);
    $('tabla-hallazgos').tBodies[0].replaceChildren(...(filas.length ? filas : [filaVacia(6, 'No hay hallazgos con este filtro.')]));
    const recortado = visibles.length > MAXIMO_FILAS_EN_PANTALLA;
    $('aviso-recorte').hidden = !recortado;
    $('aviso-recorte').textContent = recortado ? `Se muestran los primeros ${MAXIMO_FILAS_EN_PANTALLA}. La lista completa está en el Excel y en el CSV.` : '';
  }

  function pintarResultado() {
    const { resultado } = estado;
    $('aviso-demo').hidden = !estado.esEjemplo;
    pintarCifras(resultado.resumen);
    pintarTramos(resultado.resumen);
    pintarNotas(resultado);
    pintarPrioridad(resultado);
    pintarAntiguedad(resultado);
    llenarFiltro('filtro-tipo', Object.keys(resultado.resumen.porTipo).map((t) => [t, antiguedad.ETIQUETAS[t]]), 'Todos');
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
    // Revocar en el mismo instante puede cancelar la descarga en Firefox y Safari.
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function descargarCsv() {
    // Siempre completo: un filtro en pantalla no debe dejar hallazgos fuera del archivo.
    descargar(`﻿${antiguedad.hallazgosACsv(estado.resultado.hallazgos)}`, 'hallazgos-cobranzas.csv', 'text/csv;charset=utf-8');
  }

  function descargarExcel() {
    try {
      const libro = exportar.crearLibroDeResultado(XLSX, estado.resultado, datosDeEmpresa());
      XLSX.writeFile(libro, 'cobranzas-vencidas.xlsx', { compression: true });
    } catch (error) {
      mostrarMensajes([`No se pudo generar el Excel: ${error.message}`]);
    }
  }

  /* ---------- Arrastrar y soltar ---------- */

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
      e.target.value = ''; // permite volver a elegir el mismo archivo después de corregirlo
      cargarArchivo(archivo);
    });
    $('boton-limpiar').addEventListener('click', quitarArchivo);
    $('boton-ejemplo').addEventListener('click', () => { cargarEjemplo(); });
    ['fecha-corte', 'dias-credito'].forEach((id) => $(id).addEventListener('change', () => { recalcular(); }));
    ['filtro-severidad', 'filtro-tipo'].forEach((id) => $(id).addEventListener('change', pintarDetalle));
    $('boton-excel').addEventListener('click', descargarExcel);
    $('boton-csv').addEventListener('click', descargarCsv);
    $('boton-imprimir').addEventListener('click', () => window.print());
    const pideDemo = new URLSearchParams(window.location.search).get('demo') === '1' || window.location.hash === '#demo';
    if (pideDemo) cargarEjemplo();
  }

  iniciar();
})();
