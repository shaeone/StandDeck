import assert from 'node:assert/strict';
import test from 'node:test';
import { valoresGrPluginPorDefecto } from './defaults';
import { crearGruposMapa, idsDeStandsConValores } from './grupos-indicativos';
import type { Stand } from './types';

function crearStand(id: string, lat: number, lon: number, extra: Partial<Stand> = {}): Stand {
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
    lat,
    lon,
    radio: 32,
    ...extra,
  };
}

test('agrupa por el mismo conjunto de indicativos sin distinguir orden, mayúsculas ni repetidos', () => {
  const a = crearStand('a', 40.47, -3.56, { callsign: ['IBE', 'AEA'] });
  const b = crearStand('b', 40.4704, -3.56, { callsign: ['aea', 'IBE', 'ibe'] });
  const c = crearStand('c', 40.4708, -3.56, { callsign: ['IBE'] });
  const sin = crearStand('sin', 40.4712, -3.56, { callsign: ['  '] });
  const todos = [a, b, c, sin];

  const grupos = crearGruposMapa(todos, todos, ['callsign']);

  assert.deepEqual(
    grupos.map((grupo) => grupo.valores),
    [
      ['AEA', 'IBE'],
      ['IBE'],
    ],
  );
  const grupoIbe = grupos.find((grupo) => grupo.valores.length === 1);
  assert.equal(grupoIbe?.campo, 'callsign');
  assert.deepEqual(grupoIbe?.ids, ['c']);
  assert.deepEqual(grupoIbe?.poligonos, []);
  const grupoAea = grupos.find((grupo) => grupo.valores.length === 2);
  assert.deepEqual(grupoAea?.valores, ['AEA', 'IBE']);
  assert.deepEqual(grupoAea?.ids, ['a', 'b']);
  assert.notEqual(grupoAea?.color, grupoIbe?.color);
});

test('agrupa por ADEP y por NOTCALLSIGN de la misma forma', () => {
  const a = crearStand('a', 40.47, -3.56, { adep: ['LEPA'], notCallsign: ['RYR'] });
  const b = crearStand('b', 40.4704, -3.56, {
    adep: ['lepa', 'LEPA'],
    notCallsign: ['RYR', 'VLG'],
  });
  const c = crearStand('c', 40.4708, -3.56, { adep: ['LEMD'], notCallsign: ['VLG'] });
  const todos = [a, b, c];

  const porAdep = crearGruposMapa(todos, todos, ['adep']);
  assert.deepEqual(
    porAdep.map((grupo) => [grupo.campo, grupo.valores, grupo.ids]),
    [
      ['adep', ['LEMD'], ['c']],
      ['adep', ['LEPA'], ['a', 'b']],
    ],
  );
  const grupoLepa = porAdep.find((grupo) => grupo.valores[0] === 'LEPA');
  assert.deepEqual(grupoLepa?.poligonos[0]?.valores, ['LEPA']);
  assert.equal(grupoLepa?.poligonos.length, 1);

  const porNotCallsign = crearGruposMapa(todos, todos, ['notCallsign']);
  assert.deepEqual(
    porNotCallsign.map((grupo) => [grupo.campo, grupo.valores, grupo.ids]),
    [
      ['notCallsign', ['RYR'], ['a']],
      ['notCallsign', ['RYR', 'VLG'], ['b']],
      ['notCallsign', ['VLG'], ['c']],
    ],
  );
});

test('los stands sin valores en el campo no forman grupo', () => {
  const con = crearStand('con', 40.47, -3.56, { adep: ['LEPA'] });
  const sin = crearStand('sin', 40.4702, -3.56, { adep: ['  '] });
  const todos = [con, sin];

  assert.deepEqual(
    crearGruposMapa(todos, todos, ['adep']).map((grupo) => grupo.ids),
    [['con']],
  );
  assert.deepEqual(crearGruposMapa([sin], [sin], ['adep']), []);
});

test('agrupa a la vez por varios campos marcados con colores distintos', () => {
  const a = crearStand('a', 40.47, -3.56, { callsign: ['IBE'], adep: ['LEPA'] });
  const b = crearStand('b', 40.4704, -3.56, { callsign: ['IBE'], adep: ['LEMD'] });
  const todos = [a, b];

  const grupos = crearGruposMapa(todos, todos, ['callsign', 'adep']);
  assert.deepEqual(
    grupos.map((grupo) => [grupo.campo, grupo.valores, grupo.ids]),
    [
      ['callsign', ['IBE'], ['a', 'b']],
      ['adep', ['LEMD'], ['b']],
      ['adep', ['LEPA'], ['a']],
    ],
  );
  assert.equal(new Set(grupos.map((grupo) => grupo.color)).size, 3);
});

