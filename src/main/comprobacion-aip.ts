// Comprobación de cambios del AIP de todos los aeropuertos a la vez. No modifica
// datos: descarga el AIP de cada aeropuerto con URL recordada, lo compara con los
// stands guardados y devuelve un resumen. La revisión y la aplicación se hacen
// después, aeropuerto por aeropuerto, con el flujo normal de recarga del AIP.
import type {
  ResultadoComprobacionAip,
  ResultadoComprobacionAipTodos,
  Stand,
} from '../shared/types';
import { AEROPUERTOS, buscarAeropuerto } from '../shared/aeropuertos';
import { calcularRevisionAip, hayCambios, resumirRevisionAip } from '../shared/diff-aip';
import { descargarYParsearUrlsAip } from './carga-aip';
import * as persistencia from './persistencia';

function mensajeDeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export async function comprobarAipTodos(): Promise<ResultadoComprobacionAipTodos> {
  const enCatalogo = AEROPUERTOS.map((aeropuerto) => aeropuerto.icao);
  const extras = persistencia
    .listarIcaosConDatos()
    .filter((icao) => !enCatalogo.includes(icao))
    .sort();
  const resultados: ResultadoComprobacionAip[] = [];

  for (const codigo of [...enCatalogo, ...extras]) {
    const aeropuerto = buscarAeropuerto(codigo);
    const base = {
      icao: codigo,
      nombre: aeropuerto?.nombre ?? 'Aeropuerto importado',
      fir: aeropuerto?.fir ?? null,
    };

    let stands: Stand[] | null;
    try {
      stands = persistencia.cargarStands(codigo);
    } catch (error) {
      resultados.push({
        ...base,
        estado: 'error',
        mensaje: `No se pudo leer stands.json: ${mensajeDeError(error)}`,
        stands: 0,
      });
      continue;
    }

    const urls = persistencia.cargarUrlsAip(codigo);
    if (stands === null || stands.length === 0) {
      if (urls.length > 0) {
        resultados.push({
          ...base,
          estado: 'sin-datos',
          mensaje: 'Tiene URL del AIP recordada, pero no hay stands guardados.',
          stands: 0,
        });
      }
      continue;
    }
    if (urls.length === 0) {
      resultados.push({
        ...base,
        estado: 'sin-url',
        mensaje: 'No hay URL del AIP recordada. Carga el AIP desde URL en ese aeropuerto para recordarla.',
        stands: stands.length,
      });
      continue;
    }

    try {
      const descarga = await descargarYParsearUrlsAip(codigo, urls);
      const aip = descarga.parseo.stands;
      if (aip.length === 0) {
        const mensaje = 'El AIP descargado no contiene ningún stand válido.';
        persistencia.registrarLogParseo(codigo, [`Comprobación de cambios del AIP: ${mensaje}`]);
        resultados.push({ ...base, estado: 'error', mensaje, stands: stands.length });
        continue;
      }
      const revision = calcularRevisionAip(codigo, stands, aip, persistencia.cargarAipOriginal(codigo));
      if (hayCambios(revision)) {
        const cambios = resumirRevisionAip(revision);
        const mensaje =
          `${cambios.campos} campos en ${cambios.modificados} stands, ` +
          `${cambios.altas} altas y ${cambios.bajas} bajas`;
        persistencia.registrarLogParseo(codigo, [
          `Comprobación de cambios del AIP (sin modificar datos): ${mensaje} (AIP con ${aip.length} stands).`,
        ]);
        resultados.push({
          ...base,
          estado: 'cambios',
          mensaje,
          stands: stands.length,
          standsAip: aip.length,
          cambios,
        });
      } else {
        const mensaje = `Sin cambios respecto a los ${stands.length} stands guardados.`;
        persistencia.registrarLogParseo(codigo, [
          `Comprobación de cambios del AIP (sin modificar datos): ${mensaje} (AIP con ${aip.length} stands).`,
        ]);
        resultados.push({
          ...base,
          estado: 'sin-cambios',
          mensaje,
          stands: stands.length,
          standsAip: aip.length,
        });
      }
    } catch (error) {
      const mensaje = mensajeDeError(error);
      persistencia.registrarLogParseo(codigo, [`Comprobación de cambios del AIP: ERROR: ${mensaje}`]);
      resultados.push({ ...base, estado: 'error', mensaje, stands: stands.length });
    }
  }

  return { fecha: new Date().toISOString(), resultados };
}
