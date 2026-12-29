// Capas de aeropuerto de OpenStreetMap: consulta a Overpass API desde el
// proceso principal (sin las restricciones de CSP/CORS del renderer) y caché en
// memoria por aeropuerto y recuadro.
import { app, net } from 'electron';
import {
  TODAS_LAS_CAPAS_OSM,
  construirConsultaOverpass,
  convertirRespuestaOverpass,
  limitesValidos,
  type LimitesOsm,
  type RespuestaCapasOsm,
} from '../shared/capas-osm';
import { normalizarIcao } from './persistencia';

const URL_OVERPASS = 'https://overpass-api.de/api/interpreter';
const TIEMPO_MAXIMO_MS = 30000;
const MAX_ENTRADAS_CACHE = 12;

const cache = new Map<string, RespuestaCapasOsm>();

function claveCache(icao: string, limites: LimitesOsm): string {
  return [
    icao,
    limites.sur.toFixed(5),
    limites.oeste.toFixed(5),
    limites.norte.toFixed(5),
    limites.este.toFixed(5),
  ].join('|');
}

export async function obtenerCapasOsm(icao: string, limites: unknown): Promise<RespuestaCapasOsm> {
  const codigo = normalizarIcao(icao);
  if (!limitesValidos(limites)) {
    throw new Error('El recuadro del aeropuerto para OpenStreetMap no es válido');
  }
  const clave = claveCache(codigo, limites);
  const guardada = cache.get(clave);
  if (guardada !== undefined) return guardada;

  const consulta = construirConsultaOverpass(limites, TODAS_LAS_CAPAS_OSM);
  const url = `${URL_OVERPASS}?data=${encodeURIComponent(consulta)}`;
  const controlador = new AbortController();
  const temporizador = setTimeout(() => controlador.abort(), TIEMPO_MAXIMO_MS);
  let respuesta: Response;
  try {
    respuesta = await net.fetch(url, {
      method: 'GET',
      headers: {
        Accept: 'application/json',
        'User-Agent': `StandDeck/${app.getVersion()}`,
      },
      signal: controlador.signal,
    });
  } catch (error) {
    const mensaje = error instanceof Error ? error.message : String(error);
    throw new Error(`No se pudieron cargar las capas de OpenStreetMap: ${mensaje}`);
  } finally {
    clearTimeout(temporizador);
  }
  if (!respuesta.ok) {
    if (respuesta.status === 429 || respuesta.status === 504) {
      throw new Error(
        `El servidor de OpenStreetMap está ocupado (HTTP ${respuesta.status}). Inténtalo de nuevo en unos segundos.`,
      );
    }
    throw new Error(`No se pudieron cargar las capas de OpenStreetMap (HTTP ${respuesta.status})`);
  }
  let datos: unknown;
  try {
    datos = await respuesta.json();
  } catch {
    throw new Error('La respuesta de OpenStreetMap no es válida');
  }
  const resultado = convertirRespuestaOverpass(datos);
  if (cache.size >= MAX_ENTRADAS_CACHE) {
    const primera = cache.keys().next().value;
    if (primera !== undefined) cache.delete(primera);
  }
  cache.set(clave, resultado);
  return resultado;
}
