// Canales IPC entre el renderer y el proceso principal.
import { BrowserWindow, clipboard, ipcMain } from 'electron';
import type {
  Aeropuerto,
  AeropuertoExportable,
  Configuracion,
  EntradaHistorial,
  MovimientoHistorial,
  PrevisualizacionGrPlugin,
  ResultadoCarga,
  ResultadoCargaAip,
  AnalisisGrPlugin,
  ResultadoComprobacionAipTodos,
  ResultadoExportacion,
  ResultadoExportacionConjunto,
  ResultadoHistorialRestaurado,
  ResultadoImportacion,
  ResultadoRevision,
  Stand,
} from '../shared/types';
import type { RespuestaCapasOsm } from '../shared/capas-osm';
import {
  actualizarRadioAip,
  completarCodigoMaximoAip,
  normalizarVersionInfo,
  resumirBaseAeronaves,
  type AircraftCharacteristics,
  type AircraftDatabase,
  type EstadoBaseAeronaves,
  type ResultadoComprobacionVersion,
  type ResultadoExportacionAeronaves,
  type RevisionAeronave,
} from '../shared/aircraft-db';
import * as persistencia from './persistencia';
import {
  actualizarAircraftDb,
  cargarAircraftDbLocal,
  cargarVersionLocal,
  comprobarVersionFAA,
  editarAeronaveLocal,
  eliminarAeronaveLocal,
  establecerEstadoAircraftDb,
  exportarAircraftDbLocal,
  obtenerEstadoAircraftDb,
  obtenerRevisionesAeronaves,
  posponerVersionFAA,
  revisarAeronaveLocal,
} from './aircraft-db';
import { cargarAipDesdeArchivo, cargarAipDesdeUrl } from './carga-aip';
import {
  aplicarGrPlugin,
  importarGrPluginDesdeArchivo,
  previsualizarGrPlugin,
} from './importar-grplugin';
import {
  exportarAeropuerto,
  exportarVariosAeropuertos,
  listarAeropuertosExportables,
} from './exportar-grplugin';
import {
  guardarCapasOsm,
  obtenerConfiguracion,
  seleccionarCarpetaExportacion,
} from './configuracion';
import { obtenerCapasOsm } from './osm';
import { aplicarRevisionAip, descartarRevisionAip } from './revision-aip';
import { comprobarAipTodos } from './comprobacion-aip';
import { crearAeropuerto, editarAeropuerto, listarAeropuertos } from './aeropuertos';

function exigirTexto(valor: unknown, descripcion: string): string {
  if (typeof valor !== 'string' || valor.trim() === '') {
    throw new Error(`${descripcion} no válido`);
  }
  return valor.trim();
}

function exigirIcao(valor: unknown): string {
  if (typeof valor !== 'string') throw new Error('Código de aeropuerto no válido');
  return persistencia.normalizarIcao(valor);
}

function exigirUrls(valor: unknown): string[] {
  if (!Array.isArray(valor) || valor.length === 0) throw new Error('Lista de URL no válida');
  return [...new Set(valor.map((url) => exigirTexto(url, 'URL')))];
}

function cargarStandsDeDisco(icao: unknown): ResultadoCarga {
  const codigo = exigirIcao(icao);
  const stands = persistencia.cargarStands(codigo);
  if (stands === null) return { icao: codigo, stands: [], hayDatos: false };
  // Rellena el CODE máximo vacío y sustituye el radio de GRPlugin (o el valor
  // por defecto) por el calculado del MAX ACFT del AIP.
  const db = cargarAircraftDbLocal();
  const completados = completarCodigoMaximoAip(stands, db);
  const conRadio = actualizarRadioAip(completados.stands, db);
  if (completados.modificados > 0 || conRadio.modificados > 0) {
    try {
      persistencia.guardarStands(codigo, conRadio.stands, 'CODE máximo y radio deducidos del AIP');
    } catch {
      // Si no se puede guardar, los stands completados se usan igualmente.
    }
  }
  return { icao: codigo, stands: conRadio.stands, hayDatos: true };
}

function notificarEstadoAircraftDb(estado: EstadoBaseAeronaves): void {
  for (const ventana of BrowserWindow.getAllWindows()) {
    if (!ventana.isDestroyed() && !ventana.webContents.isDestroyed()) {
      ventana.webContents.send('aircraft-db:estado', estado);
    }
  }
}

