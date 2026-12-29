import assert from 'node:assert/strict';
import test from 'node:test';
import { valoresGrPluginPorDefecto } from './defaults';
import { crearStandDesdeAip, crearStandDesdeGrPlugin } from './fusion';
import { camposCambiadosStand, compararAipConGrPlugin, incongruenciasAlImportarAip } from './importacion';
import type { Stand, StandAIP, StandGRPlugin } from './types';

const id = (): string => 'id-1';

const AIP: StandAIP = {
  icao: 'LEMD',
  designador: '614',
  rampa: 'R17',
  lat: 40.493925,
  lon: -3.563844,
  salida: 'remolcada',
  maxAcft: 'B763',
  incompatibilidades: ['613', '615'],
  wingspanM: 36,
  lengthM: 40.5,
  heightM: 12,
};

function gr(cambios: Partial<StandGRPlugin> = {}): StandGRPlugin {
  return {
    icao: 'LEMD',
    designador: '614',
    lat: 40.493925,
    lon: -3.563844,
    ...valoresGrPluginPorDefecto(),
    radio: 40,
    incompatibilidades: [],
    ...cambios,
  };
}

test('compara posición, incompatibilidades y medidas entre el AIP y el GRPlugin', () => {
  const grDistinto = gr({
    lat: 40.5,
    incompatibilidades: ['613', '617'],
    wingspanMax: 30,
    lengthMax: 45,
    heightMax: 12,
  });
  const incongruencias = compararAipConGrPlugin(AIP, grDistinto, null);
  assert.deepEqual(
    incongruencias.map((incongruencia) => [incongruencia.campo, incongruencia.aip, incongruencia.grplugin]),
    [
      ['Posición', '40.493925, -3.563844', '40.500000, -3.563844'],
      ['Incompatibilidades', '613, 615', '613, 617'],
      ['WINGSPAN', '36 m', '30 m'],
      ['LENGTH', '40.5 m', '45 m'],
    ],
  );
  assert.ok(incongruencias.every((incongruencia) => incongruencia.nota === 'Prevalece el AIP.'));
  // Si coinciden (o el AIP no aporta medida), no hay incongruencias.
  assert.deepEqual(compararAipConGrPlugin(AIP, gr({ wingspanMax: 36, lengthMax: 40.5, heightMax: 12 }), null), []);
});

test('al importar el AIP lista los stands que solo existen en el GRPlugin', () => {
  const actuales: Stand[] = [
    crearStandDesdeAip(AIP, id),
    crearStandDesdeGrPlugin(gr({ designador: '700', lat: 40.5 }), id),
  ];
  const incongruencias = incongruenciasAlImportarAip(actuales, [AIP], null);
  // El stand 614 viene del AIP y su GRPlugin no tiene datos distintos; el 700 no está en el AIP.
  assert.deepEqual(
    incongruencias.map((incongruencia) => [incongruencia.designador, incongruencia.campo]),
    [['700', 'Solo GRPlugin']],
  );
  assert.equal(incongruencias[0]?.nota, 'No está en el AIP; se conserva.');
});

test('camposCambiadosStand indica las etiquetas de los campos que cambian', () => {
  const base = crearStandDesdeAip(AIP, id);
  assert.deepEqual(camposCambiadosStand(base, base), []);
  const editado: Stand = { ...base, rampa: 'R4', use: 'H', incompatibilidades: ['1'] };
  assert.deepEqual(camposCambiadosStand(base, editado), ['Rampa', 'Incompatibilidades', 'USE']);
});
