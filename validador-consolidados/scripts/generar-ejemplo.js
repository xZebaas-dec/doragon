'use strict';
/*
 * Escribe en datos-ejemplo/ los tres libros ficticios de la demo, para probar la app cargando archivos de verdad.
 * Uso: npm run ejemplo
 */
const fs = require('node:fs');
const path = require('node:path');
const XLSX = require('../vendor/xlsx.full.min.js');
const { crearArchivosDeEjemplo } = require('../js/datos-ejemplo.js');

const CARPETA = path.join(__dirname, '..', 'datos-ejemplo');

function generar() {
  fs.mkdirSync(CARPETA, { recursive: true });
  const archivos = crearArchivosDeEjemplo(XLSX);
  archivos.forEach(({ nombre, contenido }) => fs.writeFileSync(path.join(CARPETA, nombre), contenido));
  return archivos.map((a) => a.nombre);
}

if (require.main === module) {
  generar().forEach((nombre) => process.stdout.write(`datos-ejemplo/${nombre}\n`));
}

module.exports = { generar };
