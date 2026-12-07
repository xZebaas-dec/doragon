/* Interfaz: lee los archivos, ejecuta la auditoría y muestra el resultado. */
(function () {
  'use strict';
  const { lectura, auditoria, ejemplo } = window.AuditorFletes;
  const TIPOS_DE_ARCHIVO = ['tarifario', 'facturas', 'despachos'];
  const TODOS = '';
  const soles = new Intl.NumberFormat('es-PE', { style: 'currency', currency: 'PEN' });
  const hayExcel = typeof window.XLSX !== 'undefined';

  const ESTADO_INICIAL = Object.freeze({ datos: {}, invalidas: {}, avisos: {}, resultado: null, esEjemplo: false });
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

  /** Excel en Windows suele guardar CSV en Windows-1252; si no es UTF-8 válido se relee así. */
  function decodificar(buffer) {
    try {
      return new TextDecoder('utf-8', { fatal: true }).decode(buffer);
    } catch (error) {
      return new TextDecoder('windows-1252').decode(buffer);
    }
  }

  function matrizDesdeExcel(buffer) {
    const libro = window.XLSX.read(buffer, { type: 'array', cellDates: true });
    const hoja = libro.Sheets[libro.SheetNames[0]];
    const matriz = window.XLSX.utils.sheet_to_json(hoja, { header: 1, raw: true, defval: '' });
    return matriz.map((fila) => fila.map((celda) => (celda instanceof Date ? fechaComoTexto(celda) : celda)));
  }

  /** Las celdas con formato de fecha llegan como Date; se muestran como AAAA-MM-DD. */
  function fechaComoTexto(fecha) {
    const dosDigitos = (numero) => String(numero).padStart(2, '0');
    return `${fecha.getFullYear()}-${dosDigitos(fecha.getMonth() + 1)}-${dosDigitos(fecha.getDate())}`;
  }

  async function leerArchivo(archivo, tipo) {
    const esExcel = /\.xlsx?$/i.test(archivo.name);
    if (esExcel && !hayExcel) {
      throw new lectura.ErrorDeLectura(
        `No se pudo leer "${archivo.name}": esta copia no incluye el lector de Excel. Guarde la hoja como CSV (Archivo > Guardar como > CSV) y cárguela de nuevo.`,
      );
    }
    const buffer = await archivo.arrayBuffer();
    const matriz = esExcel ? matrizDesdeExcel(buffer) : lectura.parsearCsv(decodificar(buffer));
    return lectura.filasARegistros(matriz, tipo);
  }

  function registrarLectura(tipo, lecturaDelArchivo, esEjemplo) {
    actualizarEstado({
      datos: { ...estado.datos, [tipo]: lecturaDelArchivo.registros },
      invalidas: { ...estado.invalidas, [tipo]: lecturaDelArchivo.filasInvalidas },
      avisos: { ...estado.avisos, [tipo]: lecturaDelArchivo.avisos },
      esEjemplo,
    });
    const descartadas = lecturaDelArchivo.filasInvalidas.length;
    const nodo = $(`estado-${tipo}`);
    nodo.textContent = `${lecturaDelArchivo.registros.length} filas leídas` + (descartadas ? `, ${descartadas} descartadas` : '');
    nodo.className = 'estado listo';
    actualizarBotonAuditar();
  }

  function registrarError(tipo, error) {
    const { [tipo]: _descartado, ...resto } = estado.datos;
    actualizarEstado({ datos: resto });
    const nodo = $(`estado-${tipo}`);
    nodo.textContent = 'No se pudo leer';
    nodo.className = 'estado error';
    const mensaje = error instanceof lectura.ErrorDeLectura
      ? error.message
      : `No se pudo leer el archivo de ${tipo}. Verifique que sea un CSV o Excel válido. (${error.message})`;
    mostrarMensajes([mensaje]);
    actualizarBotonAuditar();
  }

  function actualizarBotonAuditar() {
    const listo = Boolean(estado.datos.tarifario && estado.datos.facturas);
    $('boton-auditar').disabled = !listo;
  }

  async function alElegirArchivo(evento) {
    const tipo = evento.target.dataset.tipo;
    const archivo = evento.target.files[0];
    if (!archivo) return;
    mostrarMensajes([]);
    // Un archivo propio no debe auditarse contra los datos ficticios del ejemplo.
    if (estado.esEjemplo) reiniciarCarga();
    // Un archivo nuevo invalida el resultado anterior: se oculta hasta volver a auditar.
    actualizarEstado({ resultado: null });
    $('resultados').hidden = true;
    try {
      registrarLectura(tipo, await leerArchivo(archivo, tipo), false);
    } catch (error) {
      registrarError(tipo, error);
    }
  }

  function reiniciarCarga() {
    estado = ESTADO_INICIAL;
    document.body.classList.remove('modo-demo');
    TIPOS_DE_ARCHIVO.forEach((tipo) => {
      const nodo = $(`estado-${tipo}`);
      nodo.textContent = 'Sin cargar';
      nodo.className = 'estado';
    });
    actualizarBotonAuditar();
  }

  function leerTolerancia(id, porDefecto) {
    const texto = $(id).value.trim();
    const valor = Number(texto);
    return texto !== '' && Number.isFinite(valor) && valor >= 0 ? valor : porDefecto;
  }

  function ejecutarAuditoria() {
    mostrarMensajes([]);
    try {
      const resultado = auditoria.auditar({
        tarifario: estado.datos.tarifario,
        facturas: estado.datos.facturas,
        despachos: estado.datos.despachos || [],
        opciones: {
          toleranciaSoles: leerTolerancia('tolerancia-soles', auditoria.OPCIONES_POR_DEFECTO.toleranciaSoles),
          toleranciaPesoPct: leerTolerancia('tolerancia-peso', auditoria.OPCIONES_POR_DEFECTO.toleranciaPesoPct),
        },
      });
      actualizarEstado({ resultado });
      pintarResultado();
    } catch (error) {
      mostrarMensajes([error.message]);
    }
  }

  function cargarEjemplo() {
    mostrarMensajes([]);
    document.body.classList.add('modo-demo');
    TIPOS_DE_ARCHIVO.forEach((tipo) => {
      $(`archivo-${tipo}`).value = '';
      registrarLectura(tipo, lectura.filasARegistros(lectura.parsearCsv(ejemplo[tipo]), tipo), true);
    });
    ejecutarAuditoria();
  }

  function fila(celdas) {
    const tr = document.createElement('tr');
    celdas.forEach((celda) => {
      const td = celda instanceof Node ? crear('td') : crear('td', celda.texto !== undefined ? celda.texto : celda, celda.clase);
      if (celda instanceof Node) td.append(celda);
      tr.append(td);
    });
    return tr;
  }

  function filaVacia(columnas, texto) {
    const tr = document.createElement('tr');
    const td = crear('td', texto, 'vacio');
    td.colSpan = columnas;
    tr.append(td);
    return tr;
  }

  function num(valor) {
    return { texto: valor, clase: 'num' };
  }

  function pintarCifras(resumen) {
    const cifra = $('cifra-reclamable');
    cifra.textContent = soles.format(resumen.totalReclamable);
    cifra.classList.toggle('sin-diferencias', resumen.totalReclamable === 0);
    const porcentaje = resumen.totalFacturado > 0 ? (resumen.totalReclamable / resumen.totalFacturado) * 100 : 0;
    const pares = [
      ['Facturado sin IGV', soles.format(resumen.totalFacturado)],
      ['Del total facturado', `${porcentaje.toFixed(1)} %`],
      ['Líneas revisadas', resumen.lineas],
      ['Líneas con hallazgo', resumen.lineasConHallazgo],
    ];
    $('cifras-secundarias').replaceChildren(...pares.map(([termino, valor]) => {
      const grupo = document.createElement('div');
      grupo.append(crear('dt', termino), crear('dd', valor));
      return grupo;
    }));
  }

  function pintarTipos(hallazgos) {
    const grupos = new Map();
    hallazgos.forEach((h) => {
      const previo = grupos.get(h.tipo) || { casos: 0, reclamable: 0 };
      grupos.set(h.tipo, { casos: previo.casos + 1, reclamable: previo.reclamable + h.diferencia });
    });
    const filas = [...grupos.entries()]
      .sort((a, b) => b[1].reclamable - a[1].reclamable || b[1].casos - a[1].casos)
      .map(([tipo, g]) => fila([auditoria.ETIQUETAS[tipo], num(g.casos), num(g.reclamable > 0 ? soles.format(g.reclamable) : '—')]));
    $('tabla-tipos').tBodies[0].replaceChildren(...(filas.length ? filas : [filaVacia(3, 'Sin hallazgos.')]));
  }

  function pintarTransportistas(porTransportista) {
    $('tabla-transportistas').tBodies[0].replaceChildren(...porTransportista.map((t) => fila([
      t.transportista, num(t.lineas), num(soles.format(t.facturado)), num(t.hallazgos), num(soles.format(t.reclamable)),
    ])));
  }

  function llenarFiltro(id, opciones, etiquetaTodos) {
    const select = $(id);
    const nodos = [[TODOS, etiquetaTodos], ...opciones].map(([valor, texto]) => {
      const opcion = crear('option', texto);
      opcion.value = valor;
      return opcion;
    });
    select.replaceChildren(...nodos);
  }

  function hallazgosFiltrados() {
    const tipo = $('filtro-tipo').value;
    const ruc = $('filtro-transportista').value;
    return estado.resultado.hallazgos.filter((h) => (tipo === TODOS || h.tipo === tipo) && (ruc === TODOS || h.ruc === ruc));
  }

  function pintarDetalle() {
    const visibles = hallazgosFiltrados();
    $('conteo-detalle').textContent = `(${visibles.length})`;
    const filas = visibles.map((h) => fila([
      crear('span', auditoria.ETIQUETAS[h.tipo], `etiqueta ${h.severidad}`),
      h.n_factura, h.fecha, h.transportista, h.n_guia, h.ruta, h.detalle,
      num(h.diferencia > 0 ? soles.format(h.diferencia) : '—'),
    ]));
    $('tabla-hallazgos').tBodies[0].replaceChildren(...(filas.length ? filas : [filaVacia(8, 'No hay hallazgos con este filtro.')]));
  }

  function pintarNotas(resultado) {
    const notas = [...resultado.avisos];
    TIPOS_DE_ARCHIVO.forEach((tipo) => {
      (estado.invalidas[tipo] || []).forEach((f) => notas.push(`Fila ${f.fila} de ${tipo} descartada, no entra en los totales: ${f.motivo}.`));
      (estado.avisos[tipo] || []).forEach((aviso) => notas.push(`En ${tipo}. ${aviso}`));
    });
    if (!resultado.resumen.detraccionRevisada) notas.push('No se revisó la detracción: el archivo de facturas no trae la columna "detraccion".');
    if (!estado.datos.despachos) notas.push('No se cargaron despachos: no se revisaron guías inexistentes ni diferencias de peso.');
    $('notas').replaceChildren(...notas.map((n) => crear('li', n)));
  }

  function pintarResultado() {
    const { resultado } = estado;
    $('resultados').hidden = false;
    $('aviso-demo').hidden = !estado.esEjemplo;
    pintarCifras(resultado.resumen);
    pintarTipos(resultado.hallazgos);
    pintarTransportistas(resultado.porTransportista);
    llenarFiltro('filtro-tipo', Object.keys(resultado.resumen.porTipo).map((t) => [t, auditoria.ETIQUETAS[t]]), 'Todos');
    llenarFiltro('filtro-transportista', resultado.porTransportista.map((t) => [t.ruc, t.transportista]), 'Todos');
    pintarDetalle();
    pintarNotas(resultado);
  }

  function descargarCsv() {
    const contenido = `﻿${auditoria.hallazgosACsv(hallazgosFiltrados())}`;
    const url = URL.createObjectURL(new Blob([contenido], { type: 'text/csv;charset=utf-8' }));
    const enlace = document.createElement('a');
    enlace.href = url;
    enlace.download = 'hallazgos-fletes.csv';
    document.body.append(enlace);
    enlace.click();
    enlace.remove();
    URL.revokeObjectURL(url);
  }

  function iniciar() {
    $('soporte-excel').textContent = hayExcel ? ' o Excel (.xlsx)' : ' (guarde su Excel como CSV)';
    TIPOS_DE_ARCHIVO.forEach((tipo) => $(`archivo-${tipo}`).addEventListener('change', alElegirArchivo));
    $('boton-auditar').addEventListener('click', ejecutarAuditoria);
    $('boton-ejemplo').addEventListener('click', cargarEjemplo);
    $('filtro-tipo').addEventListener('change', pintarDetalle);
    $('filtro-transportista').addEventListener('change', pintarDetalle);
    $('boton-csv').addEventListener('click', descargarCsv);
    $('boton-imprimir').addEventListener('click', () => window.print());
    const pideDemo = new URLSearchParams(window.location.search).get('demo') === '1' || window.location.hash === '#demo';
    if (pideDemo) cargarEjemplo();
  }

  iniciar();
})();
