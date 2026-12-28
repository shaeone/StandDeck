import assert from 'node:assert/strict';
import test from 'node:test';
import { valoresGrPluginPorDefecto } from './defaults';
import { FILTROS_VACIOS, type Filtros } from './filtros';
import { colorTema, crearLeyendaTema, resolverTemaMapa } from './tema-mapa';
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
  assert.equal(resolverTemaMapa(conFiltros({ schengen: 'schengen' }), 'salida'), 'salida');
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
  assert.equal(colorTema(todos[1]!, 'schengen', todos), '#94a3b8');
  assert.equal(crearLeyendaTema('salida', todos, todos.slice(0, 1)).categorias[0]?.color, '#22c55e');
});
