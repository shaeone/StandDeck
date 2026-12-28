import type { Aeropuerto, CodigoFir } from './types';

// FIR incluidas en el selector y en la exportación conjunta. Los códigos coinciden
// con los ficheros GRpluginStands.txt de la división: LECM (Madrid), LECB
// (Barcelona) y GCCC (Canarias).
export interface Fir {
  codigo: CodigoFir;
  nombre: string;
}

export const FIRS: readonly Fir[] = [
  { codigo: 'LECM', nombre: 'Madrid' },
  { codigo: 'LECB', nombre: 'Barcelona' },
  { codigo: 'GCCC', nombre: 'Canarias' },
];

export const NOMBRE_AEROPUERTO_IMPORTADO = 'Aeropuerto importado';

// Aeropuerto del catálogo: siempre tiene FIR.
export interface AeropuertoCatalogo extends Aeropuerto {
  fir: CodigoFir;
}

// Catálogo de aeropuertos de la red AENA incluidos en el selector.
// Los ocho primeros son los principales; el resto cubre aeropuertos cuya tabla de
// puestos de estacionamiento (PRKG) se publica en HTML dentro del AIP de ENAIRE.
export const AEROPUERTOS: readonly AeropuertoCatalogo[] = [
  { icao: 'LEMD', nombre: 'Adolfo Suárez Madrid-Barajas', lat: 40.4722, lon: -3.5609, fir: 'LECM' },
  { icao: 'LEBL', nombre: 'Josep Tarradellas Barcelona-El Prat', lat: 41.2974, lon: 2.0833, fir: 'LECB' },
  { icao: 'LEMG', nombre: 'Málaga-Costa del Sol', lat: 36.6749, lon: -4.4991, fir: 'LECM' },
  { icao: 'LEVC', nombre: 'Valencia', lat: 39.4893, lon: -0.4816, fir: 'LECB' },
  { icao: 'LEAL', nombre: 'Alicante-Elche Miguel Hernández', lat: 38.2822, lon: -0.5582, fir: 'LECB' },
  { icao: 'LEZL', nombre: 'Sevilla', lat: 37.418, lon: -5.8931, fir: 'LECM' },
  { icao: 'LEBB', nombre: 'Bilbao', lat: 43.3011, lon: -2.9106, fir: 'LECM' },
  { icao: 'LEAS', nombre: 'Asturias', lat: 43.5636, lon: -6.0346, fir: 'LECM' },
  { icao: 'LEPA', nombre: 'Palma de Mallorca', lat: 39.5517, lon: 2.7388, fir: 'LECB' },
  { icao: 'LEIB', nombre: 'Ibiza', lat: 38.8729, lon: 1.3731, fir: 'LECB' },
  { icao: 'LEMH', nombre: 'Menorca', lat: 39.8626, lon: 4.2186, fir: 'LECB' },
  { icao: 'LEST', nombre: 'Santiago-Rosalía de Castro', lat: 42.8963, lon: -8.4151, fir: 'LECM' },
  { icao: 'GCFV', nombre: 'Fuerteventura', lat: 28.4527, lon: -13.8638, fir: 'GCCC' },
  { icao: 'GCLP', nombre: 'Gran Canaria', lat: 27.9319, lon: -15.3866, fir: 'GCCC' },
  { icao: 'GCRR', nombre: 'César Manrique-Lanzarote', lat: 28.9455, lon: -13.6052, fir: 'GCCC' },
  { icao: 'GCTS', nombre: 'Tenerife Sur', lat: 28.0445, lon: -16.5725, fir: 'GCCC' },
  { icao: 'GCXO', nombre: 'Tenerife Norte-Ciudad de La Laguna', lat: 28.4827, lon: -16.3415, fir: 'GCCC' },
  { icao: 'GCHI', nombre: 'El Hierro', lat: 27.8148, lon: -17.887, fir: 'GCCC' },
  { icao: 'LEAB', nombre: 'Albacete', lat: 38.9485, lon: -1.8635, fir: 'LECM' },
  { icao: 'LEAM', nombre: 'Almería', lat: 36.8439, lon: -2.3701, fir: 'LECM' },
  { icao: 'LEBA', nombre: 'Córdoba', lat: 37.842, lon: -4.8489, fir: 'LECM' },
  { icao: 'LEBZ', nombre: 'Badajoz', lat: 38.8913, lon: -6.8213, fir: 'LECM' },
  { icao: 'LECH', nombre: 'Castellón', lat: 40.2139, lon: 0.0733, fir: 'LECB' },
  { icao: 'LECO', nombre: 'A Coruña', lat: 43.3021, lon: -8.3773, fir: 'LECM' },
  { icao: 'LEGR', nombre: 'Granada', lat: 37.1887, lon: -3.7774, fir: 'LECM' },
  { icao: 'LELL', nombre: 'Sabadell', lat: 41.5209, lon: 2.1053, fir: 'LECB' },
  { icao: 'LESU', nombre: 'La Seu d\'Urgell', lat: 42.3386, lon: 1.4092, fir: 'LECB' },
  { icao: 'LEJR', nombre: 'Jerez', lat: 36.7446, lon: -6.0601, fir: 'LECM' },
  { icao: 'LEVX', nombre: 'Vigo', lat: 42.2318, lon: -8.6268, fir: 'LECM' },
  { icao: 'LEXJ', nombre: 'Santander', lat: 43.4271, lon: -3.82, fir: 'LECM' },
  { icao: 'LEZG', nombre: 'Zaragoza', lat: 41.6662, lon: -1.0416, fir: 'LECM' },
  { icao: 'LEDA', nombre: 'Lleida-Alguaire', lat: 41.7279, lon: 0.535, fir: 'LECB' },
  { icao: 'LEGE', nombre: 'Girona-Costa Brava', lat: 41.901, lon: 2.7605, fir: 'LECB' },
  { icao: 'LELC', nombre: 'Murcia-San Javier', lat: 37.775, lon: -0.8124, fir: 'LECM' },
  { icao: 'LEMI', nombre: 'Región de Murcia', lat: 37.803, lon: -1.1247, fir: 'LECM' },
  { icao: 'LERS', nombre: 'Reus', lat: 41.1474, lon: 1.1672, fir: 'LECB' },
];

