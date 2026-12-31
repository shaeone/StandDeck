// Tipos compartidos entre el proceso principal y el renderer.
import type { AircraftDbApi } from './aircraft-db';
import type { CapaOsmId, LimitesOsm, RespuestaCapasOsm } from './capas-osm';
import type { Coordenada } from './coords';
export type { Coordenada };

export type Salida = 'autonoma' | 'remolcada' | 'ambas' | 'desconocida';

// Salida del parser AIP
export interface StandAIP {
  icao: string;
  designador: string;
  rampa: string;
  lat: number; // decimal WGS84
  lon: number;
  salida: Salida;
  maxAcft: string;
  incompatibilidades: string[];
  // Letras de USE deducidas de las observaciones del AIP (HEL → H, GA → P, etc.).
  use?: string;
  // Medidas en metros dadas por el AIP: envergadura (MAX ACFT o MAX SPAN/DIM),
  // largo (MAX LEN/LONGITUD) y alto (MAX HEIGHT/HGT/ALTURA) en las observaciones.
  wingspanM?: number;
  lengthM?: number;
  heightM?: number;
}

// SCHENGEN / NON-SCHENGEN: restricción del stand por zona Schengen.
export type RestriccionSchengen = 'cualquiera' | 'schengen' | 'non-schengen';

// Línea BLOCKS con umbral: stands incompatibles con este solo cuando la aeronave en
// este stand supera la envergadura (metros o letra de código A-F) y, si se indica,
// la longitud. Los BLOCKS sin umbral (stands siempre incompatibles) se guardan en
// Stand.incompatibilidades y se exportan como BLOCKS:StandList.
export interface Bloqueo {
  stands: string[];
  wingspan: string;
  length: number | null;
}

// Línea LIMITS: límites de tamaño para otros stands cuando este se asigna u ocupa.
// wingspan y limitado son metros (texto) o letra de código A-F.
export interface Limite {
  stands: string[];
  wingspan: string;
  limitado: string;
  length: number | null;
  longitudLimitada: number | null;
}

// Línea HEADING: rumbo (grados verdaderos) y tolerancia opcional (20 por defecto).
export interface Heading {
  grados: number;
  tolerancia: number;
}

// Todos los campos de GRpluginStands.txt (apartado 3.6 de la guía de GRPlugin).
// Son editables en la aplicación con independencia del origen del stand.
export interface CamposGrPlugin {
  use: string; // letras de USE; '' = todas las categorías
  wtc: string; // letras de WTC; '' = todas
  notWtc: string; // letras de NOTWTC; '' = ninguna bloqueada
  callsign: string[];
  notCallsign: string[];
  schengen: RestriccionSchengen;
  atyp: string[]; // ATYP: tipos de aeronave permitidos
  notAtyp: string[];
  engineType: string; // letras de ENGINETYPE; '' = todos
  notEngineType: string;
  priority: number; // -3..3; 0 = neutral
  wingspanMin: number | null; // WINGSPAN:Min:Max (null = sin mínimo)
  wingspanMax: number | null; // WINGSPAN:Max (null = sin máximo)
  lengthMin: number | null;
  lengthMax: number | null;
  heightMin: number | null;
  heightMax: number | null;
  mtowMin: number | null;
  mtowMax: number | null;
  codeMin: string; // CODE:Min:Max (letras A-F; '' = sin mínimo)
  codeMax: string;
  adep: string[];
  notAdep: string[];
  via: string[];
  notVia: string[];
  // Cada elemento es una línea REMARKS; dentro de cada línea todos los textos
  // deben aparecer (separados por ':' en el fichero). Varias líneas = alternativa.
  remarks: string[][];
  notRemarks: string[][];
  manual: boolean; // MANUAL
  area: boolean; // AREA
  heading: Heading | null; // HEADING
  coord: Coordenada[]; // COORD: polígono del área; vacío = círculo (lat/lon/radio)
  blocks: Bloqueo[];
  limits: Limite[];
}

// Campos GRPlugin que puede aportar un bloque GRPlugin.
export type CampoGRPlugin = 'radio' | keyof CamposGrPlugin;

