import assert from 'node:assert/strict';
import test from 'node:test';
import { valoresGrPluginPorDefecto } from './defaults';
import { buscarStandsPorDesignador } from './busqueda';
import type { Stand } from './types';

function crearStand(id: string): Stand {
  return {
    id,
    icao: 'LEMD',
    designador: id,
    origen: 'aip',
    rampa: 'R1',
    salida: 'desconocida',
    maxAcft: 'B738',
    incompatibilidades: [],
    ...valoresGrPluginPorDefecto(),
    lat: 40.47,
    lon: -3.56,
    radio: 32,
  };
}

test('busca por designador sin distinguir mayúsculas y ordena por coincidencia', () => {
  const stands = [crearStand('A10'), crearStand('A2'), crearStand('B1'), crearStand('12A'), crearStand('A')];
  assert.deepEqual(
    buscarStandsPorDesignador(stands, 'a').map((stand) => stand.designador),
    ['A', 'A2', 'A10', '12A'],
  );
  assert.deepEqual(
    buscarStandsPorDesignador(stands, 'a1').map((stand) => stand.designador),
    ['A10'],
  );
  assert.deepEqual(
    buscarStandsPorDesignador(stands, '  b1 ').map((stand) => stand.designador),
    ['B1'],
  );
});

test('sin texto o sin coincidencias devuelve una lista vacía', () => {
  const stands = [crearStand('A1'), crearStand('A2')];
  assert.deepEqual(buscarStandsPorDesignador(stands, ''), []);
  assert.deepEqual(buscarStandsPorDesignador(stands, '   '), []);
  assert.deepEqual(buscarStandsPorDesignador(stands, 'ZZZ'), []);
});
