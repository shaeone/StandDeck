import assert from 'node:assert/strict';
import test from 'node:test';
import type { AircraftDatabase } from './aircraft-db';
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

test('un aeropuerto correcto no tiene problemas', () => {
  const stands = [
    crearStand('A1', { incompatibilidades: ['A2'] }),
    crearStand('A2', { lat: 40.471, incompatibilidades: ['A1'] }),
    crearStand('A3', { lat: 40.475, lon: -3.55, coord: [{ lat: 40.474, lon: -3.551 }, { lat: 40.476, lon: -3.551 }, { lat: 40.475, lon: -3.549 }] }),
  ];
  assert.deepEqual(analizarSalud(stands), []);
});

test('un stand sin coordenadas es un aviso, no un error', () => {
  const problemas = analizarSalud([crearStand('A1', { lat: Number.NaN, lon: Number.NaN })]);
  assert.equal(problemas.length, 1);
  assert.equal(problemas[0]?.severidad, 'aviso');
  assert.equal(problemas[0]?.codigo, 'coordenadas');
  assert.match(problemas[0]?.mensaje ?? '', /Sin coordenadas/);
});

test('detecta errores que impiden exportar', () => {
  const problemas = analizarSalud([
    crearStand('A1', { wingspanMin: 20, wingspanMax: null, codeMin: 'F', codeMax: 'C' }),
    crearStand('A1', { lat: 95, priority: 9, radio: -1 }),
    crearStand('A2', { blocks: [{ stands: [], wingspan: '', length: null }] }),
    crearStand('A3', { limits: [{ stands: [], wingspan: '20', limitado: 'M', length: 10, longitudLimitada: null }] }),
  ]);
  const errores = problemas.filter((p) => p.severidad === 'error');
  const codigos = new Set(errores.map((p) => p.codigo));
  for (const esperado of [
    'designador-duplicado',
    'coordenadas',
    'prioridad',
    'rango-min-sin-max',
    'code-min-mayor-max',
    'bloqueo-sin-stands',
    'bloqueo-sin-umbral',
    'limite-sin-stands',
    'limite-incompleto',
  ]) {
    assert.ok(codigos.has(esperado as never), `falta ${esperado}`);
  }
  assert.ok(errores.every((p) => p.standId !== ''));
});

test('detecta referencias inexistentes, conflictos y posiciones duplicadas como avisos', () => {
  const problemas = analizarSalud([
    crearStand('A1', {
      callsign: ['IBE', 'RYR'],
      notCallsign: ['ryr'],
      adep: ['LEMD'],
      notAdep: ['lemd'],
      atyp: ['A320'],
      notAtyp: ['a320'],
      via: ['NANDO'],
      notVia: ['NANDO'],
      wtc: 'LM',
      notWtc: 'M',
      engineType: 'J',
      notEngineType: 'J',
      incompatibilidades: ['A1', 'NOEXISTE'],
      blocks: [{ stands: ['A1', 'FANTASMA'], wingspan: 'M', length: null }],
      limits: [{ stands: ['A1', 'OTRO'], wingspan: '20', limitado: '15', length: null, longitudLimitada: null }],
    }),
    crearStand('A2', { lat: 40.47, lon: -3.56 }),
  ]);
  const avisos = problemas.filter((p) => p.severidad === 'aviso');
  const codigos = new Set(avisos.map((p) => p.codigo));
  for (const esperado of [
    'conflicto-callsign',
    'conflicto-adep',
    'conflicto-atyp',
    'conflicto-via',
    'conflicto-wtc',
    'conflicto-motor',
    'ubicacion-duplicada',
    'incompatibilidad-propia',
    'incompatibilidad-inexistente',
    'bloqueo-propio',
    'bloqueo-inexistente',
    'limite-propio',
    'limite-inexistente',
  ]) {
    assert.ok(codigos.has(esperado as never), `falta ${esperado}`);
  }
  assert.ok(avisos.every((p) => p.severidad === 'aviso'));
});

test('avisa de BLOCKS no recíprocos y no marca los que sí lo son', () => {
  const problemas = analizarSalud([
    crearStand('A1', {
      incompatibilidades: ['A2'],
      blocks: [{ stands: ['A3'], wingspan: '36', length: null }],
    }),
    crearStand('A2', { lat: 40.471, incompatibilidades: ['A1'] }),
    crearStand('A3', { lat: 40.472 }),
    crearStand('A4', { lat: 40.473, blocks: [{ stands: ['A5'], wingspan: '36', length: null }] }),
    crearStand('A5', { lat: 40.474, incompatibilidades: ['A4'] }),
  ]);
  const noReciprocos = problemas.filter((problema) => problema.codigo === 'bloqueo-no-reciproco');
  assert.equal(noReciprocos.length, 1);
  assert.equal(noReciprocos[0]?.standId, 'A1');
  assert.equal(noReciprocos[0]?.severidad, 'aviso');
  assert.match(noReciprocos[0]?.mensaje ?? '', /A1 bloquea a A3, pero A3 no bloquea a A1/);
});

