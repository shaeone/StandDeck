import assert from 'node:assert/strict';
import test from 'node:test';
import { valoresGrPluginPorDefecto } from './defaults';
import { FILTROS_VACIOS, type Filtros } from './filtros';
import {
  COLOR_SIN_DATOS,
  categoriasTema,
  colorTema,
  crearLeyendaTema,
  ETIQUETA_TEMA_MAPA,
  resolverTemaMapa,
  type TemaMapa,
} from './tema-mapa';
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

function conFiltros(cambios: Partial<Filtros>): Filtros {
  return { ...FILTROS_VACIOS, ...cambios };
}

test('el tema automático sigue el filtro activo y por defecto usa salida', () => {
  assert.equal(resolverTemaMapa(FILTROS_VACIOS, 'auto'), 'salida');
  assert.equal(resolverTemaMapa(conFiltros({ use: 'H', wtc: 'M' }), 'auto'), 'wtc');
  assert.equal(resolverTemaMapa(conFiltros({ prioridad: 0 }), 'auto'), 'prioridad');
  assert.equal(resolverTemaMapa(conFiltros({ schengen: 'schengen', prioridad: 2 }), 'auto'), 'schengen');
  assert.equal(resolverTemaMapa(conFiltros({ engineType: 'J' }), 'auto'), 'engineType');
  assert.equal(resolverTemaMapa(conFiltros({ codeMin: 'C' }), 'auto'), 'codeMin');
  assert.equal(resolverTemaMapa(conFiltros({ codeMax: 'E' }), 'auto'), 'codeMax');
  assert.equal(resolverTemaMapa(conFiltros({ codeMin: 'C', codeMax: 'E' }), 'auto'), 'codeMin');
  assert.equal(resolverTemaMapa(conFiltros({ schengen: 'schengen' }), 'salida'), 'salida');
});

test('el desplegable de tema admite agrupar por indicativos, ADEP y NOTCALLSIGN', () => {
  assert.equal(ETIQUETA_TEMA_MAPA.grupoCallsign, 'Indicativos');
  assert.equal(ETIQUETA_TEMA_MAPA.grupoAdep, 'ADEP');
  assert.equal(ETIQUETA_TEMA_MAPA.grupoNotCallsign, 'NOTCALLSIGN');
  // Con una opción de agrupación, el tema base no se usa.
  assert.equal(resolverTemaMapa(FILTROS_VACIOS, 'grupoCallsign'), 'salida');
  assert.equal(resolverTemaMapa(conFiltros({ use: 'H' }), 'grupoAdep'), 'salida');
  assert.equal(resolverTemaMapa(conFiltros({ wtc: 'M' }), 'grupoNotCallsign'), 'salida');
});

test('la leyenda muestra solo las categorías visibles y colores estables', () => {
  const todos = [
    crearStand('a', { salida: 'autonoma', wtc: 'M', priority: -1 }),
    crearStand('b', { salida: 'remolcada', wtc: '', priority: 0 }),
    crearStand('c', { salida: 'autonoma', wtc: 'LM', priority: 0 }),
  ];
  const leyenda = crearLeyendaTema('wtc', todos, todos.slice(0, 1));
  assert.equal(leyenda.tema, 'wtc');
  assert.equal(leyenda.titulo, 'WTC');
  assert.deepEqual(leyenda.categorias.map((c) => c.etiqueta), ['M']);

  // El color de WTC M no cambia aunque M y LM se vean por separado.
  assert.equal(colorTema(todos[0]!, 'wtc', todos), leyenda.categorias[0]?.color);

  const prioridad = crearLeyendaTema('prioridad', todos, todos);
  assert.deepEqual(prioridad.categorias.map((c) => c.etiqueta), ['−1', '0']);
  assert.equal(colorTema(todos[0]!, 'prioridad', todos), '#f97316');
  assert.equal(colorTema(todos[1]!, 'schengen', todos), '#2dd4bf');
  assert.equal(crearLeyendaTema('salida', todos, todos.slice(0, 1)).categorias[0]?.color, '#22c55e');
});

test('cada caso tiene un color distinto y los valores sin datos son grises', () => {
  const todos = [
    crearStand('a', { salida: 'autonoma', schengen: 'schengen', priority: -3, wtc: 'LM', use: 'AH', engineType: 'JT', codeMin: 'B', codeMax: 'E' }),
    crearStand('b', { salida: 'remolcada', schengen: 'non-schengen', priority: -2, wtc: 'H', use: 'A', engineType: 'P', codeMin: 'C', codeMax: 'F' }),
    crearStand('c', { salida: 'ambas', schengen: 'cualquiera', priority: -1, wtc: 'M', use: 'M', engineType: '', codeMin: '', codeMax: 'D' }),
    crearStand('d', { salida: 'desconocida', priority: 0, wtc: '', use: '', engineType: 'J', codeMin: 'B', codeMax: '' }),
    crearStand('e', { priority: 1, wtc: 'J', engineType: 'E', codeMin: 'A', codeMax: 'C' }),
    crearStand('f', { priority: 2, engineType: 'P', codeMin: '', codeMax: 'F' }),
    crearStand('g', { priority: 3, engineType: 'JT', codeMin: 'C', codeMax: 'C' }),
  ];
  const temas: TemaMapa[] = ['salida', 'schengen', 'prioridad', 'wtc', 'use', 'engineType', 'codeMin', 'codeMax'];
  for (const tema of temas) {
    const categorias = categoriasTema(tema, todos);
    assert.equal(
      new Set(categorias.map((categoria) => categoria.color)).size,
      categorias.length,
      `colores repetidos en ${tema}`,
    );
  }
  assert.equal(colorTema(todos[3]!, 'salida', todos), COLOR_SIN_DATOS);
  assert.equal(colorTema(todos[3]!, 'wtc', todos), COLOR_SIN_DATOS);
  assert.equal(colorTema(todos[3]!, 'use', todos), COLOR_SIN_DATOS);
  assert.equal(colorTema(todos[2]!, 'codeMin', todos), COLOR_SIN_DATOS);
  assert.equal(colorTema(todos[3]!, 'codeMax', todos), COLOR_SIN_DATOS);
  assert.equal(colorTema(todos[2]!, 'engineType', todos), COLOR_SIN_DATOS);
  assert.equal(crearLeyendaTema('codeMax', todos, todos).titulo, 'CODE máximo');
  assert.equal(crearLeyendaTema('engineType', todos, todos).titulo, 'ENGINE TYPE');
});
