// Configuración global de la aplicación y selección de la carpeta de exportación.
import { dialog, type BrowserWindow, type OpenDialogOptions } from 'electron';
import path from 'node:path';
import type { Configuracion } from '../shared/types';
import { modoDiagnosticoActivo } from './diagnostico';
import * as persistencia from './persistencia';

export function obtenerConfiguracion(): Configuracion {
  return persistencia.cargarConfiguracion();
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
      persistencia.guardarConfiguracion({ carpetaExportacion: carpeta });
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
