#!/usr/bin/env node
/*
 * Guarda la foto quincenal (días 1 y 15) del dinero de cada bolsa en el archivo de datos.
 * Lo ejecuta la GitHub Action del repositorio privado.
 *
 * Uso: node scripts/snapshot.js datos.json
 */
'use strict';
const fs = require('fs');
const path = require('path');
const Core = require(path.join(__dirname, '..', 'js', 'core.js'));

const archivo = process.argv[2] || 'datos.json';
if (!fs.existsSync(archivo)) {
  console.log(`No existe ${archivo}; abre la app una vez para crearlo.`);
  process.exit(0);
}
const data = Core.normalize(JSON.parse(fs.readFileSync(archivo, 'utf8')));
const hoy = process.env.FECHA || Core.today();
if (Core.ensureAutoSnapshots(data, hoy)) {
  fs.writeFileSync(archivo, JSON.stringify(data, null, 1));
  console.log('Foto guardada en el histórico (' + hoy + ').');
} else {
  console.log('No hacía falta guardar ninguna foto (' + hoy + ').');
}