// Salida del parser GRPlugin
export interface StandGRPlugin extends CamposGrPlugin {
  icao: string;
  designador: string;
  lat: number;
  lon: number;
  radio: number;
  // BLOCKS sin umbral del fichero: stands incompatibles con este (no van en blocks).
  incompatibilidades: string[];
}

// Línea STANDLIST: asignación de stands por lista de callsigns y puntos.
export interface LineaStandlist {
  icao: string;
  callsigns: string[];
  puntos: number;
  stands: string[];
}

// Líneas globales del fichero GRpluginStands.txt que no pertenecen a un stand.
export interface DatosGlobalesGrPlugin {
  grupos: Record<string, string[]>;
  standlists: LineaStandlist[];
}

export type OrigenStand = 'aip' | 'grplugin' | 'mixto';

// Modelo unificado interno
export interface Stand extends CamposGrPlugin {
  id: string; // uuid interno
  icao: string;
  designador: string;
  rampa: string;
  lat: number;
  lon: number;
  radio: number; // radio del área circular (m)
  salida: Salida;
  maxAcft: string;
  // Stands incompatibles: INCOMP. del AIP y BLOCKS sin umbral de GRPlugin.
  incompatibilidades: string[];
  // Metadatos de origen
  origen: OrigenStand;
  // false = stand desactivado: se ve en lista y mapa, pero no se exporta a GRPlugin.
  // Ausente o true = activado.
  activo?: boolean;
  aipOriginal?: StandAIP;
  grpluginOriginal?: StandGRPlugin;
}

// FIR (Flight Information Region) a la que pertenece un aeropuerto. Las FIR
// conocidas de la división son LECB (Barcelona), LECM (Madrid) y GCCC
// (Canarias), pero también se puede escribir cualquier otro código a mano.
export type CodigoFir = string;

export interface Aeropuerto {
  icao: string;
  nombre: string;
  lat: number;
  lon: number;
  fir: CodigoFir | null; // null si no tiene FIR asignado
}

// Datos editables de un aeropuerto.
export interface DatosAeropuerto {
  nombre: string;
  fir: string;
}

// Aviso o error con la línea del fichero o la fila de la tabla donde se detectó.
// En ficheros GRPlugin con varios aeropuertos, icao indica el bloque al que pertenece.
export interface AvisoParseo {
  linea?: number;
  fila?: number;
  icao?: string;
  mensaje: string;
}

export interface ResumenCargaAip {
  stands: number;
  avisos: number;
  errores: number;
}

export type EstadoCargaAip = 'cargada' | 'revision-pendiente' | 'sin-cambios';

// Texto condicional que el parser no puede descifrar como lista de stands. Se
// omite y se notifica en la revisión de cambios; los designadores de la lista
// se importan igualmente como incompatibles.
export interface IncompatibilidadNoDescifrable {
  designador: string;
  texto: string;
}

// Motivo por el que el parser ajusta u omite un valor de MAX ACFT.
export type MotivoAjusteMaxAcft = 'omitido' | 'aeronave-mayor' | 'texto-ignorado';

// Ajuste u omisión de MAX ACFT en el AIP: solo se admite un código ICAO o una
// medida en metros; con dos aeronaves se elige la de mayor tamaño.
export interface AjusteMaxAcft {
  designador: string;
  texto: string; // valor original del AIP
  resultado: string; // valor que se importa ('' si se omite)
  motivo: MotivoAjusteMaxAcft;
  detalle: string;
}

// Datos editables de un stand nuevo antes de importarlo desde el resumen.
export interface EdicionStandAip {
  designador: string; // designador del alta en el AIP
  // Clave de identidad del alta en el AIP (designador + rampa si viene especificada).
  claveAip?: string;
  rampa: string;
  maxAcft: string;
  salida: Salida;
  incompatibilidades: string[];
  lat: number;
  lon: number;
}

// Edición del valor AIP de un campo de un stand ya existente en la revisión.
// En posición, el valor es "lat, lon".
export interface EdicionCampoAip {
  id: string; // id del stand en el estado actual
  campo: CampoAip;
  valor: string;
}

