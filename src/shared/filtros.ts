// Filtros de la lista y del mapa: reglas puras para AIP y campos GRPlugin.
import type { RestriccionSchengen, Salida, Stand } from './types';
import { coincideConsulta, listaCoincide } from './busqueda';

export interface Filtros {
  // Designador con comodines y alternativas separadas por comas ('' = todos).
  designador: string;
  rampa: string;
  maxAcft: string;
  // Letra exacta de CODE mínimo / CODE máximo ('' = todos).
  codeMin: string;
  codeMax: string;
  salida: '' | Salida;
  schengen: '' | RestriccionSchengen;
  // Letras marcadas de WTC, USE y ENGINE TYPE ('' = todas). Un stand coincide
  // si tiene asignada alguna de las letras marcadas.
  wtc: string;
  use: string;
  engineType: string;
  // Número exacto de PRIORITY ('' = todas).
  prioridad: '' | number;
  // Texto o patrón con comodines para CALLSIGN o NOTADEP; comas = alternativas
  // ('' = todos).
  callsign: string;
  notAdep: string;
}

export const FILTROS_VACIOS: Filtros = {
  designador: '',
  rampa: '',
  maxAcft: '',
  codeMin: '',
  codeMax: '',
  salida: '',
  schengen: '',
  wtc: '',
  use: '',
  engineType: '',
  prioridad: '',
  callsign: '',
  notAdep: '',
};

// Indica si el stand tiene asignada alguna de las letras marcadas en el filtro.
// Un filtro vacío no filtra; un stand con el campo vacío no tiene letras asignadas.
function tieneAlgunaLetra(valor: string, filtro: string): boolean {
  if (filtro === '') return true;
  const asignadas = new Set(valor.toUpperCase().split(''));
  return [...filtro.toUpperCase()].some((letra) => asignadas.has(letra));
}

export function filtrarStands(stands: readonly Stand[], filtros: Filtros): Stand[] {
  return stands.filter((stand) => {
    if (filtros.designador !== '' && !coincideConsulta(stand.designador, filtros.designador)) {
      return false;
    }
    if (filtros.rampa !== '' && stand.rampa !== filtros.rampa) return false;
    if (filtros.maxAcft !== '' && stand.maxAcft !== filtros.maxAcft) return false;
    if (filtros.codeMin !== '' && stand.codeMin !== filtros.codeMin) return false;
    if (filtros.codeMax !== '' && stand.codeMax !== filtros.codeMax) return false;
    if (filtros.salida !== '' && stand.salida !== filtros.salida) return false;
    if (filtros.schengen !== '' && stand.schengen !== filtros.schengen) return false;
    if (filtros.wtc !== '' && !tieneAlgunaLetra(stand.wtc, filtros.wtc)) return false;
    if (filtros.use !== '' && !tieneAlgunaLetra(stand.use, filtros.use)) return false;
    if (filtros.engineType !== '' && !tieneAlgunaLetra(stand.engineType, filtros.engineType)) {
      return false;
    }
    if (filtros.prioridad !== '' && stand.priority !== filtros.prioridad) return false;
    if (filtros.callsign !== '' && !listaCoincide(stand.callsign, filtros.callsign)) return false;
    if (filtros.notAdep !== '' && !listaCoincide(stand.notAdep, filtros.notAdep)) return false;
    return true;
  });
}
