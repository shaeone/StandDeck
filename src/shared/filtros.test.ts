import assert from 'node:assert/strict';
import test from 'node:test';
import { valoresGrPluginPorDefecto } from './defaults';
import { FILTROS_VACIOS, filtrarStands, type Filtros } from './filtros';
import type { Stand } from './types';

function crearStand(id: string, extra: Partial<Stand> = {}): Stand {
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
    ...extra,
  };
}

function conFiltros(cambios: Partial<Filtros>): Filtros {
  return { ...FILTROS_VACIOS, ...cambios };
}

test('sin filtros devuelve todos los stands', () => {
  const stands = [crearStand('a'), crearStand('b')];
  assert.deepEqual(filtrarStands(stands, FILTROS_VACIOS), stands);
});

test('filtra por Schengen, no Schengen y cualquiera', () => {
  const stands = [
    crearStand('a', { schengen: 'schengen' }),
    crearStand('b', { schengen: 'non-schengen' }),
    crearStand('c', { schengen: 'cualquiera' }),
  ];
  const ids = (filtros: Partial<Filtros>): string[] =>
    filtrarStands(stands, conFiltros(filtros)).map((stand) => stand.id);

  assert.deepEqual(ids({ schengen: 'schengen' }), ['a']);
  assert.deepEqual(ids({ schengen: 'non-schengen' }), ['b']);
  assert.deepEqual(ids({ schengen: 'cualquiera' }), ['c']);
  assert.deepEqual(ids({ schengen: '' }), ['a', 'b', 'c']);
});

test('filtra por CODE mínimo y CODE máximo exactos', () => {
  const stands = [
    crearStand('a', { codeMin: 'B', codeMax: 'D' }),
    crearStand('b', { codeMin: 'C', codeMax: 'E' }),
    crearStand('c', { codeMin: '', codeMax: '' }),
  ];
  const ids = (filtros: Partial<Filtros>): string[] =>
    filtrarStands(stands, conFiltros(filtros)).map((stand) => stand.id);

  assert.deepEqual(ids({ codeMin: 'B' }), ['a']);
  assert.deepEqual(ids({ codeMax: 'E' }), ['b']);
  assert.deepEqual(ids({ codeMin: 'C', codeMax: 'E' }), ['b']);
  assert.deepEqual(ids({ codeMin: '', codeMax: '' }), ['a', 'b', 'c']);
  assert.deepEqual(ids({ codeMin: 'F' }), []);
});

test('filtra por la prioridad exacta, incluida la prioridad 0', () => {
  const stands = [
    crearStand('negativa', { priority: -2 }),
    crearStand('neutra', { priority: 0 }),
    crearStand('positiva', { priority: 3 }),
  ];
  const ids = (prioridad: Filtros['prioridad']): string[] =>
    filtrarStands(stands, conFiltros({ prioridad })).map((stand) => stand.id);

  assert.deepEqual(ids(''), ['negativa', 'neutra', 'positiva']);
  assert.deepEqual(ids(0), ['neutra']);
  assert.deepEqual(ids(-2), ['negativa']);
  assert.deepEqual(ids(3), ['positiva']);
  assert.deepEqual(ids(1), []);
});

test('filtra por letras asignadas de WTC, USE y ENGINE TYPE', () => {
  const stands = [
    crearStand('lm-ah', { wtc: 'LM', use: 'AH', engineType: 'JT' }),
    crearStand('sin-datos', { wtc: '', use: '', engineType: '' }),
    crearStand('h-m', { wtc: 'H', use: 'M', engineType: 'P' }),
    crearStand('minusculas', { wtc: 'lm', use: 'ah', engineType: 'jt' }),
  ];
  const ids = (filtros: Partial<Filtros>): string[] =>
    filtrarStands(stands, conFiltros(filtros)).map((stand) => stand.id);

  // Marcar una letra muestra solo los stands que la tienen asignada.
  assert.deepEqual(ids({ wtc: 'M' }), ['lm-ah', 'minusculas']);
  assert.deepEqual(ids({ wtc: 'H' }), ['h-m']);
  assert.deepEqual(ids({ wtc: 'J' }), []);
  assert.deepEqual(ids({ use: 'H' }), ['lm-ah', 'minusculas']);
  assert.deepEqual(ids({ use: 'M' }), ['h-m']);
  assert.deepEqual(ids({ use: 'A' }), ['lm-ah', 'minusculas']);
  assert.deepEqual(ids({ use: 'T' }), []);
  assert.deepEqual(ids({ engineType: 'J' }), ['lm-ah', 'minusculas']);
  assert.deepEqual(ids({ engineType: 'P' }), ['h-m']);
  assert.deepEqual(ids({ engineType: 'E' }), []);
  // Varias letras marcadas: stands con alguna de ellas asignada.
  assert.deepEqual(ids({ wtc: 'LH' }), ['lm-ah', 'h-m', 'minusculas']);
  assert.deepEqual(ids({ wtc: 'HJ' }), ['h-m']);
  assert.deepEqual(ids({ use: 'HM' }), ['lm-ah', 'h-m', 'minusculas']);
  assert.deepEqual(ids({ engineType: 'JP' }), ['lm-ah', 'h-m', 'minusculas']);
  // Sin letras marcadas no filtra.
  assert.deepEqual(ids({ wtc: '', use: '', engineType: '' }), [
    'lm-ah',
    'sin-datos',
    'h-m',
    'minusculas',
  ]);
});

