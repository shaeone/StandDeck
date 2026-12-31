import type { CamposGrPlugin, RestriccionSchengen, Salida, Stand } from './types';

export type CamposAip = Pick<Stand, 'rampa' | 'salida' | 'maxAcft' | 'incompatibilidades'>;

// Categorías de USE (guía GRPlugin 3.6, línea USE).
export const USOS: readonly string[] = ['A', 'B', 'C', 'H', 'I', 'M', 'P', 'T'];
export const ETIQUETA_USO: Record<string, string> = {
  A: 'A · Aerolíneas / commuter',
  B: 'B · Aviación de negocios / corporativa',
  C: 'C · Carga',
  H: 'H · Helicópteros',
  I: 'I · Helicópteros militares',
  M: 'M · Militares',
  P: 'P · Aviación privada',
  T: 'T · Cisternas / transporte militar',
};

// Categorías de WTC / NOTWTC (L, M, H, J). La 'C' se tolera al importar porque
// aparece en algunos ficheros reales, aunque la guía no la define.
export const CATEGORIAS_WTC: readonly string[] = ['L', 'M', 'H', 'J'];
export const ETIQUETA_WTC: Record<string, string> = {
  L: 'L · Ligero',
  M: 'M · Medio',
  H: 'H · Pesado',
  J: 'J · Super',
};

// Tipos de motor de ENGINETYPE / NOTENGINETYPE (guía GRPlugin 3.6).
export const TIPOS_MOTOR: readonly string[] = ['E', 'J', 'P', 'R', 'T'];
export const ETIQUETA_MOTOR: Record<string, string> = {
  E: 'E · Eléctrico',
  J: 'J · Reactor',
  P: 'P · Pistón',
  R: 'R · Cohete',
  T: 'T · Turbohélice / turboeje',
};

// Letras del código de referencia de aeródromo de CODE / BLOCKS / LIMITS.
// La guía de GRPlugin indica que CODE solo aplica límites de envergadura.
export const CODIGOS_OACI: readonly string[] = ['A', 'B', 'C', 'D', 'E', 'F'];
export const ETIQUETA_CODIGO_OACI: Record<string, string> = {
  A: 'A · Hasta 15 m de envergadura',
  B: 'B · De 15 a menos de 24 m',
  C: 'C · De 24 a menos de 36 m',
  D: 'D · De 36 a menos de 52 m',
  E: 'E · De 52 a menos de 65 m',
  F: 'F · De 65 a menos de 80 m',
};

// Envergadura máxima (m) que permite cada letra del código OACI cuando se usa en
// WINGSPAN, CODE, BLOCKS o LIMITS (la guía indica que CODE:C equivale a 35.999 m).
export const ENVERGADURA_MAXIMA_CODIGO: Record<string, number> = {
  A: 15,
  B: 24,
  C: 36,
  D: 52,
  E: 65,
  F: 80,
};

// Envergadura mínima (m) de una aeronave con cada letra de código OACI.
export const ENVERGADURA_MINIMA_CODIGO: Record<string, number> = {
  A: 0,
  B: 15,
  C: 24,
  D: 36,
  E: 52,
  F: 65,
};

export const PRIORIDAD_MINIMA = -3;
export const PRIORIDAD_MAXIMA = 3;
export const PRIORIDAD_NEUTRAL = 0;
export const PRIORIDADES: readonly number[] = Array.from(
  { length: PRIORIDAD_MAXIMA - PRIORIDAD_MINIMA + 1 },
  (_, indice) => PRIORIDAD_MINIMA + indice,
);
export const ETIQUETA_PRIORIDAD: Record<string, string> = {
  '-3': '−3 · Mínima prioridad (se asigna la última)',
  '-2': '−2 · Prioridad muy baja',
  '-1': '−1 · Prioridad baja',
  '0': '0 · Neutra (valor por defecto)',
  '1': '+1 · Prioridad alta',
  '2': '+2 · Prioridad muy alta',
  '3': '+3 · Máxima prioridad (se asigna primero)',
};
export const TOLERANCIA_HEADING_POR_DEFECTO = 20;
export const RADIO_POR_DEFECTO = 32;

