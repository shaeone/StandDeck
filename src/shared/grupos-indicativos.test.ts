import assert from 'node:assert/strict';
import test from 'node:test';
import { valoresGrPluginPorDefecto } from './defaults';
import { crearGruposIndicativos } from './grupos-indicativos';
import type { Stand } from './types';

function crearStand(id: string, lat: number, lon: number, callsign: string[]): Stand {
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
    callsign,
    lat,
    lon,
    radio: 32,
  };
}

test('agrupa por el mismo conjunto de indicativos sin distinguir orden, mayúsculas ni repetidos', () => {
  const a = crearStand('a', 40.47, -3.56, ['IBE', 'AEA']);
  const b = crearStand('b', 40.4704, -3.56, ['aea', 'IBE', 'ibe']);
  const c = crearStand('c', 40.4708, -3.56, ['IBE']);
  const sin = crearStand('sin', 40.4712, -3.56, ['  ']);

  const grupos = crearGruposIndicativos([a, b, c, sin]);

  assert.deepEqual(
    grupos.map((grupo) => grupo.indicativos),
    [
      ['AEA', 'IBE'],
      ['IBE'],
    ],
  );
  const grupoIbe = grupos.find((grupo) => grupo.indicativos.length === 1);
  assert.deepEqual(grupoIbe?.ids, ['c']);
  assert.deepEqual(grupoIbe?.poligonos, []);
  const grupoAea = grupos.find((grupo) => grupo.indicativos.length === 2);
  assert.deepEqual(grupoAea?.indicativos, ['AEA', 'IBE']);
  assert.deepEqual(grupoAea?.ids, ['a', 'b']);
  assert.notEqual(grupoAea?.color, grupoIbe?.color);
});

test('el polígono solo incluye los stands más cercanos del grupo', () => {
  const a = crearStand('a', 40.47, -3.56, ['IBE']);
  const b = crearStand('b', 40.4704, -3.56, ['IBE']);
  const lejos = crearStand('lejos', 40.48, -3.56, ['IBE']);
  const otroLejos = crearStand('otroLejos', 40.4804, -3.56, ['IBE']);

  const grupos = crearGruposIndicativos([a, b, lejos, otroLejos]);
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
  const aislado = crearStand('aislado', 40.5, -3.56, ['IBE']);
  const gruposAislado = crearGruposIndicativos([a, b, aislado]);
  const grupoAislado = gruposAislado[0];
  assert.deepEqual(grupoAislado?.ids, ['a', 'b', 'aislado']);
  assert.equal(grupoAislado?.poligonos.length, 1);
  assert.deepEqual(grupoAislado?.poligonos[0]?.ids, ['a', 'b']);
});

test('el polígono rodea los stands y la etiqueta queda en la esquina inferior derecha', () => {
  const a = crearStand('a', 40.47, -3.56, ['IBE']);
  const b = crearStand('b', 40.4703, -3.5602, ['IBE']);
  const grupos = crearGruposIndicativos([a, b]);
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
  assert.deepEqual(poligono.indicativos, ['IBE']);
});

test('el color de cada grupo es estable aunque el filtro oculte otros grupos', () => {
  const a = crearStand('a', 40.47, -3.56, ['IBE']);
  const b = crearStand('b', 40.4702, -3.56, ['AEA']);
  const c = crearStand('c', 40.4704, -3.56, ['VLG']);
  const todos = [a, b, c];
  const completo = crearGruposIndicativos(todos);
  const filtrado = crearGruposIndicativos([c], todos);
  const colorC = completo.find((grupo) => grupo.indicativos[0] === 'VLG')?.color;
  assert.equal(filtrado[0]?.color, colorC);
  assert.equal(new Set(completo.map((grupo) => grupo.color)).size, 3);
});

test('ignora los stands sin coordenadas para los polígonos pero los mantiene en el grupo', () => {
  const a = crearStand('a', 40.47, -3.56, ['IBE']);
  const b = crearStand('b', 40.4702, -3.56, ['IBE']);
  const sinCoord = crearStand('sinCoord', Number.NaN, Number.NaN, ['IBE']);
  const grupos = crearGruposIndicativos([a, b, sinCoord]);
  assert.deepEqual(grupos[0]?.ids, ['a', 'b', 'sinCoord']);
  assert.deepEqual(grupos[0]?.poligonos[0]?.ids, ['a', 'b']);
});
