import assert from 'node:assert/strict';
import test from 'node:test';
import { aplicarEdicionMasiva } from './edicion-masiva';
import { valoresGrPluginPorDefecto } from './defaults';
import type { Stand } from './types';

function crearStand(id: string, designador: string, extra: Partial<Stand> = {}): Stand {
  return {
    id,
    icao: 'LEMD',
    designador,
    origen: 'aip',
    rampa: 'R1',
    salida: 'desconocida',
    maxAcft: 'B738',
    incompatibilidades: [],
    ...valoresGrPluginPorDefecto(),
    lat: 40.47,
    lon: -3.56,
    ...extra,
  };
}

test('aplica USE=H a 10 stands seleccionados sin tocar los demás ni mutar los originales', () => {
  const stands = Array.from({ length: 12 }, (_, indice) =>
    crearStand(`id-${indice + 1}`, `S${indice + 1}`),
  );
  const seleccionados = new Set(stands.slice(0, 10).map((stand) => stand.id));

  const resultado = aplicarEdicionMasiva(stands, seleccionados, { use: 'H' });

  assert.deepEqual(resultado.errores, []);
  assert.equal(resultado.modificados, 10);
  assert.equal(resultado.stands.length, 12);
  for (const [indice, stand] of resultado.stands.entries()) {
    const esperado = indice < 10 ? 'H' : '';
    assert.equal(stand.use, esperado, `stand ${stand.designador}`);
  }
  // Los no seleccionados conservan la misma referencia; los modificados son copias nuevas.
  assert.equal(resultado.stands[10], stands[10]);
  assert.equal(resultado.stands[11], stands[11]);
  assert.notEqual(resultado.stands[0], stands[0]);
  assert.equal(stands[0]?.use, '', 'el stand original no debe mutarse');
});

test('aplica todos los campos comunes a la vez y conserva el resto y el origen', () => {
  const stand = crearStand('a', '7', {
    origen: 'grplugin',
    aipOriginal: {
      icao: 'LEMD',
      designador: '7',
      rampa: 'R1',
      salida: 'desconocida',
      maxAcft: 'B738',
      incompatibilidades: [],
      lat: 40.47,
      lon: -3.56,
    },
    remarks: [['STS/STATE']],
    wingspanMin: 25,
    lengthMin: 30,
  });
  const resultado = aplicarEdicionMasiva([stand], new Set(['a']), {
    use: 'a, h',
    wtc: 'lm',
    callsign: ['IBE', 'RYR'],
    schengen: 'schengen',
    notAdep: ['LEGR'],
    priority: -2,
    wingspanMax: 36.5,
    lengthMax: 45,
    radio: 50,
    salida: 'ambas',
    maxAcft: 'B789',
  });

  assert.deepEqual(resultado.errores, []);
  assert.equal(resultado.modificados, 1);
  const nuevo = resultado.stands[0];
  assert.ok(nuevo);
  assert.equal(nuevo.origen, 'grplugin');
  assert.deepEqual(nuevo.aipOriginal, stand.aipOriginal);
  assert.deepEqual(nuevo.remarks, [['STS/STATE']]);
  assert.equal(nuevo.use, 'AH');
  assert.equal(nuevo.wtc, 'LM');
  assert.deepEqual(nuevo.callsign, ['IBE', 'RYR']);
  assert.equal(nuevo.schengen, 'schengen');
  assert.deepEqual(nuevo.notAdep, ['LEGR']);
  assert.equal(nuevo.priority, -2);
  assert.equal(nuevo.wingspanMax, 36.5);
  assert.equal(nuevo.lengthMax, 45);
  assert.equal(nuevo.radio, 50);
  assert.equal(nuevo.salida, 'ambas');
  assert.equal(nuevo.maxAcft, 'B789');
  assert.equal(stand.use, '');
  assert.equal(stand.callsign.length, 0);
});

