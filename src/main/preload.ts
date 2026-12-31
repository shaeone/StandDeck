// Preload: expone una API mínima y tipada en window.standdeck (y el alias
// window.api.aircraftDb para la base de datos de aeronaves).
import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron';
import type {
  Aeropuerto,
  AeropuertoExportable,
  AnalisisGrPlugin,
  ApiStandDeck,
  Configuracion,
  EntradaHistorial,
  EstrategiaFusion,
  MovimientoHistorial,
  PrevisualizacionGrPlugin,
  ResultadoCarga,
  ResultadoCargaAip,
  ResultadoComprobacionAipTodos,
  ResultadoExportacion,
  ResultadoExportacionConjunto,
  ResultadoHistorialRestaurado,
  ResultadoImportacion,
  ResultadoRevision,
} from '../shared/types';
import type { CapaOsmId, LimitesOsm, RespuestaCapasOsm } from '../shared/capas-osm';
import type {
  AircraftCharacteristics,
  AircraftDatabase,
  AircraftDbApi,
  AvisoActualizacionAircraftDb,
  DatosEdicionAeronave,
  EstadoBaseAeronaves,
  ResultadoComprobacionVersion,
  ResultadoExportacionAeronaves,
  RevisionAeronave,
  VersionInfo,
} from '../shared/aircraft-db';

const aircraftDb: AircraftDbApi = {
  get: () => ipcRenderer.invoke('aircraft-db:get') as Promise<AircraftDatabase | null>,
  estado: () => ipcRenderer.invoke('aircraft-db:estado') as Promise<EstadoBaseAeronaves | null>,
  checkUpdate: () =>
    ipcRenderer.invoke('aircraft-db:check-update') as Promise<ResultadoComprobacionVersion>,
  update: () => ipcRenderer.invoke('aircraft-db:update') as Promise<AircraftDatabase>,
  editar: (datos: DatosEdicionAeronave) =>
    ipcRenderer.invoke('aircraft-db:editar', datos) as Promise<AircraftCharacteristics>,
  eliminar: (icaoCode: string) =>
    ipcRenderer.invoke('aircraft-db:eliminar', icaoCode) as Promise<void>,
  revisiones: () =>
    ipcRenderer.invoke('aircraft-db:revisiones') as Promise<RevisionAeronave[]>,
  revisar: (icaoCode: string, aplicar: boolean) =>
    ipcRenderer.invoke('aircraft-db:revisar', icaoCode, aplicar) as Promise<AircraftDatabase>,
  exportar: () =>
    ipcRenderer.invoke('aircraft-db:exportar') as Promise<ResultadoExportacionAeronaves | null>,
  postpone: (version: VersionInfo) =>
    ipcRenderer.invoke('aircraft-db:postpone', version) as Promise<void>,
  onUpdateAvailable: (callback: (aviso: AvisoActualizacionAircraftDb) => void) => {
    ipcRenderer.on('aircraft-db:update-available', (_evento: IpcRendererEvent, aviso: unknown) => {
      callback(aviso as AvisoActualizacionAircraftDb);
    });
  },
  onEstado: (callback: (estado: EstadoBaseAeronaves) => void) => {
    ipcRenderer.on('aircraft-db:estado', (_evento: IpcRendererEvent, estado: unknown) => {
      callback(estado as EstadoBaseAeronaves);
    });
  },
};