test('el polígono solo incluye los stands más cercanos del grupo', () => {
  const a = crearStand('a', 40.47, -3.56, { callsign: ['IBE'] });
  const b = crearStand('b', 40.4704, -3.56, { callsign: ['IBE'] });
  const lejos = crearStand('lejos', 40.48, -3.56, { callsign: ['IBE'] });
  const otroLejos = crearStand('otroLejos', 40.4804, -3.56, { callsign: ['IBE'] });
  const todos = [a, b, lejos, otroLejos];

  const grupos = crearGruposMapa(todos, todos, ['callsign']);
  assert.equal(grupos.length, 1);
  const grupo = grupos[0];
  assert.ok(grupo);
  assert.deepEqual(grupo.ids, ['a', 'b', 'lejos', 'otroLejos']);
  // Dos polígonos: los dos cercanos y los dos lejanos entre sí.
  assert.equal(grupo.poligonos.length, 2);
  const cercano = grupo.poligonos.find((poligono) => poligono.ids.includes('a'));
  assert.deepEqual(cercano?.ids, ['a', 'b']);
  const lejano = grupo.poligonos.find((poligono) => poligono.ids.includes('lejos'));
  assert.deepEqual(lejano?.ids, ['lejos', 'otroLejos']);

  // Un stand aislado del grupo no tiene polígono.
  const aislado = crearStand('aislado', 40.5, -3.56, { callsign: ['IBE'] });
  const gruposAislado = crearGruposMapa([a, b, aislado], [a, b, aislado], ['callsign']);
  const grupoAislado = gruposAislado[0];
  assert.deepEqual(grupoAislado?.ids, ['a', 'b', 'aislado']);
  assert.equal(grupoAislado?.poligonos.length, 1);
  assert.deepEqual(grupoAislado?.poligonos[0]?.ids, ['a', 'b']);
});

test('el polígono rodea los stands y la etiqueta queda en la esquina inferior derecha', () => {
  const a = crearStand('a', 40.47, -3.56, { callsign: ['IBE'] });
  const b = crearStand('b', 40.4703, -3.5602, { callsign: ['IBE'] });
  const grupos = crearGruposMapa([a, b], [a, b], ['callsign']);
  const poligono = grupos[0]?.poligonos[0];
  assert.ok(poligono);
  assert.ok(poligono.puntos.length >= 3);
  const latitudes = poligono.puntos.map((punto) => punto.lat);
  const longitudes = poligono.puntos.map((punto) => punto.lon);
  // La envolvente contiene los centros de los stands y tiene margen.
  assert.ok(Math.min(...latitudes) < 40.47);
  assert.ok(Math.max(...latitudes) > 40.4703);
  assert.ok(Math.min(...longitudes) < -3.5602);
  assert.ok(Math.max(...longitudes) > -3.56);
  // Esquina inferior derecha = menor latitud y mayor longitud.
  assert.equal(poligono.etiqueta.lat, Math.min(...latitudes));
  assert.equal(poligono.etiqueta.lon, Math.max(...longitudes));
  assert.equal(poligono.campo, 'callsign');
  assert.deepEqual(poligono.valores, ['IBE']);
});

test('el color de cada grupo es estable aunque el filtro oculte otros grupos', () => {
  const a = crearStand('a', 40.47, -3.56, { callsign: ['IBE'] });
  const b = crearStand('b', 40.4702, -3.56, { callsign: ['AEA'] });
  const c = crearStand('c', 40.4704, -3.56, { callsign: ['VLG'] });
  const todos = [a, b, c];
  const completo = crearGruposMapa(todos, todos, ['callsign']);
  const filtrado = crearGruposMapa([c], todos, ['callsign']);
  const colorC = completo.find((grupo) => grupo.valores[0] === 'VLG')?.color;
  assert.equal(filtrado[0]?.color, colorC);
  assert.equal(new Set(completo.map((grupo) => grupo.color)).size, 3);
});

test('ignora los stands sin coordenadas para los polígonos pero los mantiene en el grupo', () => {
  const a = crearStand('a', 40.47, -3.56, { callsign: ['IBE'] });
  const b = crearStand('b', 40.4702, -3.56, { callsign: ['IBE'] });
  const sinCoord = crearStand('sinCoord', Number.NaN, Number.NaN, { callsign: ['IBE'] });
  const todos = [a, b, sinCoord];
  const grupos = crearGruposMapa(todos, todos, ['callsign']);
  assert.deepEqual(grupos[0]?.ids, ['a', 'b', 'sinCoord']);
  assert.deepEqual(grupos[0]?.poligonos[0]?.ids, ['a', 'b']);
});

test('idsDeStandsConValores devuelve los stands con esos valores exactos en el campo', () => {
  const a = crearStand('a', 40.47, -3.56, {
    callsign: ['IBE', 'AEA'],
    adep: ['LEPA'],
    notCallsign: ['RYR'],
  });
  const b = crearStand('b', 40.4702, -3.56, {
    callsign: ['AEA'],
    adep: ['LEMD'],
    notCallsign: ['VLG'],
  });
  const c = crearStand('c', 40.4704, -3.56, {
    callsign: ['VLG'],
    adep: ['LEPA'],
    notCallsign: ['RYR', 'VLG'],
  });
  const todos = [a, b, c];

  assert.deepEqual(idsDeStandsConValores(todos, 'callsign', ['AEA']), ['b']);
  assert.deepEqual(idsDeStandsConValores(todos, 'callsign', ['IBE', 'AEA']), ['a']);
  assert.deepEqual(idsDeStandsConValores(todos, 'adep', ['LEPA']), ['a', 'c']);
  assert.deepEqual(idsDeStandsConValores(todos, 'notCallsign', ['RYR', 'VLG']), ['c']);
  assert.deepEqual(idsDeStandsConValores(todos, 'callsign', ['LEPA']), []);
  assert.deepEqual(idsDeStandsConValores(todos, 'adep', []), []);
});
