// Filtros de la lista y del mapa: reglas puras para AIP y campos GRPlugin.
import type { RestriccionSchengen, Salida, Stand } from './types';

export interface Filtros {
  rampa: string;
  maxAcft: string;
  salida: '' | Salida;
  schengen: '' | RestriccionSchengen;
  // Letra de categoría WTC/USE que debe admitir el stand ('' = todas).
  wtc: string;
  use: string;
  // Número exacto de PRIORITY ('' = todas).
  prioridad: '' | number;
  // Texto que debe aparecer en algún elemento de CALLSIGN o NOTADEP ('' = todos).
  callsign: string;
  notAdep: string;
}

export const FILTROS_VACIOS: Filtros = {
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

// Busca el texto (sin distinguir mayúsculas) dentro de cualquier elemento de la lista.
// Un texto vacío o con solo espacios no filtra.
function contieneTexto(valores: readonly string[], texto: string): boolean {
  const buscado = texto.trim().toUpperCase();
  if (buscado === '') return true;
  return valores.some((valor) => valor.toUpperCase().includes(buscado));
}

export function filtrarStands(stands: readonly Stand[], filtros: Filtros): Stand[] {
  return stands.filter((stand) => {
    if (filtros.rampa !== '' && stand.rampa !== filtros.rampa) return false;
    if (filtros.maxAcft !== '' && stand.maxAcft !== filtros.maxAcft) return false;
    if (filtros.salida !== '' && stand.salida !== filtros.salida) return false;
    if (filtros.schengen !== '' && stand.schengen !== filtros.schengen) return false;
    if (filtros.wtc !== '' && !admiteCategoria(stand.wtc, filtros.wtc)) return false;
    if (filtros.use !== '' && !admiteCategoria(stand.use, filtros.use)) return false;
    if (filtros.prioridad !== '' && stand.priority !== filtros.prioridad) return false;
    if (filtros.callsign !== '' && !contieneTexto(stand.callsign, filtros.callsign)) return false;
    if (filtros.notAdep !== '' && !contieneTexto(stand.notAdep, filtros.notAdep)) return false;
    return true;
  });
}