test('permite vaciar USE, listas y límites máximos', () => {
  const stand = crearStand('a', '7', {
    use: 'H',
    callsign: ['IBE'],
    notAdep: ['LEGR'],
    wingspanMin: null,
    wingspanMax: 40,
    lengthMin: null,
    lengthMax: 50,
  });
  const resultado = aplicarEdicionMasiva([stand], new Set(['a']), {
    use: '',
    callsign: [],
    notAdep: [],
    wingspanMax: null,
    lengthMax: null,
    maxAcft: '',
  });

  assert.deepEqual(resultado.errores, []);
  assert.equal(resultado.modificados, 1);
  const nuevo = resultado.stands[0];
  assert.ok(nuevo);
  assert.equal(nuevo.use, '');
  assert.deepEqual(nuevo.callsign, []);
  assert.deepEqual(nuevo.notAdep, []);
  assert.equal(nuevo.wingspanMax, null);
  assert.equal(nuevo.lengthMax, null);
  assert.equal(nuevo.maxAcft, '');
});

test('no marca como modificados los stands que ya tenían los valores', () => {
  const stands = [crearStand('a', '7', { use: 'H' }), crearStand('b', '8', { use: '' })];
  const resultado = aplicarEdicionMasiva(stands, new Set(['a', 'b']), { use: 'H' });
  assert.deepEqual(resultado.errores, []);
  assert.equal(resultado.modificados, 1);
  assert.equal(resultado.stands[0], stands[0]);
  assert.equal(resultado.stands[1]?.use, 'H');
});

test('valida los campos y no aplica nada si hay errores', () => {
  const stands = [crearStand('a', '7')];
  const ids = new Set(['a']);

  assert.match(
    aplicarEdicionMasiva(stands, ids, { use: 'X' }).errores.join('\n'),
    /USE solo admite/,
  );
  assert.match(
    aplicarEdicionMasiva(stands, ids, { wtc: 'C' }).errores.join('\n'),
    /WTC solo admite/,
  );
  assert.match(
    aplicarEdicionMasiva(stands, ids, { priority: 1.5 }).errores.join('\n'),
    /PRIORITY debe ser un entero/,
  );
  assert.match(
    aplicarEdicionMasiva(stands, ids, { priority: 4 }).errores.join('\n'),
    /PRIORITY debe ser un entero/,
  );
  assert.match(
    aplicarEdicionMasiva(stands, ids, { radio: -1 }).errores.join('\n'),
    /El radio debe estar/,
  );
  assert.match(
    aplicarEdicionMasiva(stands, ids, { wingspanMax: 1000 }).errores.join('\n'),
    /WINGSPAN máximo debe estar/,
  );
  assert.match(
    aplicarEdicionMasiva(stands, ids, { callsign: ['IBE:1'] }).errores.join('\n'),
    /CALLSIGN/,
  );
  assert.match(
    aplicarEdicionMasiva(stands, ids, { notAdep: [''] }).errores.join('\n'),
    /NOTADEP/,
  );
  assert.match(
    aplicarEdicionMasiva(stands, ids, { salida: 'invalida' as never }).errores.join('\n'),
    /La salida no es válida/,
  );
  const vacio = aplicarEdicionMasiva(stands, ids, {});
  assert.deepEqual(vacio.errores, ['Marca al menos un campo para aplicar.']);
  assert.equal(vacio.modificados, 0);
  assert.equal(vacio.stands[0], stands[0]);

  const sinSeleccion = aplicarEdicionMasiva(stands, new Set(), { use: 'H' });
  assert.deepEqual(sinSeleccion.errores, ['No hay stands seleccionados.']);
});

test('rechaza límites máximos incompatibles con los mínimos existentes', () => {
  const conMinimo = crearStand('a', '7', { wingspanMin: 30, lengthMin: 40 });
  const ids = new Set(['a']);

  const menor = aplicarEdicionMasiva([conMinimo], ids, { wingspanMax: 20 });
  assert.equal(menor.modificados, 0);
  assert.match(menor.errores.join('\n'), /Stand 7: WINGSPAN máximo \(20\) no puede ser menor que su mínimo \(30\)/);

  const quitar = aplicarEdicionMasiva([conMinimo], ids, { lengthMax: null });
  assert.equal(quitar.modificados, 0);
  assert.match(quitar.errores.join('\n'), /Stand 7: no se puede quitar LENGTH máximo/);

  const correcto = aplicarEdicionMasiva([conMinimo], ids, { wingspanMax: 30, lengthMax: 40 });
  assert.deepEqual(correcto.errores, []);
  assert.equal(correcto.modificados, 1);
});