export interface ResultadoCargaAip {
  icao: string;
  estado: EstadoCargaAip;
  mensaje: string;
  stands: Stand[];
  resumen: ResumenCargaAip;
  avisos: AvisoParseo[];
  errores: AvisoParseo[];
  // Texto condicional omitido por no poder descifrarse.
  noDescifrables?: IncompatibilidadNoDescifrable[];
  // Ajustes y omisiones de MAX ACFT aplicados durante el parseo.
  maxAcftAjustes?: AjusteMaxAcft[];
  // Solo en 'revision-pendiente' con cambios: revisión a mostrar y su identificador.
  idRevision?: string;
  revision?: RevisionAip;
  // Diferencias de ancho, largo o alto entre el AIP y los campos GRPlugin existentes.
  avisosMedidas?: AvisoParseo[];
}

// --- Revisión de cambios al recargar el AIP (Fase 3.5) ----------------------

// Campos del AIP que se comparan al recargar.
export type CampoAip = 'rampa' | 'maxAcft' | 'salida' | 'incompatibilidades' | 'posicion';

// Un campo de un stand existente cuyo valor en el AIP nuevo difiere del actual.
export interface CambioCampoAip {
  campo: CampoAip;
  etiqueta: string;
  actual: string; // valor en la app (puede estar editado)
  nuevo: string; // valor en el AIP recién cargado
  // El valor actual no viene del AIP anterior (editado en la app o de GRPlugin):
  // la casilla llega sin marcar para no pisar la edición. También es conflicto
  // una posición que difiere en más de 25 m: llega desmarcada para verificarla.
  conflicto: boolean;
  // Aviso adicional que se muestra en la revisión (p. ej. posición a más de 25 m).
  aviso?: string;
}

export interface StandModificadoAip {
  id: string;
  designador: string;
  // Clave de identidad del stand del AIP (designador + rampa si viene especificada).
  claveAip: string;
  cambios: CambioCampoAip[];
}

// Diferencia entre el AIP y el GRPlugin para un mismo stand. Si existe, al
// importar prevalece el valor del AIP.
export interface IncongruenciaImportacion {
  designador: string;
  campo: string; // Posición, Incompatibilidades, WINGSPAN, Solo GRPlugin...
  aip: string;
  grplugin: string;
  nota: string;
}

// Cambio de un stand en el listado de cambios al importar un GRPlugin.
export interface CambioStandImportacion {
  designador: string;
  tipo: 'nuevo' | 'actualizado' | 'ignorado' | 'eliminado';
  campos: string[]; // etiquetas de los campos que cambian
  previamenteEliminado?: boolean; // alta que ya existió y se eliminó en la app
}

// Resumen de cambios e incongruencias de un aeropuerto al importar un GRPlugin.
export interface PrevisualizacionIcao {
  icao: string;
  nuevos: number;
  actualizados: number;
  ignorados: number;
  eliminados: number;
  cambios: CambioStandImportacion[];
  incongruencias: IncongruenciaImportacion[];
}

// Listado de cambios e incongruencias antes de aplicar un fichero GRPlugin.
export interface PrevisualizacionGrPlugin {
  estrategia: EstrategiaFusion;
  porIcao: PrevisualizacionIcao[];
}

// Diff entre el AIP recién cargado y el estado guardado del aeropuerto.
export interface RevisionAip {
  icao: string;
  standsAip: number;
  standsActuales: number;
  modificados: StandModificadoAip[];
  altas: StandAIP[]; // en el AIP nuevo y no están en el estado (incluye eliminados previamente)
  altasPreviamenteEliminadas: string[]; // designadores de altas que ya existieron y se eliminaron
  bajas: Array<{ id: string; designador: string }>; // venían del AIP y ya no están
  // Texto condicional que no se puede descifrar: se omite y se avisa.
  noDescifrables: IncompatibilidadNoDescifrable[];
  // Ajustes y omisiones de MAX ACFT en el AIP nuevo.
  maxAcftAjustes: AjusteMaxAcft[];
  // Diferencias entre el AIP y el GRPlugin guardado (prevalece el AIP).
  incongruencias: IncongruenciaImportacion[];
}