export function registrarIpc(): void {
  ipcMain.handle('aeropuertos:listar', (): Aeropuerto[] => listarAeropuertos());

  // Edita el nombre y el FIR de un aeropuerto existente y devuelve el listado.
  ipcMain.handle('aeropuertos:editar', (_evento, icao: unknown, datos: unknown): Aeropuerto[] => {
    return editarAeropuerto(exigirIcao(icao), datos);
  });

  // Crea un aeropuerto a mano y devuelve el listado.
  ipcMain.handle('aeropuertos:crear', (_evento, icao: unknown, datos: unknown): Aeropuerto[] => {
    return crearAeropuerto(exigirIcao(icao), datos);
  });

  ipcMain.handle('stands:cargar', (_evento, icao: unknown): ResultadoCarga => cargarStandsDeDisco(icao));

  // Guarda el estado completo de los stands de un aeropuerto (ediciones, borrados).
  ipcMain.handle('stands:guardar', (_evento, icao: unknown, stands: unknown, motivo: unknown): void => {
    const codigo = exigirIcao(icao);
    if (!Array.isArray(stands)) throw new Error('Lista de stands no válida');
    for (const stand of stands) {
      if (typeof stand !== 'object' || stand === null) throw new Error('Hay un stand no válido en la lista');
      if ((stand as { icao?: unknown }).icao !== codigo) {
        throw new Error(`Hay stands que no pertenecen a ${codigo}; no se guarda nada`);
      }
    }
    const razon =
      typeof motivo === 'string' && motivo.trim() !== '' ? motivo.trim().slice(0, 200) : 'Guardado de cambios';
    persistencia.guardarStands(codigo, stands as Stand[], razon);
  });

  // Historial de copias automáticas y deshacer.
  ipcMain.handle('historial:listar', (_evento, icao: unknown): EntradaHistorial[] => {
    return persistencia.listarHistorial(exigirIcao(icao));
  });

  ipcMain.handle('historial:movimientos', (_evento, icao: unknown): MovimientoHistorial[] => {
    return persistencia.listarMovimientosHistorial(exigirIcao(icao));
  });

  ipcMain.handle(
    'historial:restaurar',
    (_evento, icao: unknown, id: unknown): ResultadoHistorialRestaurado => {
      return persistencia.restaurarHistorial(exigirIcao(icao), exigirTexto(id, 'Versión'));
    },
  );

  ipcMain.handle('historial:deshacer', (_evento, icao: unknown): ResultadoHistorialRestaurado => {
    return persistencia.deshacerUltimoCambio(exigirIcao(icao));
  });

  // Borra las copias y los movimientos del historial sin tocar los stands actuales.
  ipcMain.handle('historial:eliminar', (_evento, icao: unknown): void => {
    const codigo = exigirIcao(icao);
    persistencia.eliminarHistorial(codigo);
    persistencia.registrarLogParseo(codigo, [
      'Historial de cambios eliminado (se conservan los stands actuales).',
    ]);
  });

  ipcMain.handle('portapapeles:copiar', (_evento, texto: unknown): void => {
    if (typeof texto !== 'string' || texto === '') throw new Error('Texto no válido para copiar');
    clipboard.writeText(texto);
  });

  // Elimina el aeropuerto y todos sus datos guardados (no toca el log de parseo).
  ipcMain.handle('aeropuerto:eliminar', (_evento, icao: unknown): Aeropuerto[] => {
    persistencia.eliminarAeropuerto(exigirIcao(icao));
    return listarAeropuertos();
  });

  // Reset: borra stands y originales GRPlugin; conserva aip-original y caché.
  ipcMain.handle('aeropuerto:reset', (_evento, icao: unknown): void => {
    persistencia.resetearAeropuerto(exigirIcao(icao));
  });

  // Configuración global (carpeta de exportación elegida por el usuario).
  ipcMain.handle('configuracion:obtener', (): Configuracion => obtenerConfiguracion());

  ipcMain.handle(
    'configuracion:seleccionar-carpeta-exportacion',
    async (evento): Promise<Configuracion | null> => {
      return seleccionarCarpetaExportacion(BrowserWindow.fromWebContents(evento.sender));
    },
  );

  ipcMain.handle('configuracion:guardar-capas-osm', (_evento, capas: unknown): Configuracion => {
    return guardarCapasOsm(capas);
  });

  ipcMain.handle(
    'osm:capas',
    async (_evento, icao: unknown, limites: unknown): Promise<RespuestaCapasOsm> => {
      return obtenerCapasOsm(exigirIcao(icao), limites);
    },
  );

  // Exporta los stands a {carpetaElegida}/{ICAO}/; si no hay carpeta, la pide.
  ipcMain.handle(
    'grplugin:exportar',
    async (evento, icao: unknown): Promise<ResultadoExportacion | null> => {
      return exportarAeropuerto(
        exigirIcao(icao),
        BrowserWindow.fromWebContents(evento.sender),
      );
    },
  );

  // Aeropuertos con stands guardados para la exportación conjunta y exportación
  // de varios aeropuertos en un único GRpluginStands.txt.
  ipcMain.handle('grplugin:listar-exportables', (): AeropuertoExportable[] =>
    listarAeropuertosExportables(),
  );

  ipcMain.handle(
    'grplugin:exportar-varios',
    async (evento, icaos: unknown): Promise<ResultadoExportacionConjunto | null> => {
      if (!Array.isArray(icaos) || icaos.length === 0) {
        throw new Error('Selecciona al menos un aeropuerto para exportar');
      }
      const codigos = [...new Set(icaos.map((icao) => exigirIcao(icao)))];
      return exportarVariosAeropuertos(codigos, BrowserWindow.fromWebContents(evento.sender));
    },
  );

  // Comprueba el AIP de todos los aeropuertos con URL recordada, sin modificar datos.
  ipcMain.handle('aip:comprobar-todos', async (): Promise<ResultadoComprobacionAipTodos> => {
    return comprobarAipTodos();
  });

  ipcMain.handle('aip:cargar-url', async (_evento, icao: unknown, urls: unknown): Promise<ResultadoCargaAip> => {
    const codigo = exigirIcao(icao);
    return cargarAipDesdeUrl(codigo, exigirUrls(urls));
  });

  ipcMain.handle('aip:obtener-urls', (_evento, icao: unknown): string[] => {
    return persistencia.cargarUrlsAip(exigirIcao(icao));
  });

  ipcMain.handle('aip:cargar-archivo', async (_evento, icao: unknown): Promise<ResultadoCargaAip | null> => {
    const codigo = exigirIcao(icao);
    return cargarAipDesdeArchivo(codigo);
  });

  // Aplica los cambios marcados en la revisión del AIP (Fase 3.5).
  ipcMain.handle(
    'aip:aplicar-revision',
    (_evento, idRevision: unknown, seleccion: unknown): ResultadoRevision => {
      return aplicarRevisionAip(exigirTexto(idRevision, 'Revisión'), seleccion);
    },
  );

  // Descarta la revisión pendiente: no cambia stands.json ni aip-original.json.
  ipcMain.handle('aip:descartar-revision', (_evento, idRevision: unknown): void => {
    descartarRevisionAip(exigirTexto(idRevision, 'Revisión'));
  });

  ipcMain.handle('grplugin:importar', async (): Promise<AnalisisGrPlugin | null> => importarGrPluginDesdeArchivo());

  ipcMain.handle(
    'grplugin:previsualizar',
    (_evento, idAnalisis: unknown, icaos: unknown, estrategia: unknown): PrevisualizacionGrPlugin =>
      previsualizarGrPlugin(idAnalisis, icaos, estrategia),
  );

  ipcMain.handle(
    'grplugin:aplicar',
    (_evento, idAnalisis: unknown, icaos: unknown, estrategia: unknown): ResultadoImportacion =>
      aplicarGrPlugin(idAnalisis, icaos, estrategia),
  );

  ipcMain.handle('datos:abrir-carpeta', async (_evento, icao: unknown): Promise<void> => {
    const codigo = typeof icao === 'string' && icao.trim() !== '' ? exigirIcao(icao) : undefined;
    await persistencia.abrirCarpetaDatos(codigo);
  });

  // Base de datos FAA de características de aeronaves: consulta, edición y
  // borrado local (con el suplemento y los cambios locales aplicados).
  ipcMain.handle('aircraft-db:get', (): AircraftDatabase | null => cargarAircraftDbLocal());

  ipcMain.handle(
    'aircraft-db:editar',
    (_evento, datos: unknown): AircraftCharacteristics => editarAeronaveLocal(datos),
  );

  ipcMain.handle('aircraft-db:eliminar', (_evento, icao: unknown): void => {
    eliminarAeronaveLocal(icao);
  });

  ipcMain.handle('aircraft-db:revisiones', (): RevisionAeronave[] => obtenerRevisionesAeronaves());

  ipcMain.handle(
    'aircraft-db:revisar',
    (_evento, icao: unknown, aplicar: unknown): AircraftDatabase =>
      revisarAeronaveLocal(icao, aplicar),
  );

  ipcMain.handle(
    'aircraft-db:exportar',
    async (evento): Promise<ResultadoExportacionAeronaves | null> => {
      return exportarAircraftDbLocal(BrowserWindow.fromWebContents(evento.sender));
    },
  );

  ipcMain.handle('aircraft-db:estado', (): EstadoBaseAeronaves | null => obtenerEstadoAircraftDb());

  ipcMain.handle(
    'aircraft-db:check-update',
    async (): Promise<ResultadoComprobacionVersion> => comprobarVersionFAA(),
  );

  ipcMain.handle('aircraft-db:update', async (): Promise<AircraftDatabase> => {
    const db = await actualizarAircraftDb();
    const resumen = resumirBaseAeronaves(db);
    const estado: EstadoBaseAeronaves = {
      fechaLocal: cargarVersionLocal()?.fechaActualizacion ?? resumen.fecha ?? null,
      fechaRemota: null,
      hayActualizacion: false,
      actualizada: true,
    };
    establecerEstadoAircraftDb(estado);
    notificarEstadoAircraftDb(estado);
    return db;
  });

  ipcMain.handle('aircraft-db:postpone', (_evento, version: unknown): void => {
    const normalizada = normalizarVersionInfo(version);
    if (normalizada === null) throw new Error('Versión de la base de datos no válida');
    posponerVersionFAA(normalizada);
  });
}
