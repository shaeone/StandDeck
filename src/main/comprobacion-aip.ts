// Comprobación de cambios del AIP de todos los aeropuertos a la vez. No modifica
// datos: descarga el AIP de cada aeropuerto con URL recordada, lo compara con los
// stands guardados y devuelve un resumen. La revisión y la aplicación se hacen
// después, aeropuerto por aeropuerto, con el flujo normal de recarga del AIP.
import type {
  ResultadoComprobacionAip,
  ResultadoComprobacionAipTodos,
  Stand,
} from '../shared/types';
import { calcularRevisionAip, hayCambios, resumirRevisionAip } from '../shared/diff-aip';
import { listarAeropuertos } from './aeropuertos';
import { descargarYParsearUrlsAip } from './carga-aip';
import * as persistencia from './persistencia';

function mensajeDeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export async function comprobarAipTodos(): Promise<ResultadoComprobacionAipTodos> {
  const resultados: ResultadoComprobacionAip[] = [];

  for (const aeropuerto of listarAeropuertos()) {
    const codigo = aeropuerto.icao;
    const base = { icao: codigo, nombre: aeropuerto.nombre, fir: aeropuerto.fir };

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
      const revision = calcularRevisionAip(
        codigo,
        stands,
        aip,
        persistencia.cargarAipOriginal(codigo),
        descarga.parseo.noDescifrables,
        descarga.parseo.maxAcftAjustes,
        [],
        persistencia.designadoresVistosEnEstado(codigo),
      );
      const cambios = resumirRevisionAip(revision);
      const notaNoDescifrables =
        cambios.noDescifrables === 0
          ? ''
          : cambios.noDescifrables === 1
            ? '; 1 texto condicional no descifrable omitido'
            : `; ${cambios.noDescifrables} textos condicionales no descifrables omitidos`;
      const notaMaxAcft =
        cambios.maxAcftAjustes === 0
          ? ''
          : cambios.maxAcftAjustes === 1
            ? '; 1 valor de MAX ACFT ajustado u omitido'
            : `; ${cambios.maxAcftAjustes} valores de MAX ACFT ajustados u omitidos`;
      if (hayCambios(revision)) {
        const mensaje =
          `${cambios.campos} campos en ${cambios.modificados} stands, ` +
          `${cambios.altas} altas y ${cambios.bajas} bajas${notaNoDescifrables}${notaMaxAcft}`;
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
        const mensaje = `Sin cambios respecto a los ${stands.length} stands guardados${notaNoDescifrables}${notaMaxAcft}.`;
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