// Cambios marcados para aplicar por el usuario.
export interface SeleccionRevisionAip {
  campos: Array<{ id: string; campos: CampoAip[] }>;
  // Claves de alta: designador + rampa si viene especificada (o solo designador).
  altas: string[];
  bajas: string[]; // ids
  // Ediciones de los stands nuevos antes de importarlos.
  ediciones?: EdicionStandAip[];
  // Ediciones de los valores AIP de campos modificados antes de aplicarlos.
  edicionesCampos?: EdicionCampoAip[];
}

export interface ResultadoRevision {
  icao: string;
  aplicados: number; // campos aplicados
  altas: number;
  bajas: number;
  descartados: number; // cambios detectados sin aplicar
  stands: Stand[];
}

// Resumen de los cambios detectados en una revisión del AIP (sin los datos completos).
export interface ResumenCambiosAip {
  modificados: number; // stands con campos modificados
  campos: number;
  altas: number;
  altasPreviamenteEliminadas: number;
  bajas: number;
  noDescifrables: number; // textos condicionales omitidos
  maxAcftAjustes: number; // ajustes u omisiones de MAX ACFT
}

// Estado de la comprobación del AIP de un aeropuerto sin modificar sus datos.
export type EstadoComprobacionAip = 'cambios' | 'sin-cambios' | 'sin-url' | 'sin-datos' | 'error';

export interface ResultadoComprobacionAip {
  icao: string;
  nombre: string;
  fir: CodigoFir | null;
  estado: EstadoComprobacionAip;
  mensaje: string;
  stands: number; // stands guardados en la app
  standsAip?: number; // stands del AIP descargado
  cambios?: ResumenCambiosAip;
}

export interface ResultadoComprobacionAipTodos {
  fecha: string; // ISO 8601
  resultados: ResultadoComprobacionAip[];
}

export type EstrategiaFusion = 'reemplazar' | 'fusionar' | 'solo-nuevos';

// Análisis de un fichero GRPlugin antes de aplicar la fusión.
export interface AnalisisGrPlugin {
  id: string;
  fichero: string;
  bloques: number;
  icaos: Array<{ icao: string; cantidad: number }>;
  avisos: AvisoParseo[];
  errores: AvisoParseo[];
}

export interface ResultadoImportacionIcao {
  icao: string;
  nuevos: number;
  actualizados: number;
  ignorados: number;
  eliminados: number;
}

export interface ResultadoImportacion {
  estrategia: EstrategiaFusion;
  porIcao: ResultadoImportacionIcao[];
  // Diferencias de medidas (WINGSPAN/LENGTH/HEIGHT) entre el GRPlugin y lo existente.
  avisos: AvisoParseo[];
}

// Estado de los stands guardados en disco de un aeropuerto.
export interface ResultadoCarga {
  icao: string;
  stands: Stand[];
  hayDatos: boolean;
}

// Entrada del historial de versiones de un aeropuerto (copia anterior a un cambio).
export interface EntradaHistorial {
  id: string;
  fecha: string; // ISO 8601
  motivo: string; // cambio que se hizo después de esta copia
  stands: number;
}

export type TipoMovimientoHistorial = 'guardado' | 'deshecho' | 'restaurado';

// Movimiento del histórico de un aeropuerto: un guardado, un deshacer o una restauración.
export interface MovimientoHistorial {
  id: string;
  fecha: string; // ISO 8601
  tipo: TipoMovimientoHistorial;
  motivo: string;
  stands: number;
}

// Resultado de restaurar una versión o deshacer el último cambio.
export interface ResultadoHistorialRestaurado {
  icao: string;
  entrada: EntradaHistorial;
  stands: Stand[];
}

// Configuración global de la aplicación (se conserva entre ejecuciones).
export interface Configuracion {
  carpetaExportacion: string | null; // null hasta que el usuario elige una carpeta
  carpetaGrPlugin: string | null; // última carpeta elegida al importar un GRPlugin
  carpetaAip: string | null; // última carpeta elegida al cargar un AIP desde archivo
  capasOsm: CapaOsmId[]; // capas de aeropuerto de OpenStreetMap activas
}

