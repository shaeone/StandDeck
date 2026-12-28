import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';
import { carpetaDatosPortable } from './portable';

test('carpetaDatosPortable devuelve null si falta PORTABLE_EXECUTABLE_DIR', () => {
  assert.equal(carpetaDatosPortable({}), null);
  assert.equal(carpetaDatosPortable({ PORTABLE_EXECUTABLE_DIR: '' }), null);
  assert.equal(carpetaDatosPortable({ PORTABLE_EXECUTABLE_DIR: '   ' }), null);
});

test('carpetaDatosPortable devuelve Datos junto al ejecutable portable', () => {
  const base = path.join(process.cwd(), 'carpeta-portable-prueba');
  assert.equal(
    carpetaDatosPortable({ PORTABLE_EXECUTABLE_DIR: base }),
    path.join(path.resolve(base), 'Datos'),
  );
});
