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
import { listarAeropuertos } from './aeropuertos';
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
  const activos = stands.filter((stand) => stand.activo !== false);
  if (activos.length === 0) {
    throw new Error(`No hay stands activos para exportar en ${codigo}. Activa al menos un stand.`);
  }

  const carpetaExportacion = await resolverCarpetaExportacion(ventana);
  if (carpetaExportacion === null) return null;

  try {
    const globales = persistencia.cargarGrpluginGlobal(codigo);
    // WINGSPAN, LENGTH y HEIGHT en metros: valor mayor entre AIP y GRPlugin,
    // redondeado al alza a metros enteros.
    const standsExportar = prepararStandsParaExportar(activos, cargarAircraftDbLocal());
    const contenido = exportarStandsGRPlugin(
      codigo,
      standsExportar,
      globales === null ? undefined : globales,
    );
    const ruta = persistencia.guardarExport(carpetaExportacion, codigo, contenido);
    const rutaLatest = persistencia.rutaExportLatest(carpetaExportacion, codigo);
    const fichero = path.basename(ruta);
    const desactivados = stands.length - activos.length;
    persistencia.registrarLogParseo(codigo, [
      `Exportación GRPlugin: ${activos.length} stands en ${fichero}.` +
        (desactivados > 0 ? ` ${desactivados} desactivados no se exportan.` : ''),
    ]);
    return {
      icao: codigo,
      fichero,
      ruta,
      rutaLatest,
      carpetaExportacion,
      stands: activos.length,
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
  const resultado: AeropuertoExportable[] = [];
  for (const aeropuerto of listarAeropuertos()) {
    let stands = null;
    let problema: string | null = null;
    try {
      stands = persistencia.cargarStands(aeropuerto.icao);
    } catch (error) {
      problema = mensajeDeError(error);
    }
    if (stands === null || stands.length === 0) {
      if (problema !== null) {
        resultado.push({
          icao: aeropuerto.icao,
          nombre: aeropuerto.nombre,
          fir: aeropuerto.fir,
          stands: 0,
          problema,
        });
      }
      continue;
    }
    const activos = stands.filter((stand) => stand.activo !== false);
    if (activos.length === 0) {
      resultado.push({
        icao: aeropuerto.icao,
        nombre: aeropuerto.nombre,
        fir: aeropuerto.fir,
        stands: 0,
        problema: problema ?? 'Sin stands activos para exportar',
      });
      continue;
    }
    resultado.push({
      icao: aeropuerto.icao,
      nombre: aeropuerto.nombre,
      fir: aeropuerto.fir,
      stands: activos.length,
      problema,
    });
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
      const activos = stands.filter((stand) => stand.activo !== false);
      if (activos.length === 0) {
        throw new Error(`No hay stands activos para exportar en ${codigo}.`);
      }
      const errores = analizarSalud(activos, db).filter((problema) => problema.severidad === 'error');
      if (errores.length > 0) {
        const primero = errores[0];
        throw new Error(
          `${codigo} tiene ${errores.length} error${errores.length === 1 ? '' : 'es'} en la salud del aeropuerto` +
            `${primero === undefined ? '' : ` (${primero.mensaje})`}; no se exporta el archivo conjunto.`,
        );
      }
      const globales = persistencia.cargarGrpluginGlobal(codigo);
      const preparados = prepararStandsParaExportar(activos, db);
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