// Resultado de una exportación a GRPlugin.
export interface ResultadoExportacion {
  icao: string;
  fichero: string; // nombre con marca de tiempo
  ruta: string; // ruta completa del fichero con marca de tiempo
  rutaLatest: string; // ruta completa de {ICAO}-stands-latest.txt
  carpetaExportacion: string; // carpeta raíz elegida para las exportaciones
  stands: number;
}

// Aeropuerto con stands guardados que se puede elegir en la exportación conjunta.
export interface AeropuertoExportable {
  icao: string;
  nombre: string;
  fir: CodigoFir | null; // null si no está en el catálogo (aeropuerto importado)
  stands: number;
  problema: string | null; // error al leer stands.json, si lo hay
}

// Resultado de exportar varios aeropuertos en un único GRpluginStands.txt.
export interface ResultadoExportacionConjunto {
  fichero: string; // nombre con marca de tiempo
  ruta: string; // ruta completa del fichero con marca de tiempo
  rutaLatest: string; // ruta completa de GRpluginStands-latest.txt
  carpetaExportacion: string; // carpeta raíz elegida para las exportaciones
  icaos: string[];
  stands: number;
}

// API que el preload expone en window.standdeck.
export interface ApiStandDeck {
  obtenerAeropuertos: () => Promise<Aeropuerto[]>;
  editarAeropuerto: (icao: string, datos: DatosAeropuerto) => Promise<Aeropuerto[]>;
  crearAeropuerto: (icao: string, datos: DatosAeropuerto) => Promise<Aeropuerto[]>;
  cargarStands: (icao: string) => Promise<ResultadoCarga>;
  cargarAipUrl: (icao: string, urls: string[]) => Promise<ResultadoCargaAip>;
  obtenerUrlsAip: (icao: string) => Promise<string[]>;
  cargarAipArchivo: (icao: string) => Promise<ResultadoCargaAip | null>;
  importarGrPlugin: () => Promise<AnalisisGrPlugin | null>;
  previsualizarGrPlugin: (
    idAnalisis: string,
    icaos: string[],
    estrategia: EstrategiaFusion,
  ) => Promise<PrevisualizacionGrPlugin>;
  aplicarGrPlugin: (
    idAnalisis: string,
    icaos: string[],
    estrategia: EstrategiaFusion,
  ) => Promise<ResultadoImportacion>;
  guardarStands: (icao: string, stands: Stand[], motivo?: string) => Promise<void>;
  obtenerHistorial: (icao: string) => Promise<EntradaHistorial[]>;
  obtenerMovimientosHistorial: (icao: string) => Promise<MovimientoHistorial[]>;
  restaurarHistorial: (icao: string, id: string) => Promise<ResultadoHistorialRestaurado>;
  deshacerUltimoCambio: (icao: string) => Promise<ResultadoHistorialRestaurado>;
  eliminarHistorial: (icao: string) => Promise<void>;
  exportarGrPlugin: (icao: string) => Promise<ResultadoExportacion | null>;
  listarAeropuertosExportables: () => Promise<AeropuertoExportable[]>;
  exportarVariosGrPlugin: (icaos: string[]) => Promise<ResultadoExportacionConjunto | null>;
  comprobarAipTodos: () => Promise<ResultadoComprobacionAipTodos>;
  obtenerConfiguracion: () => Promise<Configuracion>;
  seleccionarCarpetaExportacion: () => Promise<Configuracion | null>;
  guardarCapasOsm: (capas: CapaOsmId[]) => Promise<Configuracion>;
  obtenerCapasOsm: (icao: string, limites: LimitesOsm) => Promise<RespuestaCapasOsm>;
  aplicarRevisionAip: (idRevision: string, seleccion: SeleccionRevisionAip) => Promise<ResultadoRevision>;
  descartarRevisionAip: (idRevision: string) => Promise<void>;
  resetearAeropuerto: (icao: string) => Promise<void>;
  eliminarAeropuerto: (icao: string) => Promise<Aeropuerto[]>;
  abrirCarpetaDatos: (icao?: string) => Promise<void>;
  copiarAlPortapapeles: (texto: string) => Promise<void>;
  aircraftDb: AircraftDbApi;
}
