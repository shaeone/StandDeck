// Mapa temático: resuelve qué campo colorea los marcadores y construye la
// leyenda dinámica a partir de los stands visibles.
import type { RestriccionSchengen, Salida, Stand } from './types';
import { ETIQUETA_SALIDA } from './defaults';
import type { Filtros } from './filtros';

export type TemaMapa = 'salida' | 'schengen' | 'prioridad' | 'wtc' | 'use';
export type SeleccionTemaMapa = 'auto' | TemaMapa;

export interface CategoriaTema {
  valor: string;
  etiqueta: string;
  color: string;
}

export interface LeyendaTema {
  tema: TemaMapa;
  titulo: string;
  categorias: CategoriaTema[];
}

export const ETIQUETA_TEMA_MAPA: Record<SeleccionTemaMapa, string> = {
  auto: 'Según filtro activo',
  salida: 'Salida',
  schengen: 'Schengen',
  prioridad: 'Prioridad',
  wtc: 'WTC',
  use: 'USE',
};

const COLORES_SALIDA: Record<Salida, string> = {
  autonoma: '#22c55e',
  remolcada: '#f59e0b',
  ambas: 'linear-gradient(90deg, #22c55e 50%, #f59e0b 50%)',
  desconocida: '#94a3b8',
};

const COLORES_SCHENGEN: Record<RestriccionSchengen, string> = {
  cualquiera: '#94a3b8',
  schengen: '#38bdf8',
  'non-schengen': '#c084fc',
};

const ETIQUETA_SCHENGEN_TEMA: Record<RestriccionSchengen, string> = {
  cualquiera: 'Cualquiera',
  schengen: 'Schengen',
  'non-schengen': 'No Schengen',
};

const ORDEN_PRIORIDAD = ['-3', '-2', '-1', '0', '1', '2', '3'] as const;
const ETIQUETA_PRIORIDAD_TEMA: Record<string, string> = {
  '-3': '−3',
  '-2': '−2',
  '-1': '−1',
  '0': '0',
  '1': '+1',
  '2': '+2',
  '3': '+3',
};

const COLORES_PRIORIDAD: Record<string, string> = {
  '-3': '#b91c1c',
  '-2': '#dc2626',
  '-1': '#f97316',
  '0': '#64748b',
  '1': '#38bdf8',
  '2': '#22c55e',
  '3': '#16a34a',
};

const PALETA_DINAMICA = [
  '#38bdf8',
  '#f59e0b',
  '#22c55e',
  '#c084fc',
  '#f87171',
  '#2dd4bf',
  '#facc15',
  '#fb923c',
  '#60a5fa',
  '#a3e635',
];

// El tema automático sigue el primer filtro activo que tenga sentido temático:
// Schengen, prioridad, WTC o USE. Sin filtros activos se colorea por salida.
export function resolverTemaMapa(filtros: Filtros, seleccion: SeleccionTemaMapa): TemaMapa {
  if (seleccion !== 'auto') return seleccion;
  if (filtros.schengen !== '') return 'schengen';
  if (filtros.prioridad !== '') return 'prioridad';
  if (filtros.wtc !== '') return 'wtc';
  if (filtros.use !== '') return 'use';
  return 'salida';
}

export function valorTema(stand: Stand, tema: TemaMapa): string {
  switch (tema) {
    case 'salida':
      return stand.salida;
    case 'schengen':
      return stand.schengen;
    case 'prioridad':
      return String(stand.priority);
    case 'wtc':
      return stand.wtc.trim().toUpperCase();
    case 'use':
      return stand.use.trim().toUpperCase();
  }
}

function ordenarValores(valores: readonly string[]): string[] {
  return [...valores].sort((a, b) => {
    if (a === '' && b !== '') return -1;
    if (b === '' && a !== '') return 1;
    return a.localeCompare(b, 'es', { numeric: true, sensitivity: 'base' });
  });
}

// Categorías de un tema con sus colores. En WTC y USE, los valores posibles se
// calculan con todos los stands del aeropuerto para que el color de cada valor
// no cambie al filtrar.
export function categoriasTema(tema: TemaMapa, todos: readonly Stand[]): CategoriaTema[] {
  if (tema === 'salida') {
    return (['autonoma', 'remolcada', 'ambas', 'desconocida'] as Salida[]).map((salida) => ({
      valor: salida,
      etiqueta: ETIQUETA_SALIDA[salida],
      color: COLORES_SALIDA[salida],
    }));
  }
  if (tema === 'schengen') {
    return (['cualquiera', 'schengen', 'non-schengen'] as RestriccionSchengen[]).map((schengen) => ({
      valor: schengen,
      etiqueta: ETIQUETA_SCHENGEN_TEMA[schengen],
      color: COLORES_SCHENGEN[schengen],
    }));
  }
  if (tema === 'prioridad') {
    return ORDEN_PRIORIDAD.map((valor) => ({
      valor,
      etiqueta: ETIQUETA_PRIORIDAD_TEMA[valor] ?? valor,
      color: COLORES_PRIORIDAD[valor] ?? '#64748b',
    }));
  }
  const valores = ordenarValores([...new Set(todos.map((stand) => valorTema(stand, tema)))]);
  return valores.map((valor, indice) => ({
    valor,
    etiqueta: valor === '' ? 'Todas' : valor,
    color: PALETA_DINAMICA[indice % PALETA_DINAMICA.length] ?? '#94a3b8',
  }));
}

export function colorTema(stand: Stand, tema: TemaMapa, todos: readonly Stand[]): string {
  const valor = valorTema(stand, tema);
  const categoria = categoriasTema(tema, todos).find((candidata) => candidata.valor === valor);
  return categoria?.color ?? '#64748b';
}

// Leyenda del tema: muestra solo las categorías presentes en los stands visibles.
export function crearLeyendaTema(
  tema: TemaMapa,
  todos: readonly Stand[],
  visibles: readonly Stand[],
): LeyendaTema {
  const presentes = new Set(visibles.map((stand) => valorTema(stand, tema)));
  const categorias = categoriasTema(tema, todos).filter((categoria) => presentes.has(categoria.valor));
  const titulo =
    tema === 'wtc' || tema === 'use'
      ? tema.toUpperCase()
      : tema === 'prioridad'
        ? 'Prioridad'
        : tema === 'schengen'
          ? 'Schengen'
          : 'Salida';
  return { tema, titulo, categorias };
}
