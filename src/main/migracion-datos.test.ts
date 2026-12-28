import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  migrarCarpetaDatos,
  migrarDatosVersionAnterior,
  NOMBRE_APLICACION_ANTERIOR,
  NOMBRE_CARPETA,
  NOMBRE_CARPETA_ANTERIOR,
} from './migracion-datos';

function carpetaTemporal(t: test.TestContext): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'standdeck-migracion-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

test('migrarCarpetaDatos renombra la carpeta antigua y conserva los archivos', (t) => {
  const raiz = carpetaTemporal(t);
  const anterior = path.join(raiz, NOMBRE_CARPETA_ANTERIOR, 'data', 'LEMD');
  fs.mkdirSync(anterior, { recursive: true });
  fs.writeFileSync(path.join(anterior, 'stands.json'), '[]');
  assert.equal(migrarCarpetaDatos(raiz), true);
  assert.equal(fs.existsSync(path.join(raiz, NOMBRE_CARPETA_ANTERIOR)), false);
  assert.equal(
    fs.readFileSync(path.join(raiz, NOMBRE_CARPETA, 'data', 'LEMD', 'stands.json'), 'utf8'),
    '[]',
  );
});

test('migrarCarpetaDatos no pisa una carpeta nueva existente', (t) => {
  const raiz = carpetaTemporal(t);
  fs.mkdirSync(path.join(raiz, NOMBRE_CARPETA_ANTERIOR), { recursive: true });
  fs.mkdirSync(path.join(raiz, NOMBRE_CARPETA), { recursive: true });
  assert.equal(migrarCarpetaDatos(raiz), false);
  assert.equal(fs.existsSync(path.join(raiz, NOMBRE_CARPETA_ANTERIOR)), true);
});

test('migrarCarpetaDatos no hace nada si no hay carpeta antigua', (t) => {
  const raiz = carpetaTemporal(t);
  assert.equal(migrarCarpetaDatos(raiz), false);
  assert.equal(fs.existsSync(path.join(raiz, NOMBRE_CARPETA)), false);
});

test('migrarDatosVersionAnterior mueve los datos antiguos a la carpeta nueva', (t) => {
  const appData = carpetaTemporal(t);
  const userData = path.join(appData, 'StandDeck');
  const origen = path.join(appData, NOMBRE_APLICACION_ANTERIOR, NOMBRE_CARPETA_ANTERIOR, 'data');
  fs.mkdirSync(origen, { recursive: true });
  fs.writeFileSync(path.join(origen, 'configuracion.json'), '{}');
  assert.equal(migrarDatosVersionAnterior(appData, userData), true);
  assert.equal(
    fs.readFileSync(path.join(userData, NOMBRE_CARPETA, 'data', 'configuracion.json'), 'utf8'),
    '{}',
  );
  assert.equal(
    fs.existsSync(path.join(appData, NOMBRE_APLICACION_ANTERIOR, NOMBRE_CARPETA_ANTERIOR)),
    false,
  );
});

test('migrarDatosVersionAnterior no pisa datos nuevos ni falla sin datos antiguos', (t) => {
  const appData = carpetaTemporal(t);
  const userData = path.join(appData, 'StandDeck');
  assert.equal(migrarDatosVersionAnterior(appData, userData), false);
  fs.mkdirSync(path.join(appData, NOMBRE_APLICACION_ANTERIOR, NOMBRE_CARPETA_ANTERIOR), {
    recursive: true,
  });
  fs.mkdirSync(path.join(userData, NOMBRE_CARPETA), { recursive: true });
  assert.equal(migrarDatosVersionAnterior(appData, userData), false);
  assert.equal(
    fs.existsSync(path.join(appData, NOMBRE_APLICACION_ANTERIOR, NOMBRE_CARPETA_ANTERIOR)),
    true,
  );
});