export function buscarAeropuerto(icao: string): Aeropuerto | undefined {
  return AEROPUERTOS.find((aeropuerto) => aeropuerto.icao === icao.toUpperCase());
}

// FIR de un aeropuerto del catálogo, o null si no está en el catálogo.
export function firDeAeropuerto(icao: string): CodigoFir | null {
  return buscarAeropuerto(icao)?.fir ?? null;
}

// Nombre visible de un aeropuerto: el personalizado si existe; si no, el del
// catálogo o el genérico de aeropuerto importado.
export function nombreAeropuerto(
  icao: string,
  nombresPersonalizados: Readonly<Record<string, string>> = {},
): string {
  const codigo = icao.trim().toUpperCase();
  const propio = nombresPersonalizados[codigo];
  if (propio !== undefined && propio !== '') return propio;
  return buscarAeropuerto(codigo)?.nombre ?? NOMBRE_AEROPUERTO_IMPORTADO;
}

// Ordena una lista de aeropuertos por nombre (y por ICAO si se repite).
export function ordenarPorNombre<T extends { icao: string; nombre: string }>(
  lista: readonly T[],
): T[] {
  return [...lista].sort(
    (a, b) =>
      a.nombre.localeCompare(b.nombre, 'es', { sensitivity: 'base', numeric: true }) ||
      a.icao.localeCompare(b.icao),
  );
}

export function nombreFir(codigo: CodigoFir): string {
  return FIRS.find((fir) => fir.codigo === codigo)?.nombre ?? codigo;
}
