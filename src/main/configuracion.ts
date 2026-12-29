// Configuración global de la aplicación y selección de la carpeta de exportación.
import { dialog, type BrowserWindow, type OpenDialogOptions } from 'electron';
import path from 'node:path';
import type { Configuracion } from '../shared/types';
import { normalizarCapasOsm } from '../shared/capas-osm';
import { modoDiagnosticoActivo } from './diagnostico';
import * as persistencia from './persistencia';

export function obtenerConfiguracion(): Configuracion {
  return persistencia.cargarConfiguracion();
}

// Guarda las capas de aeropuerto de OpenStreetMap activas.
export function guardarCapasOsm(capas: unknown): Configuracion {
  const actual = persistencia.cargarConfiguracion();
  return persistencia.guardarConfiguracion({
    ...actual,
    capasOsm: normalizarCapasOsm(capas),
  });
}

export type CarpetaArchivo = 'grplugin' | 'aip';

// Devuelve la última carpeta usada en el diálogo de archivo del GRPlugin o del AIP.
export function obtenerCarpetaArchivoRecordada(tipo: CarpetaArchivo): string | null {
  const actual = persistencia.cargarConfiguracion();
  return tipo === 'grplugin' ? actual.carpetaGrPlugin : actual.carpetaAip;
}

// Recuerda la carpeta del archivo elegido para el próximo diálogo del mismo tipo.
export function recordarCarpetaArchivo(tipo: CarpetaArchivo, rutaArchivo: string): void {
  try {
    const actual = persistencia.cargarConfiguracion();
    const carpeta = path.dirname(rutaArchivo);
    const cambios: Configuracion =
      tipo === 'grplugin'
        ? { ...actual, carpetaGrPlugin: carpeta }
        : { ...actual, carpetaAip: carpeta };
    persistencia.guardarConfiguracion(cambios);
  } catch {
    // La preferencia no debe interrumpir la carga del archivo.
  }
}

// Abre el selector nativo de carpetas. Si el usuario cancela devuelve null;
// si elige una carpeta, la guarda como carpeta de exportación por defecto.
export async function seleccionarCarpetaExportacion(
  ventana?: BrowserWindow | null,
): Promise<Configuracion | null> {
  const actual = persistencia.cargarConfiguracion();
  const opciones: OpenDialogOptions = {
    title: 'Seleccionar carpeta de exportación',
    buttonLabel: 'Seleccionar carpeta',
    properties: ['openDirectory', 'createDirectory'],
  };
  if (actual.carpetaExportacion !== null) opciones.defaultPath = actual.carpetaExportacion;
  const resultado =
    ventana !== undefined && ventana !== null && !ventana.isDestroyed()
      ? await dialog.showOpenDialog(ventana, opciones)
      : await dialog.showOpenDialog(opciones);
  if (resultado.canceled || resultado.filePaths.length === 0) return null;
  const elegida = resultado.filePaths[0];
  if (elegida === undefined || elegida.trim() === '') return null;
  return persistencia.guardarConfiguracion({
    ...actual,
    carpetaExportacion: path.resolve(elegida.trim()),
  });
}

// Devuelve la carpeta raíz donde exportar. Si no hay ninguna configurada, la
// pide al usuario y la guarda. Devuelve null si el usuario cancela.
// En modo diagnóstico se usa STANDDECK_DIAGNOSTICO_CARPETA_EXPORTACION (si existe)
// o una carpeta temporal, sin bloquear con el diálogo nativo.
export async function resolverCarpetaExportacion(
  ventana?: BrowserWindow | null,
): Promise<string | null> {
  if (modoDiagnosticoActivo()) {
    const indicada = (process.env['STANDDECK_DIAGNOSTICO_CARPETA_EXPORTACION'] ?? '').trim();
    if (indicada !== '') {
      const carpeta = path.resolve(indicada);
      const actual = persistencia.cargarConfiguracion();
      persistencia.guardarConfiguracion({ ...actual, carpetaExportacion: carpeta });
      return carpeta;
    }
  }
  const configuracion = persistencia.cargarConfiguracion();
  if (configuracion.carpetaExportacion !== null) return configuracion.carpetaExportacion;
  if (modoDiagnosticoActivo()) {
    return path.join(persistencia.rutaRaizDatos(), 'exportaciones');
  }
  const elegida = await seleccionarCarpetaExportacion(ventana);
  return elegida?.carpetaExportacion ?? null;
}
