/* Interfaz: carga el Excel de producción, costea y muestra sobrecosto, tablas y hallazgos. */
(function () {
  'use strict';
  const { lectura, costeo, exportar, ejemplo } = window.CosteoOrdenes;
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

  function esperarPintado() {
    return new Promise((resolver) => setTimeout(resolver, PAUSA_PARA_PINTAR_MS));
  }

  function numeroDeCampo(id, porDefecto) {
    const texto = $(id).value.trim();
    const valor = Number(texto);
    return texto !== '' && Number.isFinite(valor) && valor >= 0 ? valor : porDefecto;
  }

  function leerOpciones() {
    const base = costeo.OPCIONES_POR_DEFECTO;
    return {
      toleranciaConsumoPct: numeroDeCampo('tolerancia-consumo', base.toleranciaConsumoPct),
      mermaMaximaPct: numeroDeCampo('merma-maxima', base.mermaMaximaPct),
      rendimientoMinimoPct: numeroDeCampo('rendimiento-minimo', base.rendimientoMinimoPct),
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

  function describirLibro(libro) {
    return `${libro.ordenes.registros.length} órdenes, ${libro.consumos.registros.length} consumos, ${libro.estandar.registros.length} filas de estándar`;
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
      pintarListaArchivo(archivo.name, describirLibro(libro), 'listo');
      await costearYPintar();
    } catch (error) {
      pintarListaArchivo(archivo.name, 'no se pudo leer', 'error');
      mostrarMensajes([error instanceof lectura.ErrorDeLectura ? error.message : `No se pudo leer "${archivo.name}". (${error.message})`]);
    }
    marcarOcupado(false);
  }

  async function costearYPintar() {
    if (!estado.libro) {
      $('resultados').hidden = true;
      return;
    }
    $('resultados').hidden = false;
    $('cifra-sobrecosto').textContent = 'Calculando…';
    await esperarPintado();
    try {
      actualizarEstado({ resultado: costeo.costear(estado.libro, leerOpciones()) });
      pintarResultado();
    } catch (error) {
      actualizarEstado({ resultado: null });
      $('resultados').hidden = true;
      mostrarMensajes([`No se pudo completar el costeo: ${error.message}.`]);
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
      actualizarEstado({ libro, esEjemplo: true });
      pintarListaArchivo(archivo.nombre, describirLibro(libro), 'listo');
      await costearYPintar();
    } catch (error) {
      mostrarMensajes([`No se pudo cargar el ejemplo: ${error.message}`]);
    }
    marcarOcupado(false);
  }

  async function recalcular() {
    if (!estado.libro || estado.ocupado) return;
    marcarOcupado(true);
    await costearYPintar();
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

  function montoConSigno(valor) {
    if (valor === null || valor === undefined) return celda('—', 'num');
    return celda(soles.format(valor), `num ${valor > 0 ? 'positivo' : valor < 0 ? 'negativo' : ''}`);
  }

  function pintarCifras(resumen) {
    const cifra = $('cifra-sobrecosto');
    cifra.textContent = soles.format(resumen.sobrecostoTotal);
    cifra.classList.toggle('positivo', resumen.sobrecostoTotal > 0);
    cifra.classList.toggle('negativo', resumen.sobrecostoTotal < 0);
    const pct = resumen.costoEstandar > 0 ? (resumen.sobrecostoTotal / resumen.costoEstandar) * 100 : 0;
    $('leyenda-sobrecosto').textContent = `${resumen.sobrecostoTotal >= 0 ? 'sobrecosto' : 'ahorro'} frente al estándar · ${Math.abs(pct).toFixed(1)} % del costo estándar`;
    const pares = [
      ['Órdenes costeadas', `${entero.format(resumen.ordenesCosteadas)} de ${entero.format(resumen.ordenes)}`],
      ['Costo estándar', soles.format(resumen.costoEstandar)],
      ['Costo real', soles.format(resumen.costoReal)],
      ['Merma', `${resumen.mermaPct.toFixed(1)} %`],
    ];
    $('cifras-secundarias').replaceChildren(...pares.map(([termino, valor]) => {
      const grupo = crear('div');
      grupo.append(crear('dt', termino), crear('dd', valor));
      return grupo;
    }));
  }

  function pintarVariaciones(resumen) {
    const bloques = [
      ['Variación de material', resumen.variacionMaterial],
      ['Variación de mano de obra', resumen.variacionManoDeObra],
      ['Unidades rechazadas', resumen.rechazadas],
      ['Órdenes sin consumos', resumen.ordenesSinConsumos],
    ];
    $('variaciones').replaceChildren(...bloques.map(([termino, valor], i) => {
      const esMonto = i < 2;
      const dl = crear('dl', null, `tramo${esMonto && valor > 0 ? ' alerta' : ''}`);
      dl.append(crear('dt', termino), crear('dd', esMonto ? soles.format(valor) : entero.format(valor)));
      return dl;
    }));
  }

  function pintarNotas(resultado) {
    const notas = [...resultado.avisos];
    if (resultado.resumen.filasDescartadas) notas.push(`${resultado.resumen.filasDescartadas} filas descartadas por datos inválidos: el total puede estar incompleto.`);
    if (resultado.resumen.ordenesSinConsumos) notas.push('Las órdenes sin consumos registrados no entran en el sobrecosto: su variación negativa es falta de registro, no ahorro.');
    $('notas').replaceChildren(...notas.map((n) => crear('li', n)));
  }

  function pintarOrdenes(resultado) {
    const filas = resultado.porOrden.map((o) => {
      const tr = crear('tr');
      tr.append(
        celda(o.op), celda(o.producto), celda(entero.format(o.buenas), 'num'), celda(`${o.mermaPct.toFixed(1)} %`, 'num'),
        celda(o.costoEstandar === null ? '—' : soles.format(o.costoEstandar), 'num'),
        celda(o.costoReal === null ? '—' : soles.format(o.costoReal), 'num'),
        montoConSigno(o.variacion),
        celda(o.costoUnitarioReal === null || o.costoUnitarioReal === undefined ? '—' : soles.format(o.costoUnitarioReal), 'num'),
      );
      return tr;
    });
    const { resumen } = resultado;
    const total = crear('tr', null, 'total');
    total.append(celda('TOTAL'), celda(''), celda(entero.format(resumen.buenas), 'num'), celda(`${resumen.mermaPct.toFixed(1)} %`, 'num'), celda(soles.format(resumen.costoEstandar), 'num'), celda(soles.format(resumen.costoReal), 'num'), montoConSigno(resumen.sobrecostoConTodas), celda('', 'num'));
    $('tabla-ordenes').tBodies[0].replaceChildren(...filas, total);
  }

  function pintarProductos(resultado) {
    const filas = resultado.porProducto.map((p) => {
      const tr = crear('tr');
      tr.append(
        celda(p.producto + (p.conEstandar ? '' : ' (sin estándar)')), celda(entero.format(p.ordenes), 'num'), celda(entero.format(p.buenas), 'num'),
        celda(`${p.mermaPct.toFixed(1)} %`, 'num'), celda(soles.format(p.costoEstandar), 'num'), celda(soles.format(p.costoReal), 'num'),
        montoConSigno(p.variacion), celda(p.conEstandar ? `${p.variacionPct.toFixed(1)} %` : '—', 'num'),
      );
      return tr;
    });
    $('tabla-productos').tBodies[0].replaceChildren(...(filas.length ? filas : [filaVacia(8, 'Sin productos.')]));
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
    const producto = $('filtro-producto').value;
    return estado.resultado.hallazgos
      .filter((h) => severidades.includes(h.severidad) && (tipo === TODOS || h.tipo === tipo) && (producto === TODOS || h.producto === producto))
      .sort((a, b) => ORDEN_SEVERIDAD[a.severidad] - ORDEN_SEVERIDAD[b.severidad] || b.monto - a.monto);
  }

  function filaDeHallazgo(h) {
    const tr = crear('tr');
    const tipo = celda();
    tipo.append(crear('span', costeo.ETIQUETAS[h.tipo], `etiqueta ${h.severidad}`));
    tr.append(tipo, celda(h.op || '—'), celda(h.producto || '—'), celda(h.material || '—'), celda(h.detalle, 'detalle'), celda(h.monto > 0 ? soles.format(h.monto) : '—', 'num'));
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
    pintarVariaciones(resultado.resumen);
    pintarNotas(resultado);
    pintarOrdenes(resultado);
    pintarProductos(resultado);
    llenarFiltro('filtro-tipo', Object.keys(resultado.resumen.porTipo).map((t) => [t, costeo.ETIQUETAS[t]]), 'Todos');
    llenarFiltro('filtro-producto', resultado.porProducto.map((p) => [p.producto, p.producto]), 'Todos');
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
    descargar(`﻿${costeo.hallazgosACsv(estado.resultado.hallazgos)}`, 'hallazgos-costeo.csv', 'text/csv;charset=utf-8');
  }

  function descargarExcel() {
    try {
      XLSX.writeFile(exportar.crearLibroDeResultado(XLSX, estado.resultado), 'costeo-ordenes.xlsx', { compression: true });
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
    prepararArrastre();
    $('archivos').addEventListener('change', (e) => {
      const [archivo] = e.target.files;
      e.target.value = '';
      cargarArchivo(archivo);
    });
    $('boton-limpiar').addEventListener('click', quitarArchivo);
    $('boton-ejemplo').addEventListener('click', () => { cargarEjemplo(); });
    ['tolerancia-consumo', 'merma-maxima', 'rendimiento-minimo'].forEach((id) => $(id).addEventListener('change', () => { recalcular(); }));
    ['filtro-severidad', 'filtro-tipo', 'filtro-producto'].forEach((id) => $(id).addEventListener('change', pintarDetalle));
    $('boton-excel').addEventListener('click', descargarExcel);
    $('boton-csv').addEventListener('click', descargarCsv);
    $('boton-imprimir').addEventListener('click', () => window.print());
    const pideDemo = new URLSearchParams(window.location.search).get('demo') === '1' || window.location.hash === '#demo';
    if (pideDemo) cargarEjemplo();
  }

  iniciar();
})();
