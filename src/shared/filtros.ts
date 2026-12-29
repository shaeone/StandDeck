// Filtros de la lista y del mapa: reglas puras para AIP y campos GRPlugin.
import type { RestriccionSchengen, Salida, Stand } from './types';
import { coincideConsulta, listaCoincide } from './busqueda';

export interface Filtros {
  // Designador con comodines y alternativas separadas por comas ('' = todos).
  designador: string;
  rampa: string;
  maxAcft: string;
  salida: '' | Salida;
  schengen: '' | RestriccionSchengen;
  // Letra de categoría WTC/USE que debe admitir el stand ('' = todas).
  wtc: string;
  use: string;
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
  salida: '',
  schengen: '',
  wtc: '',
  use: '',
  prioridad: '',
  callsign: '',
  notAdep: '',
};

// En GRPlugin, USE/WTC vacíos significan que se admiten todas las categorías;
// si tienen letras, solo se admiten esas.
function admiteCategoria(valor: string, categoria: string): boolean {
  if (valor === '') return true;
  return valor.toUpperCase().includes(categoria.toUpperCase());
}

export function filtrarStands(stands: readonly Stand[], filtros: Filtros): Stand[] {
  return stands.filter((stand) => {
    if (filtros.designador !== '' && !coincideConsulta(stand.designador, filtros.designador)) {
      return false;
    }
    if (filtros.rampa !== '' && stand.rampa !== filtros.rampa) return false;
    if (filtros.maxAcft !== '' && stand.maxAcft !== filtros.maxAcft) return false;
    if (filtros.salida !== '' && stand.salida !== filtros.salida) return false;
    if (filtros.schengen !== '' && stand.schengen !== filtros.schengen) return false;
    if (filtros.wtc !== '' && !admiteCategoria(stand.wtc, filtros.wtc)) return false;
    if (filtros.use !== '' && !admiteCategoria(stand.use, filtros.use)) return false;
    if (filtros.prioridad !== '' && stand.priority !== filtros.prioridad) return false;
    if (filtros.callsign !== '' && !listaCoincide(stand.callsign, filtros.callsign)) return false;
    if (filtros.notAdep !== '' && !listaCoincide(stand.notAdep, filtros.notAdep)) return false;
    return true;
  });
}