test('avisa de LIMITS contradictorios (por debajo del mínimo) y de LIMITS mutuos', () => {
  const problemas = analizarSalud([
    crearStand('B1', {
      limits: [
        { stands: ['B2'], wingspan: '40', limitado: '24', length: 50, longitudLimitada: 20 },
        { stands: ['B3'], wingspan: '40', limitado: 'B', length: null, longitudLimitada: null },
        { stands: ['B4'], wingspan: '40', limitado: '20', length: null, longitudLimitada: null },
      ],
    }),
    crearStand('B2', { lat: 40.471, wingspanMin: 30, wingspanMax: 60, lengthMin: 25, lengthMax: 60 }),
    crearStand('B3', { lat: 40.472, codeMin: 'D', codeMax: 'F' }),
    crearStand('B4', {
      lat: 40.473,
      limits: [{ stands: ['B1'], wingspan: '40', limitado: '20', length: null, longitudLimitada: null }],
    }),
    crearStand('B5', {
      lat: 40.474,
      limits: [{ stands: ['B6'], wingspan: '40', limitado: '20', length: null, longitudLimitada: null }],
    }),
    crearStand('B6', { lat: 40.475, wingspanMin: 15, wingspanMax: 40 }),
  ]);
  const contradictorios = problemas.filter((problema) => problema.codigo === 'limite-contradictorio');
  assert.equal(contradictorios.length, 3);
  assert.ok(contradictorios.every((problema) => problema.standId === 'B1' && problema.severidad === 'aviso'));
  assert.ok(contradictorios.some((problema) => /envergadura de B2 a 24, por debajo del mínimo permitido \(30 m\)/.test(problema.mensaje)));
  assert.ok(contradictorios.some((problema) => /longitud de B2 a 20 m, por debajo del mínimo permitido \(25 m\)/.test(problema.mensaje)));
  assert.ok(contradictorios.some((problema) => /envergadura de B3 a B, por debajo del mínimo permitido \(36 m\)/.test(problema.mensaje)));
  assert.equal(problemas.some((problema) => problema.codigo === 'limite-contradictorio' && problema.standId === 'B5'), false);

  const mutuos = problemas.filter((problema) => problema.codigo === 'limite-mutuo');
  assert.equal(mutuos.length, 1);
  assert.equal(mutuos[0]?.standId, 'B1');
  assert.match(mutuos[0]?.mensaje ?? '', /B1 limita a B4 y B4 limita a B1/);
});

test('avisa de stands duplicados aunque tengan rampas distintas', () => {
  const problemas = analizarSalud([
    crearStand('A1', { rampa: 'R-1', lat: 40.47 }),
    crearStand('A1', { rampa: 'R-4', lat: 40.48 }),
  ]);
  const duplicados = problemas.filter((p) => p.codigo === 'designador-duplicado');
  assert.equal(duplicados.length, 2);
  assert.ok(duplicados.every((p) => p.severidad === 'error'));
  assert.ok(duplicados.every((p) => /Stand duplicado: hay 2 stands con el designador "A1"/.test(p.mensaje)));
  assert.ok(duplicados.some((p) => /rampa R-1/.test(p.mensaje)));
  assert.ok(duplicados.some((p) => /rampa R-4/.test(p.mensaje)));
  assert.ok(duplicados.every((p) => /GRPlugin no admite designadores repetidos/.test(p.mensaje)));
});

test('un código de Máx. aeronave que no existe en la base de datos es un error', () => {
  const db: AircraftDatabase = {
    B738: {
      icaoCode: 'B738',
      manufacturer: 'Boeing',
      model: '737-800',
      wingspanM: 34.3,
      wingspanWithWingletsM: 35.9,
      lengthM: 39.5,
      tailHeightM: 12.5,
      wtcIcao: 'M',
      wtcFaa: 'Large',
      mtowKg: 79015,
      approachSpeedKt: 140,
      sourceVersion: '2025-01-01',
    },
  };
  const problemas = analizarSalud(
    [
      crearStand('A1', { maxAcft: 'B738' }),
      crearStand('A2', { lat: 40.471, maxAcft: 'XXXX' }),
      crearStand('A3', { lat: 40.472, maxAcft: '30 m' }),
      crearStand('A4', { lat: 40.473, maxAcft: '' }),
    ],
    db,
  );
  const desconocidos = problemas.filter((p) => p.codigo === 'aeronave-desconocida');
  assert.equal(desconocidos.length, 1);
  assert.equal(desconocidos[0]?.standId, 'A2');
  assert.equal(desconocidos[0]?.severidad, 'error');
  assert.match(desconocidos[0]?.mensaje ?? '', /«XXXX» no existe en la base de datos de aeronaves/);
  // Sin base de datos cargada no se puede comprobar el código.
  assert.equal(
    analizarSalud([crearStand('A2', { maxAcft: 'XXXX' })]).filter(
      (p) => p.codigo === 'aeronave-desconocida',
    ).length,
    0,
  );
});

test('ordena primero los errores y después los avisos por designador', () => {
  const problemas = analizarSalud([
    crearStand('B2', { lat: 40.471, adep: ['LE'], notAdep: ['LE'] }),
    crearStand('B4', { lat: 40.472, wingspanMin: 10, wingspanMax: null }),
    crearStand('B1', { lat: 40.473, coord: [{ lat: 40, lon: -3 }, { lat: 40.1, lon: -3 }] }),
    crearStand('B3', { lat: 40.474, adep: ['LE'], notAdep: ['LE'] }),
  ]);
  assert.equal(problemas[0]?.severidad, 'error');
  assert.equal(problemas[0]?.designador, 'B4');
  assert.equal(problemas[problemas.length - 1]?.designador, 'B3');
});
