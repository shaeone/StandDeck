import assert from 'node:assert/strict';
import test from 'node:test';
import { corregirBloqueosNoReciprocos } from './bloqueos-reciprocos';
import { valoresGrPluginPorDefecto } from './defaults';
import { analizarSalud } from './salud';
import type { Stand } from './types';

function crearStand(id: string, extra: Partial<Stand> = {}): Stand {
  return {
    id,
    icao: 'LEMD',
    designador: id,
    origen: 'aip',
    rampa: 'R1',
    salida: 'autonoma',
    maxAcft: 'B738',
    incompatibilidades: [],
    ...valoresGrPluginPorDefecto(),
    lat: 40.47,
    lon: -3.56,
    radio: 32,
    ...extra,
  };
}

function avisosNoReciprocos(stands: readonly Stand[]): number {
  return analizarSalud(stands).filter((p) => p.codigo === 'bloqueo-no-reciproco').length;
}

test('añade la incompatibilidad que falta cuando A bloquea a B y B no lo bloquea', () => {
  const a = crearStand('A1', { incompatibilidades: ['A2'] });
  const b = crearStand('A2', { lat: 40.471 });
  const resultado = corregirBloqueosNoReciprocos([a, b]);
  assert.equal(resultado.correcciones.length, 1);
  assert.deepEqual(resultado.correcciones[0], {
    standId: 'A2',
    designador: 'A2',
    bloqueaA: 'A1',
    tipo: 'incompatibilidad',
  });
  assert.deepEqual(resultado.stands[1]?.incompatibilidades, ['A1']);
  // No modifica los stands originales.
  assert.deepEqual(a.incompatibilidades, ['A2']);
  assert.deepEqual(b.incompatibilidades, []);
  assert.equal(avisosNoReciprocos(resultado.stands), 0);
});

test('copia el BLOCKS con umbral en el otro sentido', () => {
  const resultado = corregirBloqueosNoReciprocos([
    crearStand('A1', { blocks: [{ stands: ['A2'], wingspan: '36', length: 40 }] }),
    crearStand('A2', { lat: 40.471 }),
  ]);
  assert.equal(resultado.correcciones.length, 1);
  assert.equal(resultado.correcciones[0]?.tipo, 'bloqueo');
  assert.equal(resultado.correcciones[0]?.standId, 'A2');
  assert.equal(resultado.correcciones[0]?.bloqueaA, 'A1');
  assert.deepEqual(resultado.stands[1]?.blocks, [
    { stands: ['A1'], wingspan: '36', length: 40 },
  ]);
  assert.deepEqual(resultado.stands[1]?.incompatibilidades, []);
  assert.equal(avisosNoReciprocos(resultado.stands), 0);
});

test('un BLOCKS sin umbral se corrige como incompatibilidad', () => {
  const resultado = corregirBloqueosNoReciprocos([
    crearStand('A1', { blocks: [{ stands: ['A2'], wingspan: '', length: null }] }),
    crearStand('A2', { lat: 40.471 }),
  ]);
  assert.equal(resultado.correcciones.length, 1);
  assert.equal(resultado.correcciones[0]?.tipo, 'incompatibilidad');
  assert.deepEqual(resultado.stands[1]?.incompatibilidades, ['A1']);
  assert.deepEqual(resultado.stands[1]?.blocks, []);
});

test('no toca los bloqueos ya recíprocos ni las referencias inexistentes', () => {
  const stands = [
    crearStand('A1', { incompatibilidades: ['a2', 'FANTASMA'] }),
    crearStand('A2', { lat: 40.471, blocks: [{ stands: ['A1'], wingspan: '36', length: null }] }),
    crearStand('A3', { lat: 40.472 }),
  ];
  const resultado = corregirBloqueosNoReciprocos(stands);
  assert.equal(resultado.correcciones.length, 0);
  assert.deepEqual(resultado.stands, stands);
  assert.equal(resultado.stands[0], stands[0]);
  assert.equal(resultado.stands[1], stands[1]);
});

test('corrige varias parejas y no duplica la referencia si hay incompatibilidad y BLOCKS', () => {
  const resultado = corregirBloqueosNoReciprocos([
    crearStand('A1', {
      incompatibilidades: ['A2', 'A3'],
      blocks: [{ stands: ['A2'], wingspan: '36', length: null }],
    }),
    crearStand('A2', { lat: 40.471 }),
    crearStand('A3', { lat: 40.472 }),
  ]);
  assert.equal(resultado.correcciones.length, 2);
  assert.deepEqual(resultado.stands[1]?.incompatibilidades, ['A1']);
  assert.deepEqual(resultado.stands[1]?.blocks, []);
  assert.deepEqual(resultado.stands[2]?.incompatibilidades, ['A1']);
  assert.equal(avisosNoReciprocos(resultado.stands), 0);
});