// Valores por defecto de todos los campos editables, según la guía de GRPlugin:
// sin USE todas las categorías están permitidas (''), sin WTC todas (''),
// PRIORITY neutra (0) y sin límites de tamaño (null).
// Los arrays y objetos son plantillas: usa valoresGrPluginPorDefecto() para copias.
export const DEFAULTS = {
  use: '',
  wtc: '',
  notWtc: '',
  callsign: [] as string[],
  notCallsign: [] as string[],
  schengen: 'cualquiera' as RestriccionSchengen,
  atyp: [] as string[],
  notAtyp: [] as string[],
  engineType: '',
  notEngineType: '',
  priority: PRIORIDAD_NEUTRAL,
  wingspanMin: null as number | null,
  wingspanMax: null as number | null,
  lengthMin: null as number | null,
  lengthMax: null as number | null,
  heightMin: null as number | null,
  heightMax: null as number | null,
  mtowMin: null as number | null,
  mtowMax: null as number | null,
  codeMin: '',
  codeMax: '',
  adep: [] as string[],
  notAdep: [] as string[],
  via: [] as string[],
  notVia: [] as string[],
  remarks: [] as string[][],
  notRemarks: [] as string[][],
  manual: false,
  area: false,
  heading: null as { grados: number; tolerancia: number } | null,
  coord: [] as Array<{ lat: number; lon: number }>,
  blocks: [] as Array<{ stands: string[]; wingspan: string; length: number | null }>,
  limits: [] as Array<{
    stands: string[];
    wingspan: string;
    limitado: string;
    length: number | null;
    longitudLimitada: number | null;
  }>,
  radio: RADIO_POR_DEFECTO,
  salida: 'desconocida' as Salida,
  maxAcft: '',
  incompatibilidades: [] as string[],
  rampa: '',
} as const;

// Devuelve una copia nueva y profunda: arrays y objetos no se comparten entre stands.
export function valoresGrPluginPorDefecto(): CamposGrPlugin & { radio: number } {
  return {
    use: DEFAULTS.use,
    wtc: DEFAULTS.wtc,
    notWtc: DEFAULTS.notWtc,
    callsign: [],
    notCallsign: [],
    schengen: DEFAULTS.schengen,
    atyp: [],
    notAtyp: [],
    engineType: DEFAULTS.engineType,
    notEngineType: DEFAULTS.notEngineType,
    priority: DEFAULTS.priority,
    wingspanMin: DEFAULTS.wingspanMin,
    wingspanMax: DEFAULTS.wingspanMax,
    lengthMin: DEFAULTS.lengthMin,
    lengthMax: DEFAULTS.lengthMax,
    heightMin: DEFAULTS.heightMin,
    heightMax: DEFAULTS.heightMax,
    mtowMin: DEFAULTS.mtowMin,
    mtowMax: DEFAULTS.mtowMax,
    codeMin: DEFAULTS.codeMin,
    codeMax: DEFAULTS.codeMax,
    adep: [],
    notAdep: [],
    via: [],
    notVia: [],
    remarks: [],
    notRemarks: [],
    manual: DEFAULTS.manual,
    area: DEFAULTS.area,
    heading: null,
    coord: [],
    blocks: [],
    limits: [],
    radio: DEFAULTS.radio,
  };
}

// Stand nuevo creado a mano: sin coordenadas y con los valores por defecto.
export function crearStandNuevo(icao: string, id: string): Stand {
  return {
    id,
    icao,
    designador: '',
    rampa: DEFAULTS.rampa,
    lat: Number.NaN,
    lon: Number.NaN,
    salida: DEFAULTS.salida,
    maxAcft: DEFAULTS.maxAcft,
    incompatibilidades: [],
    ...valoresGrPluginPorDefecto(),
    origen: 'grplugin',
  };
}

// Devuelve los valores AIP por defecto de un stand sin datos del AIP.
export function valoresAipPorDefecto(): CamposAip {
  return {
    rampa: DEFAULTS.rampa,
    salida: DEFAULTS.salida,
    maxAcft: DEFAULTS.maxAcft,
    incompatibilidades: [...DEFAULTS.incompatibilidades],
  };
}

export const SALIDAS: readonly Salida[] = ['autonoma', 'remolcada', 'ambas', 'desconocida'];

export const ETIQUETA_SALIDA: Record<Salida, string> = {
  autonoma: 'Autónoma',
  remolcada: 'Remolcada',
  ambas: 'Ambas',
  desconocida: 'Desconocida',
};

export const RESTRICCIONES_SCHENGEN: readonly RestriccionSchengen[] = [
  'cualquiera',
  'schengen',
  'non-schengen',
];

export const ETIQUETA_SCHENGEN: Record<RestriccionSchengen, string> = {
  cualquiera: 'Cualquiera (sin restricción)',
  schengen: 'Solo Schengen',
  'non-schengen': 'Solo no Schengen',
};