test('filtra por designador con comodines y alternativas', () => {
  const stands = [
    crearStand('A'),
    crearStand('12A'),
    crearStand('3'),
    crearStand('31'),
    crearStand('312'),
    crearStand('B1'),
    crearStand('T4'),
  ];
  const ids = (designador: string): string[] =>
    filtrarStands(stands, conFiltros({ designador })).map((stand) => stand.id);

  assert.deepEqual(ids('*A'), ['A', '12A']);
  assert.deepEqual(ids('3*'), ['3', '31', '312']);
  assert.deepEqual(ids('3**'), ['312']);
  assert.deepEqual(ids('T'), ['T4']);
  assert.deepEqual(ids('A,312'), ['A', '12A', '312']);
  assert.deepEqual(ids('2a'), ['12A']);
  assert.deepEqual(ids(''), ['A', '12A', '3', '31', '312', 'B1', 'T4']);
});

test('CALLSIGN y NOTADEP admiten comodines y varias alternativas', () => {
  const stands = [
    crearStand('aea', { callsign: ['IBE', 'AEA'], notAdep: ['EG', 'LF'] }),
    crearStand('vlg', { callsign: ['VLG'], notAdep: ['LE', 'LF'] }),
    crearStand('ryr', { callsign: ['RYR'], notAdep: ['LE'] }),
    crearStand('vacio', { callsign: [], notAdep: [] }),
  ];
  const ids = (filtros: Partial<Filtros>): string[] =>
    filtrarStands(stands, conFiltros(filtros)).map((stand) => stand.id);

  assert.deepEqual(ids({ callsign: 'AE*' }), ['aea']);
  assert.deepEqual(ids({ callsign: '*A' }), ['aea']);
  assert.deepEqual(ids({ callsign: 'IBE,VLG' }), ['aea', 'vlg']);
  assert.deepEqual(ids({ callsign: 'ryr' }), ['ryr']);
  assert.deepEqual(ids({ callsign: 'ZZZ' }), []);
  assert.deepEqual(ids({ notAdep: 'E*' }), ['aea']);
  assert.deepEqual(ids({ notAdep: '*E' }), ['vlg', 'ryr']);
  assert.deepEqual(ids({ notAdep: 'EG,LE' }), ['aea', 'vlg', 'ryr']);
  assert.deepEqual(ids({ notAdep: 'L*' }), ['aea', 'vlg', 'ryr']);
});

test('filtra por CALLSIGN y NOTADEP sin distinguir mayúsculas', () => {
  const stands = [
    crearStand('ibe', { callsign: ['IBE', 'AEA'], notAdep: ['EG'] }),
    crearStand('ryr', { callsign: ['RYR'], notAdep: ['LE', 'LF'] }),
    crearStand('vacio', { callsign: [], notAdep: [] }),
  ];
  const ids = (filtros: Partial<Filtros>): string[] =>
    filtrarStands(stands, conFiltros(filtros)).map((stand) => stand.id);

  assert.deepEqual(ids({ callsign: 'ibe' }), ['ibe']);
  assert.deepEqual(ids({ callsign: 'AEA' }), ['ibe']);
  assert.deepEqual(ids({ callsign: 'ry' }), ['ryr']);
  assert.deepEqual(ids({ callsign: '  ryR  ' }), ['ryr']);
  assert.deepEqual(ids({ callsign: 'ZZZ' }), []);
  assert.deepEqual(ids({ callsign: '' }), ['ibe', 'ryr', 'vacio']);
  assert.deepEqual(ids({ callsign: '   ' }), ['ibe', 'ryr', 'vacio']);
  assert.deepEqual(ids({ notAdep: 'eg' }), ['ibe']);
  assert.deepEqual(ids({ notAdep: 'lf' }), ['ryr']);
  assert.deepEqual(ids({ notAdep: 'LE' }), ['ryr']);
  assert.deepEqual(ids({ notAdep: 'ZZ' }), []);
  assert.deepEqual(ids({ notAdep: '' }), ['ibe', 'ryr', 'vacio']);
});

test('combina todos los filtros a la vez con los campos AIP y GRPlugin', () => {
  const stands = [
    crearStand('a', {
      rampa: 'R1',
      maxAcft: 'B738',
      salida: 'autonoma',
      schengen: 'schengen',
      wtc: 'LM',
      use: 'AH',
      priority: 0,
      callsign: ['IBE', 'AEA'],
      notAdep: ['EG'],
    }),
    crearStand('b', {
      rampa: 'R1',
      maxAcft: 'B738',
      salida: 'autonoma',
      schengen: 'schengen',
      wtc: 'H',
      use: 'A',
      priority: 0,
      callsign: ['IBE'],
      notAdep: ['LE'],
    }),
    crearStand('c', {
      rampa: 'R2',
      maxAcft: 'B789',
      salida: 'remolcada',
      schengen: 'non-schengen',
      wtc: 'LM',
      use: 'AH',
      priority: 2,
      callsign: ['RYR'],
      notAdep: ['EG'],
    }),
  ];

  const resultado = filtrarStands(
    stands,
    conFiltros({
      rampa: 'R1',
      maxAcft: 'B738',
      salida: 'autonoma',
      schengen: 'schengen',
      wtc: 'M',
      use: 'H',
      prioridad: 0,
      callsign: 'aea',
      notAdep: 'eg',
    }),
  );
  assert.deepEqual(resultado.map((stand) => stand.id), ['a']);

  const sinCoincidencias = filtrarStands(
    stands,
    conFiltros({ schengen: 'schengen', wtc: 'M', use: 'H', prioridad: 2, callsign: 'IBE', notAdep: 'EG' }),
  );
  assert.deepEqual(sinCoincidencias, []);
});
