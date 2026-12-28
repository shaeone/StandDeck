// Exportación de stands a GRpluginStands.txt: un aeropuerto o varios en un único
// fichero. La exportación conjunta escribe en la raíz de la carpeta elegida.
import path from 'node:path';
import type { BrowserWindow } from 'electron';
import type {
  AeropuertoExportable,
  ResultadoExportacion,
  ResultadoExportacionConjunto,
} from '../shared/types';
import {
  exportarStandsGRPlugin,
  exportarVariosAeropuertosGRPlugin,
  type AeropuertoExportacion,
} from '../shared/grplugin';
import { prepararStandsParaExportar } from '../shared/aircraft-db';
import { AEROPUERTOS, buscarAeropuerto } from '../shared/aeropuertos';
import { analizarSalud } from '../shared/salud';
import { cargarAircraftDbLocal } from './aircraft-db';
import { resolverCarpetaExportacion } from './configuracion';
import * as persistencia from './persistencia';

function mensajeDeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

// Genera {carpetaElegida}/{ICAO}/{ICAO}-stands-YYYYMMDD-HHmmss.txt y
// {ICAO}-stands-latest.txt. Si no hay carpeta configurada, la pide al usuario
// (y la guarda como opción por defecto). Devuelve null si cancela.
export async function exportarAeropuerto(
  icao: string,
  ventana?: BrowserWindow | null,
): Promise<ResultadoExportacion | null> {
  const codigo = persistencia.normalizarIcao(icao);
  const stands = persistencia.cargarStands(codigo);
  if (stands === null || stands.length === 0) {
    throw new Error(
      `No hay stands guardados para ${codigo}. Carga el AIP o importa un GRPlugin antes de exportar.`,
    );
  }

  const carpetaExportacion = await resolverCarpetaExportacion(ventana);
  if (carpetaExportacion === null) return null;

  try {
    const globales = persistencia.cargarGrpluginGlobal(codigo);
    // WINGSPAN, LENGTH y HEIGHT en metros: valor mayor entre AIP y GRPlugin,
    // redondeado al alza a metros enteros.
    const standsExportar = prepararStandsParaExportar(stands, cargarAircraftDbLocal());
    const contenido = exportarStandsGRPlugin(
      codigo,
      standsExportar,
      globales === null ? undefined : globales,
    );
    const ruta = persistencia.guardarExport(carpetaExportacion, codigo, contenido);
    const rutaLatest = persistencia.rutaExportLatest(carpetaExportacion, codigo);
    const fichero = path.basename(ruta);
    persistencia.registrarLogParseo(codigo, [
      `Exportación GRPlugin: ${stands.length} stands en ${fichero}.`,
    ]);
    return {
      icao: codigo,
      fichero,
      ruta,
      rutaLatest,
      carpetaExportacion,
      stands: stands.length,
    };
  } catch (error) {
    const mensaje = `No se pudo exportar ${codigo} a GRPlugin: ${mensajeDeError(error)}`;
    persistencia.registrarLogParseo(codigo, [`ERROR: ${mensaje}`]);
    throw new Error(mensaje);
  }
}

// Aeropuertos con stands guardados que se pueden elegir en la exportación
// conjunta: los del catálogo (con su FIR) y los importados que no están en él.
export function listarAeropuertosExportables(): AeropuertoExportable[] {
  const enCatalogo = AEROPUERTOS.map((aeropuerto) => aeropuerto.icao);
  const extras = persistencia
    .listarIcaosConDatos()
    .filter((icao) => !enCatalogo.includes(icao))
    .sort();
  const resultado: AeropuertoExportable[] = [];
  for (const codigo of [...enCatalogo, ...extras]) {
    const aeropuerto = buscarAeropuerto(codigo);
    const base = {
      icao: codigo,
      nombre: aeropuerto?.nombre ?? 'Aeropuerto importado',
      fir: aeropuerto?.fir ?? null,
    };
    let stands = null;
    let problema: string | null = null;
    try {
      stands = persistencia.cargarStands(codigo);
    } catch (error) {
      problema = mensajeDeError(error);
    }
    if (stands === null || stands.length === 0) {
      if (problema !== null) resultado.push({ ...base, stands: 0, problema });
      continue;
    }
    resultado.push({ ...base, stands: stands.length, problema });
  }
  return resultado;
}

// Exporta varios aeropuertos en un único GRpluginStands.txt en la raíz de la
// carpeta elegida. Comprueba la salud de cada aeropuerto antes de exportar.
export async function exportarVariosAeropuertos(
  icaosIndicados: readonly string[],
  ventana?: BrowserWindow | null,
): Promise<ResultadoExportacionConjunto | null> {
  const icaos = [...new Set(icaosIndicados.map((icao) => persistencia.normalizarIcao(icao)))];
  if (icaos.length === 0) throw new Error('Selecciona al menos un aeropuerto para exportar.');

  const db = cargarAircraftDbLocal();
  const aeropuertos: AeropuertoExportacion[] = [];
  let totalStands = 0;
  try {
    for (const codigo of icaos) {
      const stands = persistencia.cargarStands(codigo);
      if (stands === null || stands.length === 0) {
        throw new Error(`No hay stands guardados para ${codigo}.`);
      }
      const errores = analizarSalud(stands).filter((problema) => problema.severidad === 'error');
      if (errores.length > 0) {
        const primero = errores[0];
        throw new Error(
          `${codigo} tiene ${errores.length} error${errores.length === 1 ? '' : 'es'} en la salud del aeropuerto` +
            `${primero === undefined ? '' : ` (${primero.mensaje})`}; no se exporta el archivo conjunto.`,
        );
      }
      const globales = persistencia.cargarGrpluginGlobal(codigo);
      const preparados = prepararStandsParaExportar(stands, db);
      aeropuertos.push({ icao: codigo, stands: preparados, globales: globales ?? undefined });
      totalStands += preparados.length;
    }
  } catch (error) {
    // El mensaje (salud, stands ausentes) ya es claro para el usuario.
    throw error instanceof Error ? error : new Error(mensajeDeError(error));
  }

  const carpetaExportacion = await resolverCarpetaExportacion(ventana);
  if (carpetaExportacion === null) return null;

  try {
    const contenido = exportarVariosAeropuertosGRPlugin(aeropuertos);
    const ruta = persistencia.guardarExportConjunto(carpetaExportacion, contenido);
    const rutaLatest = persistencia.rutaExportConjuntoLatest(carpetaExportacion);
    const fichero = path.basename(ruta);
    for (const codigo of icaos) {
      persistencia.registrarLogParseo(codigo, [
        `Exportación GRPlugin conjunta: ${totalStands} stands de ${icaos.join(', ')} en ${fichero}.`,
      ]);
    }
    return {
      fichero,
      ruta,
      rutaLatest,
      carpetaExportacion,
      icaos,
      stands: totalStands,
    };
  } catch (error) {
    const mensaje = `No se pudo guardar el archivo conjunto: ${mensajeDeError(error)}`;
    for (const codigo of icaos) {
      persistencia.registrarLogParseo(codigo, [`ERROR: ${mensaje}`]);
    }
    throw new Error(mensaje);
  }
}