const api: ApiStandDeck = {
  obtenerAeropuertos: () => ipcRenderer.invoke('aeropuertos:listar') as Promise<Aeropuerto[]>,
  editarAeropuerto: (icao, datos) =>
    ipcRenderer.invoke('aeropuertos:editar', icao, datos) as Promise<Aeropuerto[]>,
  crearAeropuerto: (icao, datos) =>
    ipcRenderer.invoke('aeropuertos:crear', icao, datos) as Promise<Aeropuerto[]>,
  cargarStands: (icao) => ipcRenderer.invoke('stands:cargar', icao) as Promise<ResultadoCarga>,
  cargarAipUrl: (icao, urls) =>
    ipcRenderer.invoke('aip:cargar-url', icao, urls) as Promise<ResultadoCargaAip>,
  obtenerUrlsAip: (icao) => ipcRenderer.invoke('aip:obtener-urls', icao) as Promise<string[]>,
  cargarAipArchivo: (icao) =>
    ipcRenderer.invoke('aip:cargar-archivo', icao) as Promise<ResultadoCargaAip | null>,
  importarGrPlugin: () => ipcRenderer.invoke('grplugin:importar') as Promise<AnalisisGrPlugin | null>,
  previsualizarGrPlugin: (idAnalisis, icaos, estrategia: EstrategiaFusion) =>
    ipcRenderer.invoke('grplugin:previsualizar', idAnalisis, icaos, estrategia) as Promise<PrevisualizacionGrPlugin>,
  aplicarGrPlugin: (idAnalisis, icaos, estrategia: EstrategiaFusion) =>
    ipcRenderer.invoke('grplugin:aplicar', idAnalisis, icaos, estrategia) as Promise<ResultadoImportacion>,
  guardarStands: (icao, stands, motivo) =>
    ipcRenderer.invoke('stands:guardar', icao, stands, motivo) as Promise<void>,
  obtenerHistorial: (icao) =>
    ipcRenderer.invoke('historial:listar', icao) as Promise<EntradaHistorial[]>,
  obtenerMovimientosHistorial: (icao) =>
    ipcRenderer.invoke('historial:movimientos', icao) as Promise<MovimientoHistorial[]>,
  restaurarHistorial: (icao, id) =>
    ipcRenderer.invoke('historial:restaurar', icao, id) as Promise<ResultadoHistorialRestaurado>,
  deshacerUltimoCambio: (icao) =>
    ipcRenderer.invoke('historial:deshacer', icao) as Promise<ResultadoHistorialRestaurado>,
  eliminarHistorial: (icao) =>
    ipcRenderer.invoke('historial:eliminar', icao) as Promise<void>,
  exportarGrPlugin: (icao) =>
    ipcRenderer.invoke('grplugin:exportar', icao) as Promise<ResultadoExportacion | null>,
  listarAeropuertosExportables: () =>
    ipcRenderer.invoke('grplugin:listar-exportables') as Promise<AeropuertoExportable[]>,
  exportarVariosGrPlugin: (icaos) =>
    ipcRenderer.invoke('grplugin:exportar-varios', icaos) as Promise<ResultadoExportacionConjunto | null>,
  comprobarAipTodos: () =>
    ipcRenderer.invoke('aip:comprobar-todos') as Promise<ResultadoComprobacionAipTodos>,
  obtenerConfiguracion: () =>
    ipcRenderer.invoke('configuracion:obtener') as Promise<Configuracion>,
  seleccionarCarpetaExportacion: () =>
    ipcRenderer.invoke('configuracion:seleccionar-carpeta-exportacion') as Promise<Configuracion | null>,
  guardarCapasOsm: (capas: CapaOsmId[]) =>
    ipcRenderer.invoke('configuracion:guardar-capas-osm', capas) as Promise<Configuracion>,
  obtenerCapasOsm: (icao, limites: LimitesOsm) =>
    ipcRenderer.invoke('osm:capas', icao, limites) as Promise<RespuestaCapasOsm>,
  aplicarRevisionAip: (idRevision, seleccion) =>
    ipcRenderer.invoke('aip:aplicar-revision', idRevision, seleccion) as Promise<ResultadoRevision>,
  descartarRevisionAip: (idRevision) =>
    ipcRenderer.invoke('aip:descartar-revision', idRevision) as Promise<void>,
  resetearAeropuerto: (icao) => ipcRenderer.invoke('aeropuerto:reset', icao) as Promise<void>,
  eliminarAeropuerto: (icao) =>
    ipcRenderer.invoke('aeropuerto:eliminar', icao) as Promise<Aeropuerto[]>,
  abrirCarpetaDatos: (icao) => ipcRenderer.invoke('datos:abrir-carpeta', icao) as Promise<void>,
  copiarAlPortapapeles: (texto) =>
    ipcRenderer.invoke('portapapeles:copiar', texto) as Promise<void>,
  aircraftDb,
};

contextBridge.exposeInMainWorld('standdeck', api);
contextBridge.exposeInMainWorld('api', { aircraftDb });
