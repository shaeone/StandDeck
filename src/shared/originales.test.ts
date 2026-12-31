import assert from 'node:assert/strict';
import test from 'node:test';
import { valoresGrPluginPorDefecto } from './defaults';
import {
  diferenciasOriginales,
  restaurarCamposOriginales,
  restaurarOriginalesEnStands,
} from './originales';
import type { Stand } from './types';

function crearStand(id: string, extra: Partial<Stand> = {}): Stand {
  return {
    id,
    icao: 'LEMD',
    designador: id,
    origen: 'mixto',
    rampa: 'R1',
    salida: 'autonoma',
    maxAcft: 'B738',
    incompatibilidades: [],
    ...valoresGrPluginPorDefecto(),
    lat: 40.47,
    lon: -3.56,
    radio: 32,
    aipOriginal: {
      icao: 'LEMD',
      designador: id,
      rampa: 'R1',
      lat: 40.47,
      lon: -3.56,
      salida: 'autonoma',
      maxAcft: 'B738',
      incompatibilidades: [],
    },
    grpluginOriginal: {
      icao: 'LEMD',
      designador: id,
      ...valoresGrPluginPorDefecto(),
      lat: 40.47,
      lon: -3.56,
      radio: 32,
      incompatibilidades: [],
    },
    ...extra,
  };
}

test('detecta los cambios propios frente a los originales AIP y GRPlugin', () => {
  const stand = crearStand('A1', {
    rampa: 'R2',
    salida: 'remolcada',
    maxAcft: 'A320',
    lat: 40.5,
    radio: 45,
    callsign: ['IBE'],
    priority: 2,
  });
  const diferencias = diferenciasOriginales(stand);
  const claves = diferencias.map((d) => `${d.fuente}:${d.campo}`);
  assert.ok(claves.includes('aip:rampa'));
  assert.ok(claves.includes('aip:salida'));
  assert.ok(claves.includes('aip:maxAcft'));
  assert.ok(claves.includes('aip:lat'));
  // En stands mixtos, la posición se compara solo con el AIP.
  assert.ok(!claves.includes('grplugin:lat'));
  // El radio no viene de GRPlugin: no se compara ni se restaura desde ahí.
  assert.ok(!claves.includes('grplugin:radio'));
  assert.ok(claves.includes('grplugin:callsign'));
  assert.ok(claves.includes('grplugin:priority'));
  const rampa = diferencias.find((d) => d.fuente === 'aip' && d.campo === 'rampa');
  assert.equal(rampa?.original, 'R1');
  assert.equal(rampa?.actual, 'R2');
  const salida = diferencias.find((d) => d.campo === 'salida');
  assert.equal(salida?.original, 'Autónoma');
  assert.equal(salida?.actual, 'Remolcada');
});

test('restaura un solo campo o todos los de una fuente', () => {
  const stand = crearStand('A1', {
    rampa: 'R2',
    maxAcft: 'A320',
    radio: 45,
    callsign: ['IBE'],
    priority: 2,
  });
  const soloRampa = restaurarCamposOriginales(stand, 'aip', ['rampa']);
  assert.equal(soloRampa.rampa, 'R1');
  assert.equal(soloRampa.maxAcft, 'A320');
  assert.equal(soloRampa.radio, 45);
  assert.equal(stand.rampa, 'R2');

  const aip = restaurarCamposOriginales(stand, 'aip');
  assert.equal(aip.rampa, 'R1');
  assert.equal(aip.maxAcft, 'B738');
  assert.deepEqual(aip.callsign, ['IBE']);

  const grplugin = restaurarCamposOriginales(stand, 'grplugin');
  // El radio editado a mano no se restaura desde el GRPlugin.
  assert.equal(grplugin.radio, 45);
  assert.deepEqual(grplugin.callsign, []);
  assert.equal(grplugin.priority, 0);
  assert.equal(grplugin.rampa, 'R2');
  // Conserva los metadatos originales y el resto de campos.
  assert.deepEqual(grplugin.aipOriginal, stand.aipOriginal);
  assert.deepEqual(grplugin.grpluginOriginal, stand.grpluginOriginal);
});

test('restaura en masa solo los stands seleccionados y avisa de designadores duplicados', () => {
  const stands = [
    crearStand('A1', { rampa: 'R2', priority: 2 }),
    crearStand('A2', { rampa: 'R2', priority: 2 }),
    crearStand('A3', { rampa: 'R2', priority: 2 }),
  ];
  const resultado = restaurarOriginalesEnStands(stands, new Set(['A1', 'A3']), ['aip']);
  assert.equal(resultado.modificados, 2);
  assert.equal(resultado.errores.length, 0);
  assert.equal(resultado.stands[0]?.rampa, 'R1');
  assert.equal(resultado.stands[1]?.rampa, 'R2');
  assert.equal(resultado.stands[2]?.rampa, 'R1');
  assert.equal(resultado.stands[0]?.priority, 2);

  const duplicado = crearStand('A4', {
    designador: 'OTRO',
    aipOriginal: {
      icao: 'LEMD',
      designador: 'A1',
      rampa: 'R1',
      lat: 40.47,
      lon: -3.56,
      salida: 'autonoma',
      maxAcft: 'B738',
      incompatibilidades: [],
    },
  });
  const conflicto = restaurarOriginalesEnStands([...stands, duplicado], new Set(['A4']), ['aip']);
  assert.ok(conflicto.errores.length > 0);
  assert.equal(conflicto.stands[3]?.designador, 'OTRO');
});
