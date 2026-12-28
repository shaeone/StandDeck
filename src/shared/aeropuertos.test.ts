import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { parsearGRPlugin } from '../main/parser-grplugin';
import { AEROPUERTOS, FIRS, buscarAeropuerto, firDeAeropuerto, nombreFir } from './aeropuertos';

test('cada aeropuerto del catálogo tiene una FIR válida de la lista', () => {
  const codigos = new Set(FIRS.map((fir) => fir.codigo));
  for (const aeropuerto of AEROPUERTOS) {
    assert.ok(codigos.has(aeropuerto.fir), `${aeropuerto.icao} tiene una FIR desconocida: ${aeropuerto.fir}`);
    assert.equal(firDeAeropuerto(aeropuerto.icao), aeropuerto.fir);
  }
  assert.equal(firDeAeropuerto('LEMD'), 'LECM');
  assert.equal(firDeAeropuerto('LEBL'), 'LECB');
  assert.equal(firDeAeropuerto('GCLP'), 'GCCC');
  assert.equal(firDeAeropuerto('XXXX'), null);
  assert.equal(buscarAeropuerto('lemd')?.nombre, 'Adolfo Suárez Madrid-Barajas');
  assert.equal(nombreFir('LECB'), 'Barcelona');
});

test('la FIR de cada aeropuerto coincide con los ficheros GRpluginStands.txt de la división', () => {
  for (const fir of ['LECB', 'LECM'] as const) {
    const ruta = path.resolve(__dirname, `../../GRPlugin/${fir}/GRpluginStands.txt`);
    const parseado = parsearGRPlugin(readFileSync(ruta, 'utf8'));
    const icaosFichero = new Set(parseado.stands.map((stand) => stand.icao));
    for (const icao of icaosFichero) {
      const aeropuerto = buscarAeropuerto(icao);
      if (aeropuerto === undefined) continue; // aeropuerto del fichero fuera del catálogo
      assert.equal(aeropuerto.fir, fir, `${icao} está en el fichero ${fir} y en el catálogo tiene ${aeropuerto.fir}`);
    }
  }
  // Los aeropuertos de Canarias del catálogo no aparecen en los ficheros LECB/LECM.
  const canarios = AEROPUERTOS.filter((aeropuerto) => aeropuerto.fir === 'GCCC').map((aeropuerto) => aeropuerto.icao);
  assert.deepEqual(canarios.sort(), ['GCFV', 'GCHI', 'GCLP', 'GCRR', 'GCTS', 'GCXO']);
});
