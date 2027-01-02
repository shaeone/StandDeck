// Mapa temático: resuelve qué campo colorea los marcadores y construye la
// leyenda dinámica a partir de los stands visibles.
import type { RestriccionSchengen, Salida, Stand } from './types';
import { ETIQUETA_SALIDA } from './defaults';
import type { Filtros } from './filtros';

export type TemaMapa =
  | 'salida'
  | 'schengen'
  | 'prioridad'
  | 'wtc'
  | 'use'
  | 'engineType'
  | 'codeMin'
  | 'codeMax';
// Opciones del desplegable de tema que agrupan el mapa por valores comunes.
export type SeleccionGrupoMapa = 'grupoCallsign' | 'grupoAdep' | 'grupoNotCallsign';
export type SeleccionTemaMapa = 'auto' | TemaMapa | SeleccionGrupoMapa;

export function esSeleccionGrupo(
  seleccion: SeleccionTemaMapa,
): seleccion is SeleccionGrupoMapa {
  return (
    seleccion === 'grupoCallsign' ||
    seleccion === 'grupoAdep' ||
    seleccion === 'grupoNotCallsign'
  );
}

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
  engineType: 'ENGINE TYPE',
  codeMin: 'CODE mínimo',
  codeMax: 'CODE máximo',
  grupoCallsign: 'Indicativos',
  grupoAdep: 'ADEP',
  grupoNotCallsign: 'NOTCALLSIGN',
};

// Color de los valores sin datos (campos vacíos o desconocidos).
export const COLOR_SIN_DATOS = '#94a3b8';

const COLORES_SALIDA: Record<Salida, string> = {
  autonoma: '#22c55e',
  remolcada: '#f59e0b',
  ambas: 'linear-gradient(90deg, #22c55e 50%, #f59e0b 50%)',
  desconocida: COLOR_SIN_DATOS,
};

const COLORES_SCHENGEN: Record<RestriccionSchengen, string> = {
  cualquiera: '#2dd4bf',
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
  '-3': '#991b1b',
  '-2': '#ef4444',
  '-1': '#f97316',
  '0': '#eab308',
  '1': '#38bdf8',
  '2': '#22c55e',
  '3': '#15803d',
};

const PALETA_DINAMICA = [
  '#38bdf8',
  '#f59e0b',
  '#22c55e',
  '#c084fc',
  '#f87171',
  '#2dd4bf',
  '#facc15',
  '#f472b6',
  '#a3e635',
  '#818cf8',
];

// El tema automático sigue el primer filtro activo que tenga sentido temático:
// Schengen, prioridad, WTC, USE, ENGINE TYPE, CODE mínimo o CODE máximo. Sin
// filtros activos se colorea por salida.
export function resolverTemaMapa(filtros: Filtros, seleccion: SeleccionTemaMapa): TemaMapa {
  // Con una opción de agrupación, el color base no importa: manda el grupo.
  if (esSeleccionGrupo(seleccion)) return 'salida';
  if (seleccion !== 'auto') return seleccion;
  if (filtros.schengen !== '') return 'schengen';
  if (filtros.prioridad !== '') return 'prioridad';
  if (filtros.wtc !== '') return 'wtc';
  if (filtros.use !== '') return 'use';
  if (filtros.engineType !== '') return 'engineType';
  if (filtros.codeMin !== '') return 'codeMin';
  if (filtros.codeMax !== '') return 'codeMax';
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
    case 'engineType':
      return stand.engineType.trim().toUpperCase();
    case 'codeMin':
      return stand.codeMin.trim().toUpperCase();
    case 'codeMax':
      return stand.codeMax.trim().toUpperCase();
  }
}

function ordenarValores(valores: readonly string[]): string[] {
  return [...valores].sort((a, b) => {
    if (a === '' && b !== '') return -1;
    if (b === '' && a !== '') return 1;
    return a.localeCompare(b, 'es', { numeric: true, sensitivity: 'base' });
  });
}

// Categorías de un tema con sus colores. En los temas dinámicos (WTC, USE,
// ENGINE TYPE, CODE mínimo y CODE máximo) los valores posibles se calculan con
// todos los stands del aeropuerto para que el color de cada valor no cambie al
// filtrar.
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
  // El valor vacío no tiene datos: gris. Los demás reciben colores distintos.
  const etiquetaVacio = tema === 'codeMin' || tema === 'codeMax' ? 'Sin datos' : 'Todas';
  let indiceColor = 0;
  return valores.map((valor) => {
    if (valor === '') {
      return { valor, etiqueta: etiquetaVacio, color: COLOR_SIN_DATOS };
    }
    const color = PALETA_DINAMICA[indiceColor % PALETA_DINAMICA.length] ?? COLOR_SIN_DATOS;
    indiceColor += 1;
    return { valor, etiqueta: valor, color };
  });
}

export function colorTema(stand: Stand, tema: TemaMapa, todos: readonly Stand[]): string {
  const valor = valorTema(stand, tema);
  const categoria = categoriasTema(tema, todos).find((candidata) => candidata.valor === valor);
  return categoria?.color ?? COLOR_SIN_DATOS;
}

// Leyenda del tema: muestra solo las categorías presentes en los stands visibles.
export function crearLeyendaTema(
  tema: TemaMapa,
  todos: readonly Stand[],
  visibles: readonly Stand[],
): LeyendaTema {
  const presentes = new Set(visibles.map((stand) => valorTema(stand, tema)));
  const categorias = categoriasTema(tema, todos).filter((categoria) => presentes.has(categoria.valor));
  return { tema, titulo: ETIQUETA_TEMA_MAPA[tema], categorias };
}
