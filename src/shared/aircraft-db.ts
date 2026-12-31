// Base de datos de características de aeronaves de la FAA (Aircraft
// Characteristics Database): modelo, utilidades puras de parseo y comparación
// de versiones. La descarga y el acceso a disco viven en src/main/aircraft-db.ts.
import type { MotivoAjusteMaxAcft, Stand, StandAIP } from './types';
import { RADIO_POR_DEFECTO, USOS } from './defaults';
import { emparejarStands } from './emparejamiento';

export interface AircraftCharacteristics {
  icaoCode: string;
  manufacturer: string;
  model: string;
  wingspanM: number | null; // sin winglets
  wingspanWithWingletsM: number | null; // con winglets, si existe
  lengthM: number | null;
  tailHeightM: number | null;
  wtcIcao: 'L' | 'M' | 'H' | 'J' | null;
  wtcFaa: string | null;
  mtowKg: number | null;
  approachSpeedKt: number | null;
  sourceVersion: string; // fecha "Last updated" de la FAA
}

export type AircraftDatabase = Record<string, AircraftCharacteristics>;

export interface VersionInfo {
  fechaActualizacion: string; // fecha ISO (YYYY-MM-DD) de "Last updated"
  urlDescarga: string;
  etag?: string;
  lastModified?: string;
}

export interface ResultadoComprobacionVersion {
  hayActualizacion: boolean;
  versionRemota: VersionInfo;
  versionLocal: VersionInfo | null;
}

// Aviso que el proceso principal envía al renderer cuando hay una versión nueva.
export interface AvisoActualizacionAircraftDb {
  versionRemota: VersionInfo;
  versionLocal: VersionInfo | null;
}

// Estado de la base de datos de aeronaves que se muestra en la barra de herramientas.
export interface EstadoBaseAeronaves {
  fechaLocal: string | null; // fecha ISO de la FAA en la base local
  fechaRemota: string | null; // fecha ISO de la última versión publicada por la FAA
  hayActualizacion: boolean;
  actualizada?: boolean; // la base se acaba de descargar o actualizar
  error?: string; // fallo al descargar o al comprobar la versión
}

// Resumen de una base local: número de aeronaves y fecha de la versión FAA.
export interface ResumenBaseAeronaves {
  registros: number;
  fecha: string | null;
}

// Resultado de exportar la base de aeronaves actual a un archivo JSON.
export interface ResultadoExportacionAeronaves {
  ruta: string;
  fichero: string;
  registros: number;
}

export function resumirBaseAeronaves(db: AircraftDatabase | null): ResumenBaseAeronaves {
  if (db === null) return { registros: 0, fecha: null };
  const aeronaves = Object.values(db);
  let fecha: string | null = null;
  for (const aeronave of aeronaves) {
    if (typeof aeronave.sourceVersion === 'string' && aeronave.sourceVersion.trim() !== '') {
      fecha = aeronave.sourceVersion.trim();
      break;
    }
  }
  return { registros: aeronaves.length, fecha };
}

// Datos editables de una aeronave. El código ICAO y la versión de origen no se
// cambian desde la edición.
export interface DatosEdicionAeronave {
  icaoCode: string;
  manufacturer: string;
  model: string;
  wingspanM: number | null;
  wingspanWithWingletsM: number | null;
  lengthM: number | null;
  tailHeightM: number | null;
  wtcIcao: 'L' | 'M' | 'H' | 'J' | null;
  wtcFaa: string | null;
  mtowKg: number | null;
  approachSpeedKt: number | null;
}

// Cambios locales sobre la base de aeronaves (FAA + suplemento): ediciones por
// código ICAO y códigos eliminados. Solo se usa para migrar archivos antiguos.
export interface AjustesBaseAeronaves {
  ediciones: Record<string, AircraftCharacteristics>;
  eliminados: string[];
}

// Campos que se comparan cuando la FAA trae datos de un código que ya existe.
export const CAMPOS_COMPARACION_AERONAVE = [
  { campo: 'manufacturer', etiqueta: 'Fabricante' },
  { campo: 'model', etiqueta: 'Modelo' },
  { campo: 'wingspanM', etiqueta: 'Envergadura sin winglets' },
  { campo: 'wingspanWithWingletsM', etiqueta: 'Envergadura con winglets' },
  { campo: 'lengthM', etiqueta: 'Longitud' },
  { campo: 'tailHeightM', etiqueta: 'Altura de cola' },
  { campo: 'wtcIcao', etiqueta: 'WTC ICAO' },
  { campo: 'wtcFaa', etiqueta: 'WTC FAA' },
  { campo: 'mtowKg', etiqueta: 'MTOW' },
  { campo: 'approachSpeedKt', etiqueta: 'Velocidad de aproximación' },
] as const;

export type CampoRevisionAeronave = (typeof CAMPOS_COMPARACION_AERONAVE)[number]['campo'];

// Diferencia pendiente de revisar: la FAA propone otros datos para una
// aeronave que ya existe en la base del programa.
export interface RevisionAeronave {
  icaoCode: string;
  propuesta: AircraftCharacteristics;
  campos: CampoRevisionAeronave[];
  version: string;
}

// Archivo único de la base de aeronaves del programa. Incluye la versión FAA,
// la versión pospuesta, las aeronaves activas, las eliminadas (se conservan) y
// las diferencias de la FAA pendientes de revisar.
export const FORMATO_ARCHIVO_AERONAVES = 2;

export interface BaseAeronavesArchivo {
  formato: typeof FORMATO_ARCHIVO_AERONAVES;
  version: VersionInfo | null;
  pospuesta: VersionInfo | null;
  aeronaves: AircraftDatabase;
  eliminadas: AircraftDatabase;
  revisiones: Record<string, RevisionAeronave>;
}

// Resultado de integrar una descarga de la FAA en la base del programa.
export interface ResultadoIntegracionFaa {
  archivo: BaseAeronavesArchivo;
  nuevas: string[];
  revisadas: string[];
  sinCambios: number;
  conservadas: string[];
  eliminadasIgnoradas: string[];
}

const MAX_TEXTO_AERONAVE = 120;
const MAX_MEDIDA_M = 1000;
const MAX_MTOW_KG = 10_000_000;
const MAX_VELOCIDAD_KT = 1000;

function normalizarTextoAeronave(valor: unknown, etiqueta: string): string {
  if (typeof valor !== 'string') throw new Error(`${etiqueta} no válido`);
  const texto = valor.replace(/\s+/g, ' ').trim();
  if (texto.length > MAX_TEXTO_AERONAVE) {
    throw new Error(`${etiqueta} no puede superar ${MAX_TEXTO_AERONAVE} caracteres`);
  }
  return texto;
}

function normalizarNumeroAeronave(
  valor: unknown,
  etiqueta: string,
  maximo: number,
  decimales: number,
): number | null {
  if (valor === null || valor === undefined) return null;
  if (typeof valor !== 'number' || !Number.isFinite(valor)) {
    throw new Error(`${etiqueta} debe ser un número`);
  }
  if (valor <= 0) throw new Error(`${etiqueta} debe ser mayor que 0`);
  if (valor > maximo) throw new Error(`${etiqueta} no puede superar ${maximo}`);
  const factor = 10 ** decimales;
  return Math.round(valor * factor) / factor;
}

// Valida y normaliza los datos editables de una aeronave. Lanza un error con
// un mensaje en español si algún campo no es válido.
export function validarDatosEdicionAeronave(valor: unknown): DatosEdicionAeronave {
  if (typeof valor !== 'object' || valor === null || Array.isArray(valor)) {
    throw new Error('Datos de la aeronave no válidos');
  }
  const registro = valor as Record<string, unknown>;
  const icaoCode = typeof registro['icaoCode'] === 'string' ? registro['icaoCode'].trim().toUpperCase() : '';
  if (icaoCode === '' || icaoCode.length > 16) throw new Error('Código ICAO no válido');
  const manufacturer = normalizarTextoAeronave(registro['manufacturer'] ?? '', 'Fabricante');
  const model = normalizarTextoAeronave(registro['model'] ?? '', 'Modelo');
  if (manufacturer === '' && model === '') throw new Error('Escribe el fabricante o el modelo');

  const wtcBruto = registro['wtcIcao'];
  let wtcIcao: 'L' | 'M' | 'H' | 'J' | null = null;
  if (wtcBruto !== null && wtcBruto !== undefined && wtcBruto !== '') {
    wtcIcao = normalizarWtcIcao(wtcBruto);
    if (wtcIcao === null) throw new Error('El WTC ICAO debe ser L, M, H o J');
  }

  const wtcFaaBruto = registro['wtcFaa'];
  let wtcFaa: string | null = null;
  if (wtcFaaBruto !== null && wtcFaaBruto !== undefined) {
    if (typeof wtcFaaBruto !== 'string') throw new Error('El WTC FAA no es válido');
    const texto = wtcFaaBruto.trim();
    if (texto.length > 40) throw new Error('El WTC FAA no puede superar 40 caracteres');
    wtcFaa = texto === '' ? null : texto;
  }

  return {
    icaoCode,
    manufacturer,
    model,
    wingspanM: normalizarNumeroAeronave(
      registro['wingspanM'],
      'La envergadura sin winglets',
      MAX_MEDIDA_M,
      2,
    ),
    wingspanWithWingletsM: normalizarNumeroAeronave(
      registro['wingspanWithWingletsM'],
      'La envergadura con winglets',
      MAX_MEDIDA_M,
      2,
    ),
    lengthM: normalizarNumeroAeronave(registro['lengthM'], 'La longitud', MAX_MEDIDA_M, 2),
    tailHeightM: normalizarNumeroAeronave(
      registro['tailHeightM'],
      'La altura de cola',
      MAX_MEDIDA_M,
      2,
    ),
    wtcIcao,
    wtcFaa,
    mtowKg: normalizarNumeroAeronave(registro['mtowKg'], 'El MTOW', MAX_MTOW_KG, 0),
    approachSpeedKt: normalizarNumeroAeronave(
      registro['approachSpeedKt'],
      'La velocidad de aproximación',
      MAX_VELOCIDAD_KT,
      1,
    ),
  };
}

// Valida el fichero de cambios locales. Tolera entradas dañadas y devuelve null
// solo si la estructura general no es válida.
export function normalizarAjustesAeronaves(valor: unknown): AjustesBaseAeronaves | null {
  if (typeof valor !== 'object' || valor === null || Array.isArray(valor)) return null;
  const registro = valor as Record<string, unknown>;
  const ediciones: Record<string, AircraftCharacteristics> = {};
  const brutoEdiciones = registro['ediciones'];
  if (brutoEdiciones !== undefined) {
    if (typeof brutoEdiciones !== 'object' || brutoEdiciones === null || Array.isArray(brutoEdiciones)) {
      return null;
    }
    for (const [codigo, dato] of Object.entries(brutoEdiciones as Record<string, unknown>)) {
      try {
        const datos = validarDatosEdicionAeronave(dato);
        const clave = codigo.trim().toUpperCase();
        if (clave === '' || datos.icaoCode !== clave) continue;
        const registroDato = dato as Record<string, unknown>;
        const sourceVersion =
          typeof registroDato['sourceVersion'] === 'string' ? registroDato['sourceVersion'].trim() : '';
        ediciones[clave] = { ...datos, icaoCode: clave, sourceVersion };
      } catch {
        // Entrada dañada: se ignora.
      }
    }
  }
  const eliminados: string[] = [];
  const brutoEliminados = registro['eliminados'];
  if (brutoEliminados !== undefined) {
    if (!Array.isArray(brutoEliminados)) return null;
    for (const codigo of brutoEliminados) {
      if (typeof codigo !== 'string') continue;
      const clave = codigo.trim().toUpperCase();
      if (clave !== '' && !eliminados.includes(clave)) eliminados.push(clave);
    }
  }
  return { ediciones, eliminados };
}

// Aplica los cambios locales a una copia de la base. Los borrados se aplican
// primero; una edición nunca revive un código eliminado.
export function aplicarAjustesAeronaves(
  db: AircraftDatabase,
  ajustes: AjustesBaseAeronaves,
): AircraftDatabase {
  const resultado: AircraftDatabase = { ...db };
  for (const codigo of ajustes.eliminados) delete resultado[codigo];
  for (const [codigo, datos] of Object.entries(ajustes.ediciones)) {
    if (ajustes.eliminados.includes(codigo)) continue;
    resultado[codigo] = { ...datos, icaoCode: codigo };
  }
  return resultado;
}

// --- Archivo único de la base de aeronaves ----------------------------------

function esMapaAeronavesValido(valor: unknown): valor is AircraftDatabase {
  if (typeof valor !== 'object' || valor === null || Array.isArray(valor)) return false;
  return Object.entries(valor as Record<string, unknown>).every(([codigo, dato]) => {
    if (typeof dato !== 'object' || dato === null || Array.isArray(dato)) return false;
    return (dato as Record<string, unknown>)['icaoCode'] === codigo;
  });
}

function esCampoRevisionValido(valor: unknown): valor is CampoRevisionAeronave {
  return CAMPOS_COMPARACION_AERONAVE.some(({ campo }) => campo === valor);
}

// Valida y normaliza el archivo único leído de disco o recibido por IPC.
// Devuelve null si la estructura general no es válida.
export function normalizarArchivoAeronaves(valor: unknown): BaseAeronavesArchivo | null {
  if (typeof valor !== 'object' || valor === null || Array.isArray(valor)) return null;
  const registro = valor as Record<string, unknown>;
  if (registro['formato'] !== FORMATO_ARCHIVO_AERONAVES) return null;
  const aeronaves = registro['aeronaves'];
  const eliminadas = registro['eliminadas'];
  if (!esMapaAeronavesValido(aeronaves) || !esMapaAeronavesValido(eliminadas)) return null;
  for (const codigo of Object.keys(eliminadas)) {
    if (aeronaves[codigo] !== undefined) return null;
  }
  let version: VersionInfo | null = null;
  const brutoVersion = registro['version'];
  if (brutoVersion !== null && brutoVersion !== undefined) {
    version = normalizarVersionInfo(brutoVersion);
    if (version === null) return null;
  }
  let pospuesta: VersionInfo | null = null;
  const brutoPospuesta = registro['pospuesta'];
  if (brutoPospuesta !== null && brutoPospuesta !== undefined) {
    pospuesta = normalizarVersionInfo(brutoPospuesta);
    if (pospuesta === null) return null;
  }
  const brutoRevisiones = registro['revisiones'];
  if (typeof brutoRevisiones !== 'object' || brutoRevisiones === null || Array.isArray(brutoRevisiones)) {
    return null;
  }
  const revisiones: Record<string, RevisionAeronave> = {};
  for (const [codigo, bruto] of Object.entries(brutoRevisiones as Record<string, unknown>)) {
    if (typeof bruto !== 'object' || bruto === null || Array.isArray(bruto)) return null;
    const dato = bruto as Record<string, unknown>;
    if (dato['icaoCode'] !== codigo) return null;
    if (!esMapaAeronavesValido({ [codigo]: dato['propuesta'] })) return null;
    const camposBrutos = dato['campos'];
    if (!Array.isArray(camposBrutos) || !camposBrutos.every(esCampoRevisionValido)) return null;
    if (typeof dato['version'] !== 'string' || dato['version'].trim() === '') return null;
    revisiones[codigo] = {
      icaoCode: codigo,
      propuesta: { ...(dato['propuesta'] as AircraftCharacteristics) },
      campos: [...camposBrutos],
      version: dato['version'].trim(),
    };
  }
  return {
    formato: FORMATO_ARCHIVO_AERONAVES,
    version,
    pospuesta,
    aeronaves: { ...aeronaves },
    eliminadas: { ...eliminadas },
    revisiones,
  };
}

export function esBaseAeronavesArchivo(valor: unknown): valor is BaseAeronavesArchivo {
  return normalizarArchivoAeronaves(valor) !== null;
}

// Campos en los que difieren dos fichas de una misma aeronave. La versión de
// origen no se compara: no es un dato de la aeronave.
export function camposDiferentesEntreAeronaves(
  actual: AircraftCharacteristics,
  propuesta: AircraftCharacteristics,
): CampoRevisionAeronave[] {
  const campos: CampoRevisionAeronave[] = [];
  for (const { campo } of CAMPOS_COMPARACION_AERONAVE) {
    const valorActual = actual[campo];
    const valorPropuesto = propuesta[campo];
    const iguales =
      typeof valorActual === 'string' && typeof valorPropuesto === 'string'
        ? valorActual.trim() === valorPropuesto.trim()
        : valorActual === valorPropuesto;
    if (!iguales) campos.push(campo);
  }
  return campos;
}

// Crea el archivo único a partir de una base completa y los ajustes antiguos
// (ediciones y códigos eliminados). Los eliminados se conservan en el archivo.
export function crearArchivoAeronavesInicial(
  dbCompleta: AircraftDatabase,
  ajustes: AjustesBaseAeronaves,
  version: VersionInfo | null,
  pospuesta: VersionInfo | null = null,
): BaseAeronavesArchivo {
  const aeronaves = aplicarAjustesAeronaves(dbCompleta, ajustes);
  const eliminadas: AircraftDatabase = {};
  for (const codigo of ajustes.eliminados) {
    const registro = ajustes.ediciones[codigo] ?? dbCompleta[codigo];
    if (registro !== undefined) eliminadas[codigo] = { ...registro, icaoCode: codigo };
  }
  return {
    formato: FORMATO_ARCHIVO_AERONAVES,
    version,
    pospuesta,
    aeronaves,
    eliminadas,
    revisiones: {},
  };
}

// Integra una descarga de la FAA en la base del programa:
//   - Código nuevo: se añade automáticamente.
//   - Código existente con datos distintos: queda pendiente de revisar y no se
//     pisa el dato actual.
//   - Código existente con los mismos datos: no cambia (solo la versión).
//   - Código eliminado por el usuario: se mantiene eliminado.
//   - Código que ya no está en la FAA: se conserva en la base del programa.
export function integrarFaaEnArchivo(
  archivo: BaseAeronavesArchivo,
  faa: AircraftDatabase,
  version: VersionInfo,
): ResultadoIntegracionFaa {
  const aeronaves: AircraftDatabase = { ...archivo.aeronaves };
  const eliminadas: AircraftDatabase = { ...archivo.eliminadas };
  const revisiones: Record<string, RevisionAeronave> = {};
  const nuevas: string[] = [];
  const revisadas: string[] = [];
  const eliminadasIgnoradas: string[] = [];
  let sinCambios = 0;
  const codigosFaa = new Set(Object.keys(faa));

  for (const [codigo, propuesta] of Object.entries(faa)) {
    if (eliminadas[codigo] !== undefined) {
      eliminadasIgnoradas.push(codigo);
      continue;
    }
    const actual = aeronaves[codigo];
    if (actual === undefined) {
      aeronaves[codigo] = { ...propuesta, icaoCode: codigo };
      nuevas.push(codigo);
      continue;
    }
    const campos = camposDiferentesEntreAeronaves(actual, propuesta);
    if (campos.length === 0) {
      sinCambios += 1;
      if (actual.sourceVersion !== propuesta.sourceVersion) {
        aeronaves[codigo] = { ...actual, sourceVersion: propuesta.sourceVersion };
      }
      continue;
    }
    revisiones[codigo] = {
      icaoCode: codigo,
      propuesta: { ...propuesta, icaoCode: codigo },
      campos,
      version: version.fechaActualizacion,
    };
    revisadas.push(codigo);
  }

  const conservadas: string[] = [];
  for (const codigo of Object.keys(aeronaves)) {
    if (!codigosFaa.has(codigo)) conservadas.push(codigo);
  }

  return {
    archivo: {
      formato: FORMATO_ARCHIVO_AERONAVES,
      version,
      pospuesta: null,
      aeronaves,
      eliminadas,
      revisiones,
    },
    nuevas,
    revisadas,
    sinCambios,
    conservadas,
    eliminadasIgnoradas,
  };
}

// Aplica los datos propuestos por la FAA y quita la revisión pendiente.
export function aplicarRevisionAeronave(
  archivo: BaseAeronavesArchivo,
  icao: string,
): BaseAeronavesArchivo {
  const codigo = icao.trim().toUpperCase();
  const revision = archivo.revisiones[codigo];
  if (revision === undefined) return archivo;
  const revisiones: Record<string, RevisionAeronave> = { ...archivo.revisiones };
  delete revisiones[codigo];
  if (archivo.eliminadas[codigo] !== undefined) return { ...archivo, revisiones };
  return {
    ...archivo,
    aeronaves: {
      ...archivo.aeronaves,
      [codigo]: { ...revision.propuesta, icaoCode: codigo },
    },
    revisiones,
  };
}

// Descarta los datos propuestos por la FAA y conserva el dato actual.
export function descartarRevisionAeronave(
  archivo: BaseAeronavesArchivo,
  icao: string,
): BaseAeronavesArchivo {
  const codigo = icao.trim().toUpperCase();
  if (archivo.revisiones[codigo] === undefined) return archivo;
  const revisiones: Record<string, RevisionAeronave> = { ...archivo.revisiones };
  delete revisiones[codigo];
  return { ...archivo, revisiones };
}

// API de la base de datos de aeronaves expuesta en window.standdeck.aircraftDb
// (y como alias en window.api.aircraftDb).
export interface AircraftDbApi {
  get: () => Promise<AircraftDatabase | null>;
  estado: () => Promise<EstadoBaseAeronaves | null>;
  checkUpdate: () => Promise<ResultadoComprobacionVersion>;
  update: () => Promise<AircraftDatabase>;
  editar: (datos: DatosEdicionAeronave) => Promise<AircraftCharacteristics>;
  eliminar: (icaoCode: string) => Promise<void>;
  revisiones: () => Promise<RevisionAeronave[]>;
  revisar: (icaoCode: string, aplicar: boolean) => Promise<AircraftDatabase>;
  exportar: () => Promise<ResultadoExportacionAeronaves | null>;
  postpone: (version: VersionInfo) => Promise<void>;
  onUpdateAvailable: (callback: (aviso: AvisoActualizacionAircraftDb) => void) => void;
  onEstado: (callback: (estado: EstadoBaseAeronaves) => void) => void;
}

export const PIE_A_METRO = 0.3048;
export const LIBRA_A_KG = 0.453592;

const MESES_FAA: Readonly<Record<string, string>> = {
  january: '01',
  jan: '01',
  february: '02',
  feb: '02',
  march: '03',
  mar: '03',
  april: '04',
  apr: '04',
  may: '05',
  june: '06',
  jun: '06',
  july: '07',
  jul: '07',
  august: '08',
  aug: '08',
  september: '09',
  sep: '09',
  sept: '09',
  october: '10',
  oct: '10',
  november: '11',
  nov: '11',
  december: '12',
  dec: '12',
};

// --- Conversiones de unidades ----------------------------------------------

function redondear(valor: number, decimales: number): number {
  const factor = 10 ** decimales;
  return Math.round((valor + Number.EPSILON) * factor) / factor;
}

export function piesAMetros(pies: number): number {
  return redondear(pies * PIE_A_METRO, 2);
}

export function librasAKilogramos(libras: number): number {
  return Math.round(libras * LIBRA_A_KG);
}

// --- Fechas y versiones -----------------------------------------------------

function fechaIsoValida(anio: number, mes: number, dia: number): string | null {
  if (!Number.isInteger(anio) || !Number.isInteger(mes) || !Number.isInteger(dia)) return null;
  if (mes < 1 || mes > 12 || dia < 1 || dia > 31) return null;
  const fecha = new Date(Date.UTC(anio, mes - 1, dia));
  if (
    fecha.getUTCFullYear() !== anio ||
    fecha.getUTCMonth() !== mes - 1 ||
    fecha.getUTCDate() !== dia
  ) {
    return null;
  }
  const dos = (numero: number): string => String(numero).padStart(2, '0');
  return `${String(anio).padStart(4, '0')}-${dos(mes)}-${dos(dia)}`;
}

export function esFechaIsoValida(texto: string | null | undefined): boolean {
  if (typeof texto !== 'string') return false;
  const coincidencia = /^(\d{4})-(\d{2})-(\d{2})$/.exec(texto.trim());
  if (coincidencia === null) return false;
  return fechaIsoValida(Number(coincidencia[1]), Number(coincidencia[2]), Number(coincidencia[3])) !== null;
}

// Extrae la fecha de "Last updated: Tuesday, January 7, 2025" de la página de la FAA.
export function parsearFechaActualizacionFaa(html: string): string | null {
  const texto = html
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/\s+/g, ' ');
  const iso = /last\s+updated\s*:?\s*(\d{4})-(\d{2})-(\d{2})/i.exec(texto);
  if (iso !== null) return fechaIsoValida(Number(iso[1]), Number(iso[2]), Number(iso[3]));
  const largo =
    /last\s+updated\s*:?\s*(?:[A-Za-z]+\.?,?\s+)?([A-Za-z]+)\.?\s+(\d{1,2}),?\s+(\d{4})/i.exec(texto);
  if (largo === null) return null;
  const mes = MESES_FAA[largo[1].toLowerCase()];
  if (mes === undefined) return null;
  return fechaIsoValida(Number(largo[3]), Number(mes), Number(largo[2]));
}

// Convierte una cabecera HTTP Last-Modified (RFC 1123) a fecha ISO (YYYY-MM-DD).
export function fechaIsoDeCabeceraHttp(valor: string | null | undefined): string | null {
  if (valor === null || valor === undefined || valor.trim() === '') return null;
  const fecha = new Date(valor);
  if (Number.isNaN(fecha.getTime())) return null;
  return fecha.toISOString().slice(0, 10);
}

// Busca en el HTML de la página oficial el enlace al libro Excel. Admite tanto
// un enlace directo .xlsx como el enlace sin extensión /aircraft_data.
export function descubrirUrlDescargaFaa(html: string, urlPagina: string): string | null {
  let mejor: string | null = null;
  let mejorPuntos = 0;
  const patron = /href\s*=\s*(?:"([^"]*)"|'([^']*)')/gi;
  let coincidencia: RegExpExecArray | null;
  while ((coincidencia = patron.exec(html)) !== null) {
    const bruto = (coincidencia[1] ?? coincidencia[2] ?? '').replace(/&amp;/gi, '&').trim();
    if (bruto === '' || /^(mailto|javascript|tel):/i.test(bruto)) continue;
    let url: URL;
    try {
      url = new URL(bruto, urlPagina);
    } catch {
      continue;
    }
    if (url.protocol !== 'http:' && url.protocol !== 'https:') continue;
    const puntos = puntuarUrlDescargaFaa(url);
    if (puntos > mejorPuntos) {
      mejorPuntos = puntos;
      mejor = url.toString();
    }
  }
  return mejor;
}

function puntuarUrlDescargaFaa(url: URL): number {
  const ruta = url.pathname.toLowerCase();
  let puntos = 0;
  if (ruta.endsWith('.xlsx')) puntos += 120;
  else if (ruta.endsWith('.xls')) puntos += 70;
  else if (ruta.includes('aircraft_data')) puntos += 90;
  if (puntos === 0) return 0;
  if (ruta.includes('aircraft-char') || ruta.includes('aircraft_char')) puntos += 20;
  if (url.hostname === 'www.faa.gov' || url.hostname === 'faa.gov') puntos += 10;
  else puntos -= 40;
  return Math.max(puntos, 0);
}

// Valida y normaliza un VersionInfo venido de disco o del renderer.
export function normalizarVersionInfo(valor: unknown): VersionInfo | null {
  if (typeof valor !== 'object' || valor === null || Array.isArray(valor)) return null;
  const registro = valor as Record<string, unknown>;
  const fecha = registro['fechaActualizacion'];
  const url = registro['urlDescarga'];
  if (typeof fecha !== 'string' || fecha.trim() === '') return null;
  if (typeof url !== 'string' || url.trim() === '') return null;
  const version: VersionInfo = { fechaActualizacion: fecha.trim(), urlDescarga: url.trim() };
  const etag = registro['etag'];
  if (typeof etag === 'string' && etag.trim() !== '') version.etag = etag.trim();
  const lastModified = registro['lastModified'];
  if (typeof lastModified === 'string' && lastModified.trim() !== '') {
    version.lastModified = lastModified.trim();
  }
  return version;
}

// ¿La versión remota es más reciente que la local? Se compara por fecha ISO y,
// si coinciden, por ETag. Si no hay fechas válidas se usan ETag o Last-Modified.
export function hayVersionMasReciente(remota: VersionInfo, local: VersionInfo | null): boolean {
  if (local === null) return true;
  const remotaValida = esFechaIsoValida(remota.fechaActualizacion);
  const localValida = esFechaIsoValida(local.fechaActualizacion);
  if (remotaValida && localValida) {
    const fechaRemota = remota.fechaActualizacion.trim();
    const fechaLocal = local.fechaActualizacion.trim();
    if (fechaRemota > fechaLocal) return true;
    if (fechaRemota < fechaLocal) return false;
    if (remota.etag !== undefined && local.etag !== undefined) return remota.etag !== local.etag;
    return false;
  }
  if (remota.etag !== undefined && local.etag !== undefined) return remota.etag !== local.etag;
  if (remota.lastModified !== undefined && local.lastModified !== undefined) {
    return remota.lastModified !== local.lastModified;
  }
  if (remotaValida && !localValida) return true;
  return false;
}

// ¿Las dos versiones son la misma? Se usa para no volver a avisar de una
// versión que el usuario pospuso.
export function mismaVersion(a: VersionInfo, b: VersionInfo): boolean {
  const aValida = esFechaIsoValida(a.fechaActualizacion);
  const bValida = esFechaIsoValida(b.fechaActualizacion);
  if (aValida && bValida && a.fechaActualizacion.trim() !== b.fechaActualizacion.trim()) return false;
  if (a.etag !== undefined && b.etag !== undefined) return a.etag === b.etag;
  if (aValida && bValida) return true;
  return (
    a.lastModified !== undefined &&
    b.lastModified !== undefined &&
    a.lastModified === b.lastModified
  );
}

// --- Parser de filas de la hoja de aeronaves --------------------------------

export interface ColumnasAircraft {
  icaoCode: number;
  manufacturer: number | null;
  model: number | null;
  wingspanSin: number | null;
  wingspanCon: number | null;
  length: number | null;
  tailHeight: number | null;
  wtcIcao: number | null;
  wtcFaa: number | null;
  mtow: number | null;
  approachSpeed: number | null;
}

export interface ResultadoParseoAircraft {
  db: AircraftDatabase;
  avisos: string[];
}

// Minúsculas, sin tildes y solo letras/números separados por espacios.
export function normalizarCabecera(texto: string): string {
  return texto
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function aTexto(valor: unknown): string {
  if (valor === null || valor === undefined) return '';
  if (typeof valor === 'string') return valor.trim();
  if (typeof valor === 'number' || typeof valor === 'boolean') return String(valor);
  return '';
}

export function aNumeroAircraft(valor: unknown): number | null {
  if (typeof valor === 'number') return Number.isFinite(valor) ? valor : null;
  if (typeof valor !== 'string') return null;
  const texto = valor.trim();
  if (texto === '' || /^(n\/?a|tbd|none|null|-+|--)$/i.test(texto)) return null;
  const limpio = texto.replace(/,/g, '').replace(/\s+/g, '');
  const numero = Number(limpio);
  return Number.isFinite(numero) ? numero : null;
}

export function normalizarWtcIcao(valor: unknown): 'L' | 'M' | 'H' | 'J' | null {
  const texto = aTexto(valor).toUpperCase();
  if (texto === 'L' || texto === 'M' || texto === 'H' || texto === 'J') return texto;
  if (texto === 'LIGHT' || texto === 'LIGERO' || texto === 'LIGERA') return 'L';
  if (texto === 'MEDIUM' || texto === 'MEDIO' || texto === 'MEDIA') return 'M';
  if (texto === 'HEAVY' || texto === 'PESADO' || texto === 'PESADA') return 'H';
  if (texto === 'SUPER' || texto === 'JUMBO') return 'J';
  return null;
}

function tieneToken(normalizado: string, ...tokens: string[]): boolean {
  const partes = normalizado.split(' ');
  return tokens.some((token) => partes.includes(token));
}

function elegirColumna(
  cabeceras: readonly string[],
  puntuar: (normalizada: string) => number,
): number | null {
  let mejor: number | null = null;
  let mejorPuntos = 0;
  for (let indice = 0; indice < cabeceras.length; indice += 1) {
    const puntos = puntuar(cabeceras[indice]);
    if (puntos > mejorPuntos) {
      mejorPuntos = puntos;
      mejor = indice;
    }
  }
  return mejor;
}

function esWingspan(normalizada: string): boolean {
  return (
    normalizada.includes('wingspan') ||
    normalizada.includes('envergadura') ||
    (tieneToken(normalizada, 'wing') && tieneToken(normalizada, 'span'))
  );
}

function varianteWingspan(normalizada: string): 'sin' | 'con' | 'plana' {
  const winglet = normalizada.includes('winglet') || normalizada.includes('sharklet');
  if (
    normalizada.includes('without') ||
    /\bsin\b/.test(normalizada) ||
    normalizada.includes('no winglet') ||
    (winglet && /\bw o\b/.test(normalizada))
  ) {
    return 'sin';
  }
  if (winglet && (normalizada.includes('with') || /\bcon\b/.test(normalizada) || /\bw\b/.test(normalizada))) {
    return 'con';
  }
  return 'plana';
}

function detectarColumnas(cabeceras: readonly string[], icaoCode: number): ColumnasAircraft {
  const manufacturer = elegirColumna(cabeceras, (n) => {
    if (n.includes('manufacturer')) return tieneToken(n, 'faa') ? 90 : 100;
    if (n.includes('fabricante')) return 90;
    return 0;
  });
  const model = elegirColumna(cabeceras, (n) => {
    if (!n.includes('model')) return 0;
    if (n === 'model') return 100;
    if (n === 'model faa') return 98;
    if (n.includes('bada')) return 40;
    if (tieneToken(n, 'faa')) return 90;
    return 80;
  });
  const wingspanSin = elegirColumna(cabeceras, (n) => {
    if (!esWingspan(n)) return 0;
    const variante = varianteWingspan(n);
    if (variante === 'sin') return 100;
    if (variante === 'plana') return 90;
    return 0;
  });
  const wingspanCon = elegirColumna(cabeceras, (n) => {
    if (!esWingspan(n)) return 0;
    return varianteWingspan(n) === 'con' ? 100 : 0;
  });
  const length = elegirColumna(cabeceras, (n) => {
    if (n.includes('length') && !n.includes('limit')) return tieneToken(n, 'ft', 'feet') ? 100 : 95;
    if (n.includes('longitud') && !n.includes('limit')) return 90;
    return 0;
  });
  const tailHeight = elegirColumna(cabeceras, (n) => {
    if ((n.includes('tail') && n.includes('height')) || (n.includes('altura') && n.includes('cola'))) {
      return tieneToken(n, 'ft', 'feet') ? 100 : 95;
    }
    return 0;
  });
  const wtcIcao = elegirColumna(cabeceras, (n) => {
    if (n.includes('wtc') && n.includes('icao')) return 100;
    if (n.includes('wake') && n.includes('icao')) return 90;
    if (n.includes('wake') && n.includes('category') && !tieneToken(n, 'faa')) return 70;
    return 0;
  });
  const wtcFaa = elegirColumna(cabeceras, (n) => {
    if (n.includes('wtc') && n.includes('faa')) return 100;
    if (tieneToken(n, 'faa') && (n.includes('weight') || n.includes('wake'))) return 70;
    return 0;
  });
  const mtow = elegirColumna(cabeceras, (n) => {
    if (
      n.includes('malw') ||
      n.includes('landing') ||
      n.includes('aterrizaje') ||
      tieneToken(n, 'ramp', 'taxi')
    ) {
      return 0;
    }
    if (tieneToken(n, 'mtow')) return 100;
    if (n.includes('maximum takeoff weight') || n.includes('max takeoff weight')) return 98;
    if (n.includes('takeoff weight') || n.includes('take off weight') || n.includes('takeoff wt')) return 90;
    if (n.includes('peso') && n.includes('despegue')) return 90;
    return 0;
  });
  const approachSpeed = elegirColumna(cabeceras, (n) => {
    const approach = n.includes('approach') || n.includes('aproximacion') || n.includes('vref');
    if (!approach) return 0;
    const speed = n.includes('speed') || n.includes('velocidad') || n.includes('vref');
    if (!speed) return 0;
    if (tieneToken(n, 'min', 'minimum', 'max', 'maximum', 'minima', 'maxima')) return 0;
    let puntos = 90;
    if (n.includes('vref')) puntos += 5;
    if (n.includes('approach')) puntos += 5;
    return puntos;
  });
  return {
    icaoCode,
    manufacturer,
    model,
    wingspanSin,
    wingspanCon,
    length,
    tailHeight,
    wtcIcao,
    wtcFaa,
    mtow,
    approachSpeed,
  };
}

function puntuarIcaoCode(normalizada: string): number {
  if (normalizada === 'icao code') return 100;
  if (normalizada.includes('icao') && normalizada.includes('code')) return 95;
  if (normalizada.includes('icao') && (normalizada.includes('designator') || normalizada.includes('designador'))) {
    return 90;
  }
  return 0;
}

interface CabeceraDetectada {
  fila: number;
  cabeceras: string[];
  columnas: ColumnasAircraft;
}

function detectarCabecera(filas: readonly (readonly unknown[])[]): CabeceraDetectada {
  const limite = Math.min(filas.length, 30);
  for (let fila = 0; fila < limite; fila += 1) {
    const valores = filas[fila];
    if (!Array.isArray(valores) || valores.length === 0) continue;
    const cabeceras = valores.map((valor) => aTexto(valor));
    const normalizadas = cabeceras.map((cabecera) => normalizarCabecera(cabecera));
    const icaoCode = elegirColumna(normalizadas, puntuarIcaoCode);
    if (icaoCode === null) continue;
    return { fila, cabeceras, columnas: detectarColumnas(normalizadas, icaoCode) };
  }
  throw new Error('No se encontró la columna «ICAO Code» en la hoja de aeronaves');
}

function columnaEnMetros(cabeceraNormalizada: string): boolean {
  if (tieneToken(cabeceraNormalizada, 'ft', 'feet', 'foot', 'pies', 'pie')) return false;
  return tieneToken(cabeceraNormalizada, 'm', 'mts', 'metros', 'metro', 'meter', 'meters');
}

function columnaEnKg(cabeceraNormalizada: string): boolean {
  if (tieneToken(cabeceraNormalizada, 'lb', 'lbs', 'pounds', 'libras', 'libra')) return false;
  return tieneToken(cabeceraNormalizada, 'kg', 'kgs', 'kilos', 'kilogramos', 'kilograms');
}

function convertirLongitud(valor: unknown, enMetros: boolean): number | null {
  const numero = aNumeroAircraft(valor);
  if (numero === null) return null;
  return enMetros ? redondear(numero, 2) : piesAMetros(numero);
}

function convertirPeso(valor: unknown, enKg: boolean): number | null {
  const numero = aNumeroAircraft(valor);
  if (numero === null) return null;
  return enKg ? Math.round(numero) : librasAKilogramos(numero);
}

function textoDeColumna(fila: readonly unknown[], indice: number | null): string {
  if (indice === null) return '';
  return aTexto(fila[indice]);
}

function textoONullDeColumna(fila: readonly unknown[], indice: number | null): string | null {
  const texto = textoDeColumna(fila, indice);
  return texto === '' ? null : texto;
}

export function parsearFilasAircraftDatabase(
  filas: readonly (readonly unknown[])[],
  sourceVersion: string,
): ResultadoParseoAircraft {
  const { fila: filaCabecera, cabeceras, columnas } = detectarCabecera(filas);
  const avisos: string[] = [];
  const columnasEsperadas: ReadonlyArray<{
    indice: Exclude<keyof ColumnasAircraft, 'icaoCode'>;
    nombre: string;
    campo: string;
  }> = [
    { indice: 'manufacturer', nombre: 'Manufacturer', campo: 'manufacturer' },
    { indice: 'model', nombre: 'Model', campo: 'model' },
    { indice: 'wingspanSin', nombre: 'Wingspan (ft)', campo: 'wingspanM' },
    { indice: 'length', nombre: 'Length (ft)', campo: 'lengthM' },
    { indice: 'tailHeight', nombre: 'Tail Height (ft)', campo: 'tailHeightM' },
    { indice: 'wtcIcao', nombre: 'ICAO WTC', campo: 'wtcIcao' },
    { indice: 'wtcFaa', nombre: 'FAA WTC', campo: 'wtcFaa' },
    { indice: 'mtow', nombre: 'MTOW (lb)', campo: 'mtowKg' },
    { indice: 'approachSpeed', nombre: 'Approach Speed (kt)', campo: 'approachSpeedKt' },
  ];
  for (const columna of columnasEsperadas) {
    if (columnas[columna.indice] === null) {
      avisos.push(`No se encontró la columna «${columna.nombre}»; «${columna.campo}» queda como null.`);
    }
  }

  const normalizada = (indice: number | null): string =>
    indice === null ? '' : normalizarCabecera(cabeceras[indice]);
  const enMetros = {
    wingspan: columnaEnMetros(normalizada(columnas.wingspanSin)),
    wingspanCon: columnaEnMetros(normalizada(columnas.wingspanCon)),
    length: columnaEnMetros(normalizada(columnas.length)),
    tailHeight: columnaEnMetros(normalizada(columnas.tailHeight)),
  };
  const mtowEnKg = columnaEnKg(normalizada(columnas.mtow));

  const db: AircraftDatabase = {};
  const avisosWtc = new Set<string>();
  for (let indiceFila = filaCabecera + 1; indiceFila < filas.length; indiceFila += 1) {
    const fila = filas[indiceFila];
    if (!Array.isArray(fila)) continue;
    const icao = aTexto(fila[columnas.icaoCode]).toUpperCase();
    if (icao === '') continue;

    let wtcIcao: 'L' | 'M' | 'H' | 'J' | null = null;
    if (columnas.wtcIcao !== null) {
      const brutoWtc = fila[columnas.wtcIcao];
      wtcIcao = normalizarWtcIcao(brutoWtc);
      const textoWtc = aTexto(brutoWtc);
      if (wtcIcao === null && textoWtc !== '') {
        const clave = textoWtc.toUpperCase();
        if (!avisosWtc.has(clave)) {
          avisosWtc.add(clave);
          avisos.push(`Valor de ICAO WTC no reconocido: «${textoWtc}» (${icao}); se guarda como null.`);
        }
      }
    }

    if (Object.prototype.hasOwnProperty.call(db, icao)) {
      avisos.push(`ICAO duplicado «${icao}»: se conserva la última fila.`);
    }
    db[icao] = {
      icaoCode: icao,
      manufacturer: textoDeColumna(fila, columnas.manufacturer),
      model: textoDeColumna(fila, columnas.model),
      wingspanM:
        columnas.wingspanSin === null
          ? null
          : convertirLongitud(fila[columnas.wingspanSin], enMetros.wingspan),
      wingspanWithWingletsM:
        columnas.wingspanCon === null
          ? null
          : convertirLongitud(fila[columnas.wingspanCon], enMetros.wingspanCon),
      lengthM:
        columnas.length === null ? null : convertirLongitud(fila[columnas.length], enMetros.length),
      tailHeightM:
        columnas.tailHeight === null
          ? null
          : convertirLongitud(fila[columnas.tailHeight], enMetros.tailHeight),
      wtcIcao,
      wtcFaa: textoONullDeColumna(fila, columnas.wtcFaa),
      mtowKg: columnas.mtow === null ? null : convertirPeso(fila[columnas.mtow], mtowEnKg),
      approachSpeedKt: columnas.approachSpeed === null ? null : aNumeroAircraft(fila[columnas.approachSpeed]),
      sourceVersion,
    };
  }

  if (Object.keys(db).length === 0) {
    throw new Error('La hoja de aeronaves no contiene filas con código ICAO');
  }
  return { db, avisos };
}

// Valida que un objeto leído de disco tenga la forma de AircraftDatabase.
export function esBaseDatosAircraft(valor: unknown): valor is AircraftDatabase {
  if (typeof valor !== 'object' || valor === null || Array.isArray(valor)) return false;
  const entradas = Object.entries(valor as Record<string, unknown>);
  if (entradas.length === 0) return false;
  return entradas.every(([codigo, dato]) => {
    if (typeof dato !== 'object' || dato === null || Array.isArray(dato)) return false;
    const registro = dato as Record<string, unknown>;
    return typeof registro['icaoCode'] === 'string' && registro['icaoCode'] === codigo;
  });
}

// --- AIP: uso, envergadura y búsqueda de aeronaves ---------------------------

function normalizarTextoAip(texto: string): string {
  return texto
    .replace(/\u00a0/g, ' ')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toUpperCase();
}

// Deduce las letras de USE a partir de las observaciones (y del MAX ACFT) del AIP.
// HEL / HELICÓPTERO(S) / HELICOPTER(S) → H; GA / AVIACIÓN GENERAL / GENERAL
// AVIATION → P. También cubre los usos de la guía: militar (M), helicópteros
// militares (I), carga (C), negocios (B), aerolíneas (A) y cisternas (T).
export function interpretarUsoAip(texto: string): string {
  if (typeof texto !== 'string' || texto.trim() === '') return '';
  const t = normalizarTextoAip(texto);
  const helicoptero = /\bHEL\b|\bHELICOPTEROS?\b|\bHELICOPTERS?\b/.test(t);
  const militar = /\bMILITAR(?:ES)?\b|\bMILITARY\b|\bMIL\b/.test(t);
  const usos = new Set<string>();
  if (helicoptero) usos.add(militar ? 'I' : 'H');
  else if (militar) usos.add('M');
  if (/\bGA\b|\bAVIACION GENERAL\b|\bGENERAL AVIATION\b/.test(t)) usos.add('P');
  if (/\bAVIACION DE NEGOCIOS\b|\bAVIACION CORPORATIVA\b|\bBUSINESS AVIATION\b/.test(t)) usos.add('B');
  if (/\bCARGA\b|\bCARGO\b/.test(t)) usos.add('C');
  if (/\bAVIACION COMERCIAL\b|\bCOMMERCIAL AVIATION\b|\bAIRLINES?\b/.test(t)) usos.add('A');
  if (/\bTANKERS?\b|\bCISTERNAS?\b/.test(t)) usos.add('T');
  return USOS.filter((uso) => usos.has(uso)).join('');
}

const UNIDAD_METROS = '(?:M(?=\\b|INCOMP\\b)|MTS?\\b|METROS?\\b)';
const PATRON_ENVERGADURA = new RegExp(
  `\\b(?:MAX(?:IM[OA])?\\s+)?(?:WING\\s*SPAN|WINGSPAN|SPAN|ENVERGADURA|DIM(?:ENSION(?:ES)?)?|D)\\b\\s*` +
    `(?:MAX(?:IM[OA])?\\.?)?\\s*(?:[:=]\\s*)?(\\d+(?:[.,]\\d+)?)\\s*${UNIDAD_METROS}`,
);
const PATRON_LONGITUD = new RegExp(
  `\\b(?:MAX(?:IM[OA])?\\.?\\s+)?(?:LENGTH|LEN|LONGITUD|LONITUD|LARGO)\\b\\s*` +
    `(?:MAX(?:IM[OA])?\\.?)?\\s*(?:[:=]\\s*)?(\\d+(?:[.,]\\d+)?)\\s*${UNIDAD_METROS}`,
);
const PATRON_ALTURA = new RegExp(
  `\\b(?:MAX(?:IM[OA])?\\.?\\s+)?(?:HEIGHT|HGT|ALTURA|HIGH|ALTO)\\b\\s*` +
    `(?:MAX(?:IM[OA])?\\.?)?\\s*(?:[:=]\\s*)?(\\d+(?:[.,]\\d+)?)\\s*${UNIDAD_METROS}`,
);

function valorMetros(texto: string | undefined): number | null {
  if (texto === undefined) return null;
  const valor = Number(texto.replace(',', '.'));
  return Number.isFinite(valor) && valor > 0 ? valor : null;
}

// Envergadura en metros indicada en las observaciones: "MAX SPAN 47.57 m",
// "HEL MAX DIM 14 m", "D = 23 m", "Envergadura MAX: 13.03 m", etc. No
// confunde la longitud ("MAX LEN 19.50 m").
export function interpretarWingspanObservaciones(texto: string): number | null {
  if (typeof texto !== 'string' || texto.trim() === '') return null;
  const normalizado = normalizarTextoAip(texto);
  const coincidencia = PATRON_ENVERGADURA.exec(normalizado);
  return coincidencia === null ? null : valorMetros(coincidencia[1]);
}

// Largo en metros indicado en las observaciones o en MAX ACFT: "MAX LEN 19.50 m",
// "Longitud MAX 9 m", "LENGTH: 44.51 m". No confunde la envergadura.
export function interpretarLengthObservaciones(texto: string): number | null {
  if (typeof texto !== 'string' || texto.trim() === '') return null;
  const coincidencia = PATRON_LONGITUD.exec(normalizarTextoAip(texto));
  return coincidencia === null ? null : valorMetros(coincidencia[1]);
}

// Alto en metros indicado en las observaciones o en MAX ACFT: "MAX HEIGHT 8.5 m",
// "MAX HGT: 12 m", "ALTURA MAX 6 m".
export function interpretarHeightObservaciones(texto: string): number | null {
  if (typeof texto !== 'string' || texto.trim() === '') return null;
  const coincidencia = PATRON_ALTURA.exec(normalizarTextoAip(texto));
  return coincidencia === null ? null : valorMetros(coincidencia[1]);
}

// Envergadura en metros indicada en la columna MAX ACFT: "30 m (4)", "23.5 m",
// "D = 23 m". Devuelve null si la celda es un código ICAO o una longitud.
export function interpretarWingspanMaxAcft(texto: string): number | null {
  if (typeof texto !== 'string') return null;
  const normalizado = normalizarTextoAip(texto);
  if (normalizado === '' || /^[-–—]+$/.test(normalizado)) return null;
  const porPalabra = interpretarWingspanObservaciones(normalizado);
  if (porPalabra !== null) return porPalabra;
  if (/\b(?:MAX\\s+)?(?:LEN|LONGITUD|LENGTH)\\b/.test(normalizado)) return null;
  const prefijo = new RegExp(
    `^(?:D|DIAMETRO|DIM(?:ENSION(?:ES)?)?)\\s*(?:MAX(?:IM[OA])?\\.?)?\\s*(?:[:=]\\s*)?(\\d+(?:[.,]\\d+)?)\\s*${UNIDAD_METROS}`,
  ).exec(normalizado);
  if (prefijo !== null) return valorMetros(prefijo[1]);
  const directo = new RegExp(`^(\\d+(?:[.,]\\d+)?)\\s*${UNIDAD_METROS}`).exec(normalizado);
  return directo === null ? null : valorMetros(directo[1]);
}

// Envergadura en metros del AIP para un stand: prioriza MAX SPAN/DIM de las
// observaciones y, si no hay, los metros de MAX ACFT.
export function interpretarWingspanAip(maxAcft: string, observaciones: string): number | null {
  const enObservaciones = interpretarWingspanObservaciones(observaciones);
  return enObservaciones ?? interpretarWingspanMaxAcft(maxAcft);
}

// Largo y alto del AIP: observaciones primero y, si no hay, el texto de MAX ACFT.
export function interpretarLengthAip(maxAcft: string, observaciones: string): number | null {
  return interpretarLengthObservaciones(observaciones) ?? interpretarLengthObservaciones(maxAcft);
}

export function interpretarHeightAip(maxAcft: string, observaciones: string): number | null {
  return interpretarHeightObservaciones(observaciones) ?? interpretarHeightObservaciones(maxAcft);
}

export interface DimensionesAipExplicitas {
  wingspanM: number | null;
  lengthM: number | null;
  heightM: number | null;
}

// Medidas explícitas en metros del AIP para un stand (sin consultar la tabla FAA).
export function interpretarDimensionesAip(maxAcft: string, observaciones: string): DimensionesAipExplicitas {
  return {
    wingspanM: interpretarWingspanAip(maxAcft, observaciones),
    lengthM: interpretarLengthAip(maxAcft, observaciones),
    heightM: interpretarHeightAip(maxAcft, observaciones),
  };
}

// Redondeo a metros al alza (34.11 → 35). El epsilon evita que un entero exacto
// guardado con error de coma flotante suba un metro de más.
export function redondearMetrosAlAlza(valor: number): number {
  if (valor <= 0) return 0;
  return Math.ceil(valor - 1e-9);
}

// Alias que usan los AIP y que no son la clave ICAO de la base. Se buscan en
// mayúsculas y sin guiones: EC-145 → EC145 → EC45, S-70 → S70 → H60.
const ALIAS_CODIGOS_AERONAVES: Readonly<Record<string, string>> = {
  // Airbus Helicopters / Eurocopter / Aérospatiale
  EC120: 'EC20', H120: 'EC20',
  EC130: 'EC30', H130: 'EC30',
  EC135: 'EC35', H135: 'EC35',
  EC145: 'EC45', H145: 'EC45', UH72: 'EC45', UH72A: 'EC45',
  EC155: 'EC55', H155: 'EC55',
  EC175: 'EC75', H175: 'EC75',
  EC225: 'EC25', H225: 'EC25',
  AS332: 'AS32', H215: 'AS32',
  AS350: 'AS50', H125: 'AS50',
  AS355: 'AS55',
  AS360: 'S360', SA360: 'S360',
  AS365: 'AS65',
  SA315: 'LAMA',
  SA316: 'ALO3', SA319: 'ALO3',
  SA330: 'PUMA',
  SA341: 'GAZL', SA342: 'GAZL',
  BO105: 'B105',
  BK117: 'BK17',
  // Aviones anfibios de extinción (el AIP puede escribir CL-215)
  CL215: 'CL2T',
  // AgustaWestland / Leonardo
  AW109: 'A109', A109A: 'A109', A109E: 'A109', A109S: 'A109', AW109E: 'A109', AW109S: 'A109',
  AW119: 'A119',
  AW139: 'A139',
  AW169: 'A169',
  AW189: 'A189',
  AW101: 'EH10', EH101: 'EH10',
  // Bell
  B205: 'UH1', B210: 'UH1', UH1H: 'UH1',
  B206: 'B06', B206B: 'B06', B206L: 'B06', B206L1: 'B06', B206L3: 'B06', B206L4: 'B06',
  // Sikorsky, MD Helicopters, Kaman, Boeing y Schweizer
  S70: 'H60', S70A: 'H60', S70I: 'H60', UH60: 'H60', UH60L: 'H60', UH60M: 'H60',
  MD500: 'H500', MD500E: 'H500', MD530: 'H500', MD530F: 'H500',
  MD520: 'MD52', MD520N: 'MD52',
  MD600: 'MD60',
  MD900: 'EXPL', MD902: 'EXPL',
  K1200: 'KMAX',
  CH46: 'H46', CH47: 'H47', CH53: 'H53S', CH53K: 'H53S',
  S55: 'S55P', S55A: 'S55P', H19: 'S55P',
  S58: 'S58P', H34: 'S58P',
  TH55: 'H269', TH55A: 'H269',
  OH23: 'UH12', UH12B: 'UH12', UH12C: 'UH12', UH12E: 'UH12', UH12E3: 'UH12', UH12E4: 'UH12',
};

function datosFaaDeCodigo(codigo: string, db: AircraftDatabase): AircraftCharacteristics | undefined {
  const normalizado = codigo.toUpperCase().replace(/[^A-Z0-9]/g, '');
  const alias = ALIAS_CODIGOS_AERONAVES[normalizado];
  const candidatos = alias === undefined ? [normalizado] : [normalizado, alias];
  for (const candidato of candidatos) {
    if (Object.prototype.hasOwnProperty.call(db, candidato)) return db[candidato];
  }
  // Algunos AIP añaden "W" (winglets) al código: A320W → A320.
  if (normalizado.length >= 4 && normalizado.endsWith('W')) {
    const base = normalizado.slice(0, -1);
    if (Object.prototype.hasOwnProperty.call(db, base)) return db[base];
  }
  return undefined;
}

// --- MAX ACFT: solo código ICAO o medida en metros ---------------------------

export interface ResultadoNormalizacionMaxAcft {
  valor: string; // valor que se importa ('' si se omite)
  tipo: 'vacio' | 'medida' | 'icao' | 'omitido';
  ajuste?: { motivo: MotivoAjusteMaxAcft; detalle: string };
}

// Acepta una medida métrica pura, con prefijos habituales del AIP
// ("30 m", "30m", "D = 23 m", "HEL MAX DIM 14 m"). Rechaza textos mixtos
// como "HEL MAX LEN 19.50 m" (eso es una longitud, no una envergadura).
function interpretarMedidaMetrosPura(texto: string): string | null {
  const sinNotas = normalizarTextoAip(texto)
    .replace(/\([^)]*\)/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/\.$/, '');
  const patron =
    /^(?:(?:HEL|HELICOPTEROS?)\s+)?(?:(?:MAX(?:IMO)?\.?\s+)?(?:DIM(?:ENSION(?:ES)?)?|D(?:IAMETRO)?|WING\s*SPAN|WINGSPAN|SPAN|ENVERGADURA)\s*(?:MAX(?:IMO)?\.?)?\s*(?:[:=]\s*)?)?(\d+(?:[.,]\d+)?)\s*(?:M|MTS?|METROS?)$/;
  const coincidencia = patron.exec(sinNotas);
  if (coincidencia === null) return null;
  const valor = Number((coincidencia[1] ?? '').replace(',', '.'));
  if (!Number.isFinite(valor) || valor <= 0) return null;
  return `${valor} m`;
}

// Códigos ICAO de tipo de aeronave formados solo por letras que no están en la
// base FAA local (CRJX = CRJ-1000) y que el AIP puede usar en MAX ACFT.
const CODIGOS_ICAO_SOLO_LETRAS = new Set(['CRJX']);

// Resuelve alias y variantes del código (EC-145 → EC45, S-70 → H60). Acepta
// códigos sintácticamente válidos aunque la base no los tenga.
export function resolverCodigoAeronave(codigo: string, db: AircraftDatabase | null = null): string | null {
  const normalizado = codigo.toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (normalizado === '') return null;
  if (db !== null && Object.prototype.hasOwnProperty.call(db, normalizado)) return normalizado;
  const alias = ALIAS_CODIGOS_AERONAVES[normalizado];
  if (alias !== undefined) return alias;
  if (db !== null) {
    const dato = datosFaaDeCodigo(normalizado, db);
    if (dato !== undefined) return dato.icaoCode;
  }
  if (CODIGOS_ICAO_SOLO_LETRAS.has(normalizado)) return normalizado;
  // Código ICAO de tipo de aeronave: 2-4 letras/números con al menos una letra y un número.
  if (/^[A-Z0-9]{2,4}$/.test(normalizado) && /[A-Z]/.test(normalizado) && /[0-9]/.test(normalizado)) {
    return normalizado;
  }
  return null;
}

// Tamaño de una aeronave para desempatar entre dos códigos: envergadura,
// longitud, altura y MTOW. Valores ausentes cuentan como 0.
function vectorTamano(codigo: string, db: AircraftDatabase | null): number[] {
  if (db === null) return [];
  const dato = datosFaaDeCodigo(codigo, db);
  if (dato === undefined) return [];
  return [
    Math.max(dato.wingspanM ?? 0, dato.wingspanWithWingletsM ?? 0),
    dato.lengthM ?? 0,
    dato.tailHeightM ?? 0,
    dato.mtowKg ?? 0,
  ];
}

// Devuelve true si `a` es de mayor tamaño que `b` según la base FAA.
export function esAeronaveMayorQue(a: string, b: string, db: AircraftDatabase | null): boolean {
  const tamanoA = vectorTamano(a, db);
  const tamanoB = vectorTamano(b, db);
  if (tamanoA.length === 0 && tamanoB.length === 0) return false;
  const medidas = Math.max(tamanoA.length, tamanoB.length);
  for (let i = 0; i < medidas; i += 1) {
    const va = tamanoA[i] ?? 0;
    const vb = tamanoB[i] ?? 0;
    if (va > vb) return true;
    if (va < vb) return false;
  }
  return false;
}

// Normaliza MAX ACFT: deja solo una medida en metros o un código ICAO. Con dos
// o más códigos elige la aeronave de mayor tamaño; el resto de tokens se omiten.
export function normalizarMaxAcft(
  texto: string,
  db: AircraftDatabase | null = null,
): ResultadoNormalizacionMaxAcft {
  const original = (typeof texto === 'string' ? texto : '').replace(/\s+/g, ' ').trim();
  if (original === '' || /^[-–—]+$/.test(original)) return { valor: '', tipo: 'vacio' };
  const sinNotas = normalizarTextoAip(original)
    .replace(/\([^)]*\)/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (sinNotas === '' || /^[-–—]+$/.test(sinNotas)) {
    return {
      valor: '',
      tipo: 'omitido',
      ajuste: { motivo: 'omitido', detalle: 'sin código ICAO ni medida en metros' },
    };
  }
  const medida = interpretarMedidaMetrosPura(original);
  if (medida !== null) return { valor: medida, tipo: 'medida' };

  const tokens = sinNotas
    .split(/[\s,;/&+]+/)
    .map((token) => token.replace(/^[.:]+|[.:]+$/g, ''))
    .filter((token) => token !== '');
  const validos: string[] = [];
  const descartados: string[] = [];
  for (const token of tokens) {
    const codigo = resolverCodigoAeronave(token, db);
    if (codigo === null) {
      descartados.push(token);
      continue;
    }
    if (!validos.includes(codigo)) validos.push(codigo);
  }
  if (validos.length === 0) {
    return {
      valor: '',
      tipo: 'omitido',
      ajuste: {
        motivo: 'omitido',
        detalle: 'sin código ICAO ni medida en metros',
      },
    };
  }
  if (validos.length === 1) {
    const valor = validos[0] ?? '';
    if (descartados.length > 0) {
      return {
        valor,
        tipo: 'icao',
        ajuste: { motivo: 'texto-ignorado', detalle: `se omite «${descartados.join(' ')}»` },
      };
    }
    return { valor, tipo: 'icao' };
  }
  let elegido = validos[0] ?? '';
  for (const otro of validos.slice(1)) {
    if (esAeronaveMayorQue(otro, elegido, db)) elegido = otro;
  }
  let detalle = `se elige ${elegido} (mayor tamaño entre ${validos.join(', ')})`;
  if (descartados.length > 0) detalle += `; se omite «${descartados.join(' ')}»`;
  return {
    valor: elegido,
    tipo: 'icao',
    ajuste: { motivo: 'aeronave-mayor', detalle },
  };
}

// --- Medidas comunes (ancho, largo y alto) para AIP y GRPlugin ---------------

export type CampoDimension = 'wingspanMax' | 'lengthMax' | 'heightMax';

export const CAMPOS_DIMENSION: readonly CampoDimension[] = [
  'wingspanMax',
  'lengthMax',
  'heightMax',
];

export const ETIQUETA_DIMENSION: Record<CampoDimension, string> = {
  wingspanMax: 'WINGSPAN',
  lengthMax: 'LENGTH',
  heightMax: 'HEIGHT',
};

export interface Dimensiones {
  wingspanMax: number | null;
  lengthMax: number | null;
  heightMax: number | null;
}

export function dimensionesVacias(): Dimensiones {
  return { wingspanMax: null, lengthMax: null, heightMax: null };
}

function numeroPositivo(valor: unknown): number | null {
  return typeof valor === 'number' && Number.isFinite(valor) && valor > 0 ? valor : null;
}

function maxMedida(actual: number | null, candidato: number | null | undefined): number | null {
  const valor = numeroPositivo(candidato);
  if (valor === null) return actual;
  return actual === null || valor > actual ? valor : actual;
}

function casiIgual(a: number, b: number): boolean {
  return Math.abs(a - b) < 1e-9;
}

// Tamaño máximo de la tabla FAA para los códigos ICAO de MAX ACFT: compara todos
// los códigos y las variantes con y sin winglets. Devuelve los valores en metros
// sin redondear (el redondeo al alza se aplica al exportar).
export function calcularDimensionesFaa(maxAcft: string, db: AircraftDatabase | null): Dimensiones {
  const resultado = dimensionesVacias();
  if (db === null || typeof maxAcft !== 'string' || maxAcft.trim() === '') return resultado;
  const sinNotas = maxAcft.replace(/\([^)]*\)/g, ' ').toUpperCase();
  // Se conservan los guiones para que EC-145, S-70 o A-109 sean un solo código.
  const codigos = new Set(sinNotas.match(/[A-Z0-9]+(?:-[A-Z0-9]+)*/g) ?? []);
  for (const codigo of codigos) {
    const dato = datosFaaDeCodigo(codigo, db);
    if (dato === undefined) continue;
    resultado.wingspanMax = maxMedida(resultado.wingspanMax, dato.wingspanM);
    resultado.wingspanMax = maxMedida(resultado.wingspanMax, dato.wingspanWithWingletsM);
    resultado.lengthMax = maxMedida(resultado.lengthMax, dato.lengthM);
    resultado.heightMax = maxMedida(resultado.heightMax, dato.tailHeightM);
  }
  return resultado;
}

type DatosAipMedidas = Pick<StandAIP, 'maxAcft' | 'wingspanM' | 'lengthM' | 'heightM'>;

// Medidas explícitas guardadas en el AIP original (o deducidas de su MAX ACFT si
// faltan, p. ej. en stands guardados antes de esta función).
function dimensionesExplicitasDeAip(datos: DatosAipMedidas, usarCamposGuardados: boolean): Dimensiones {
  if (!usarCamposGuardados) {
    return {
      wingspanMax: interpretarWingspanMaxAcft(datos.maxAcft),
      lengthMax: interpretarLengthAip(datos.maxAcft, ''),
      heightMax: interpretarHeightAip(datos.maxAcft, ''),
    };
  }
  return {
    wingspanMax: numeroPositivo(datos.wingspanM) ?? interpretarWingspanMaxAcft(datos.maxAcft),
    lengthMax: numeroPositivo(datos.lengthM) ?? interpretarLengthAip(datos.maxAcft, ''),
    heightMax: numeroPositivo(datos.heightM) ?? interpretarHeightAip(datos.maxAcft, ''),
  };
}

function combinarExplicitasYFaa(explicitas: Dimensiones, faa: Dimensiones): Dimensiones {
  // Las medidas en metros del AIP mandan sobre la tabla FAA (criterio 4.7).
  return {
    wingspanMax: explicitas.wingspanMax ?? faa.wingspanMax,
    lengthMax: explicitas.lengthMax ?? faa.lengthMax,
    heightMax: explicitas.heightMax ?? faa.heightMax,
  };
}

// Ancho, largo y alto que aporta un stand del AIP: primero sus metros explícitos
// y, si no los tiene, la tabla FAA para los códigos ICAO de MAX ACFT.
export function dimensionesAipDeStandAip(standAip: StandAIP, db: AircraftDatabase | null): Dimensiones {
  return combinarExplicitasYFaa(
    dimensionesExplicitasDeAip(standAip, true),
    calcularDimensionesFaa(standAip.maxAcft, db),
  );
}

// Medidas que aporta el AIP actual de un stand guardado, usando su MAX ACFT
// vigente (si se editó, se recalculan y no se mezclan con las observaciones viejas).
export function dimensionesAipDeStand(stand: Stand, db: AircraftDatabase | null): Dimensiones {
  const aip = stand.aipOriginal;
  if (aip === undefined) return dimensionesVacias();
  const cambiado = stand.maxAcft.trim() !== aip.maxAcft.trim();
  const explicitas = cambiado
    ? dimensionesExplicitasDeAip({ maxAcft: stand.maxAcft }, false)
    : dimensionesExplicitasDeAip(aip, true);
  return combinarExplicitasYFaa(explicitas, calcularDimensionesFaa(stand.maxAcft, db));
}

// Código de referencia OACI (A-F) que corresponde a una envergadura en metros:
// A < 15, B 15-<24, C 24-<36, D 36-<52, E 52-<65 y F 65-80. Devuelve null si
// no hay una envergadura válida o si supera 80 m (no hay código OACI mayor).
export function codigoOaciDesdeEnvergadura(envergaduraM: number | null | undefined): string | null {
  if (typeof envergaduraM !== 'number' || !Number.isFinite(envergaduraM) || envergaduraM <= 0) {
    return null;
  }
  if (envergaduraM > 80) return null;
  if (envergaduraM >= 65) return 'F';
  if (envergaduraM >= 52) return 'E';
  if (envergaduraM >= 36) return 'D';
  if (envergaduraM >= 24) return 'C';
  if (envergaduraM >= 15) return 'B';
  return 'A';
}

// Código máximo deducido del texto de MAX ACFT: metros explícitos o código ICAO
// con la tabla FAA. No usa las observaciones.
export function codigoMaximoDeMaxAcft(maxAcft: string, db: AircraftDatabase | null): string | null {
  if (typeof maxAcft !== 'string' || maxAcft.trim() === '') return null;
  const dimensiones = combinarExplicitasYFaa(
    dimensionesExplicitasDeAip({ maxAcft }, false),
    calcularDimensionesFaa(maxAcft, db),
  );
  return codigoOaciDesdeEnvergadura(dimensiones.wingspanMax);
}

// Código máximo deducido del AIP del stand (MAX ACFT, medidas explícitas o
// tabla FAA). Sin aipOriginal solo usa el texto de maxAcft del stand. Si el
// MAX ACFT no está en la base FAA, usa la envergadura ya guardada del stand.
export function codigoMaximoAipDeStand(stand: Stand, db: AircraftDatabase | null): string | null {
  if (stand.aipOriginal !== undefined) {
    const dimensiones = dimensionesAipDeStand(stand, db);
    const codigo = codigoOaciDesdeEnvergadura(dimensiones.wingspanMax);
    if (codigo !== null) return codigo;
    if (dimensiones.wingspanMax === null && stand.maxAcft.trim() !== '') {
      return codigoOaciDesdeEnvergadura(stand.wingspanMax);
    }
    return null;
  }
  const codigo = codigoMaximoDeMaxAcft(stand.maxAcft, db);
  if (codigo !== null) return codigo;
  return stand.maxAcft.trim() !== '' ? codigoOaciDesdeEnvergadura(stand.wingspanMax) : null;
}

// Recalcula el CODE máximo de un stand cuando cambia su MAX ACFT. Si en la
// misma edición el usuario también cambió CODE, se conserva su elección. Si el
// nuevo MAX ACFT no permite deducir envergadura, se conserva el CODE actual,
// salvo que fuera el deducido del MAX ACFT anterior (entonces se vacía).
export function recalcularCodigoMaximoAlCambiarMaxAcft(
  anterior: Stand,
  nuevo: Stand,
  db: AircraftDatabase | null,
): Stand {
  if (nuevo.maxAcft.trim() === anterior.maxAcft.trim()) return nuevo;
  if (nuevo.codeMax !== anterior.codeMax) return nuevo;
  const codigo = codigoMaximoAipDeStand(nuevo, db);
  if (codigo !== null) return { ...nuevo, codeMax: codigo };
  const codigoAnterior = codigoMaximoAipDeStand(anterior, db);
  if (anterior.codeMax !== '' && anterior.codeMax === codigoAnterior) {
    return { ...nuevo, codeMax: '' };
  }
  return nuevo;
}

export interface ResultadoCodigoMaximoAip {
  stands: Stand[];
  modificados: number;
}

// Rellena codeMax vacío con el código deducido del AIP (MAX ACFT). No cambia los
// códigos ya designados.
export function completarCodigoMaximoAip(
  actuales: readonly Stand[],
  db: AircraftDatabase | null,
): ResultadoCodigoMaximoAip {
  const stands: Stand[] = [];
  let modificados = 0;
  for (const stand of actuales) {
    if (stand.codeMax !== '') {
      stands.push(stand);
      continue;
    }
    const codigo = codigoMaximoAipDeStand(stand, db);
    if (codigo === null) {
      stands.push(stand);
      continue;
    }
    stands.push({ ...stand, codeMax: codigo });
    modificados += 1;
  }
  return { stands, modificados };
}

// Radio del área circular (m) que contiene una aeronave de estas medidas: mitad
// de la diagonal entre envergadura y longitud, redondeado al alza. Devuelve
// null si falta alguna de las dos medidas.
export function radioDesdeDimensiones(
  dimensiones: Pick<Dimensiones, 'wingspanMax' | 'lengthMax'>,
): number | null {
  const { wingspanMax, lengthMax } = dimensiones;
  if (
    wingspanMax === null ||
    lengthMax === null ||
    !Number.isFinite(wingspanMax) ||
    !Number.isFinite(lengthMax) ||
    wingspanMax <= 0 ||
    lengthMax <= 0
  ) {
    return null;
  }
  return redondearMetrosAlAlza(Math.hypot(wingspanMax, lengthMax) / 2);
}

// Radio deducido del texto de MAX ACFT: metros explícitos o tabla FAA
// (envergadura y longitud). Si falta una medida, devuelve null.
export function radioDesdeMaxAcft(maxAcft: string, db: AircraftDatabase | null): number | null {
  if (typeof maxAcft !== 'string' || maxAcft.trim() === '') return null;
  const dimensiones = combinarExplicitasYFaa(
    dimensionesExplicitasDeAip({ maxAcft }, false),
    calcularDimensionesFaa(maxAcft, db),
  );
  return radioDesdeDimensiones(dimensiones);
}

// Radio del stand deducido del AIP (MAX ACFT, medidas explícitas o tabla FAA).
// Sin aipOriginal solo usa el MAX ACFT del stand. Si el MAX ACFT no da medidas,
// usa la envergadura y longitud ya guardadas del stand.
export function radioAipDeStand(stand: Stand, db: AircraftDatabase | null): number | null {
  const aip = stand.aipOriginal;
  const dimensiones =
    aip !== undefined
      ? dimensionesAipDeStand(stand, db)
      : combinarExplicitasYFaa(
          dimensionesExplicitasDeAip({ maxAcft: stand.maxAcft }, false),
          calcularDimensionesFaa(stand.maxAcft, db),
        );
  const directo = radioDesdeDimensiones(dimensiones);
  if (directo !== null) return directo;
  if (stand.maxAcft.trim() === '') return null;
  return radioDesdeDimensiones({
    wingspanMax: dimensiones.wingspanMax ?? stand.wingspanMax,
    lengthMax: dimensiones.lengthMax ?? stand.lengthMax,
  });
}

// Recalcula el radio del stand cuando cambia su MAX ACFT. Si en la misma
// edición el usuario también cambió el radio, se conserva su elección. Si el
// nuevo MAX ACFT no permite calcularlo, se vuelve a 32 m salvo que el radio
// actual fuera una edición manual (entonces se conserva).
export function recalcularRadioAlCambiarMaxAcft(
  anterior: Stand,
  nuevo: Stand,
  db: AircraftDatabase | null,
): Stand {
  if (nuevo.maxAcft.trim() === anterior.maxAcft.trim()) return nuevo;
  if (nuevo.radio !== anterior.radio) return nuevo;
  const radio = radioAipDeStand(nuevo, db);
  if (radio !== null) return { ...nuevo, radio };
  const radioAnterior = radioAipDeStand(anterior, db);
  if (anterior.radio !== RADIO_POR_DEFECTO && anterior.radio === radioAnterior) {
    return { ...nuevo, radio: RADIO_POR_DEFECTO };
  }
  return nuevo;
}

// Recalcula CODE máximo y radio tras cambiar MAX ACFT (editor y revisión del AIP).
export function recalcularDerivadosAlCambiarMaxAcft(
  anterior: Stand,
  nuevo: Stand,
  db: AircraftDatabase | null,
): Stand {
  return recalcularRadioAlCambiarMaxAcft(
    anterior,
    recalcularCodigoMaximoAlCambiarMaxAcft(anterior, nuevo, db),
    db,
  );
}

// Radio que debe tener un stand: el calculado del AIP si el actual procede de
// GRPlugin o es el valor por defecto; un radio editado a mano se conserva.
export function radioVigenteDeStand(stand: Stand, db: AircraftDatabase | null): number {
  const radioGrPlugin = stand.grpluginOriginal?.radio;
  const procedeGrPlugin = radioGrPlugin !== undefined && stand.radio === radioGrPlugin;
  if (!procedeGrPlugin && stand.radio !== RADIO_POR_DEFECTO) return stand.radio;
  return radioAipDeStand(stand, db) ?? RADIO_POR_DEFECTO;
}

export interface ResultadoRadioAip {
  stands: Stand[];
  modificados: number;
}

// Descarta los radios procedentes de GRPlugin o dejados en el valor por defecto
// y los sustituye por el radio calculado del MAX ACFT (32 m si no hay datos).
export function actualizarRadioAip(
  actuales: readonly Stand[],
  db: AircraftDatabase | null,
): ResultadoRadioAip {
  const stands: Stand[] = [];
  let modificados = 0;
  for (const stand of actuales) {
    const radio = radioVigenteDeStand(stand, db);
    if (radio === stand.radio) {
      stands.push(stand);
      continue;
    }
    stands.push({ ...stand, radio });
    modificados += 1;
  }
  return { stands, modificados };
}

export function dimensionesDeStand(
  stand: Pick<Stand, 'wingspanMax' | 'lengthMax' | 'heightMax'>,
): Dimensiones {
  return {
    wingspanMax: stand.wingspanMax,
    lengthMax: stand.lengthMax,
    heightMax: stand.heightMax,
  };
}

function maxMedidas(a: number | null, b: number | null): number | null {
  if (a === null) return b;
  if (b === null) return a;
  return Math.max(a, b);
}

// Medidas efectivas de un stand: las de sus campos GRPlugin, completadas con lo
// que aporta el AIP (FAA o metros) y sin perder el valor más grande. Si MAX ACFT
// se editó en la app, un campo que era el AIP anterior se recalcula con el nuevo.
export function dimensionesEfectivasDeStand(stand: Stand, db: AircraftDatabase | null): Dimensiones {
  const actual = dimensionesDeStand(stand);
  const aip = stand.aipOriginal;
  if (aip === undefined) {
    // Stand sin AIP: solo se deduce de MAX ACFT si el campo GRPlugin está vacío.
    const deducidas = combinarExplicitasYFaa(
      dimensionesExplicitasDeAip({ maxAcft: stand.maxAcft }, false),
      calcularDimensionesFaa(stand.maxAcft, db),
    );
    return {
      wingspanMax: actual.wingspanMax ?? deducidas.wingspanMax,
      lengthMax: actual.lengthMax ?? deducidas.lengthMax,
      heightMax: actual.heightMax ?? deducidas.heightMax,
    };
  }
  const nuevas = dimensionesAipDeStand(stand, db);
  if (stand.maxAcft.trim() === aip.maxAcft.trim()) {
    return {
      wingspanMax: maxMedidas(actual.wingspanMax, nuevas.wingspanMax),
      lengthMax: maxMedidas(actual.lengthMax, nuevas.lengthMax),
      heightMax: maxMedidas(actual.heightMax, nuevas.heightMax),
    };
  }
  const viejas = dimensionesAipDeStandAip(aip, db);
  const gr = stand.grpluginOriginal;
  const resultado = dimensionesVacias();
  for (const campo of CAMPOS_DIMENSION) {
    const enCampo = actual[campo];
    const nueva = nuevas[campo];
    const vieja = viejas[campo];
    const enGr = gr === undefined ? null : gr[campo];
    if (enCampo === null) {
      resultado[campo] = maxMedidas(nueva, enGr) ?? vieja;
    } else if (vieja !== null && casiIgual(enCampo, vieja)) {
      // El campo era el AIP anterior: se sustituye por el nuevo AIP (y el GRPlugin
      // si lo hay); sin medida nueva se conserva la vieja, como antes.
      resultado[campo] = maxMedidas(nueva, enGr) ?? vieja;
    } else {
      resultado[campo] = maxMedidas(enCampo, nueva);
    }
  }
  return resultado;
}

function formatearMedida(valor: number): string {
  const redondeado = Math.round(valor * 100) / 100;
  return String(Object.is(redondeado, -0) ? 0 : redondeado);
}

export interface ResultadoCombinarDimensiones {
  dimensiones: Dimensiones;
  avisos: string[];
  cambiado: boolean;
}

// Combina las medidas de dos fuentes: si ambas tienen valor y difieren, se añade
// un aviso y se aplica la preferencia indicada ('mayor', 'actual' o 'nueva').
// Si solo una tiene valor, se escribe sin aviso.
export function combinarDimensiones(
  actuales: Dimensiones,
  nuevas: Dimensiones,
  etiquetaActual: string,
  etiquetaNueva: string,
  designador: string,
  preferencia: 'mayor' | 'actual' | 'nueva' = 'mayor',
): ResultadoCombinarDimensiones {
  const dimensiones: Dimensiones = { ...actuales };
  const avisos: string[] = [];
  let cambiado = false;
  for (const campo of CAMPOS_DIMENSION) {
    const nuevo = nuevas[campo];
    if (nuevo === null) continue;
    const actual = dimensiones[campo];
    if (actual === null) {
      dimensiones[campo] = nuevo;
      cambiado = true;
      continue;
    }
    if (casiIgual(actual, nuevo)) continue;
    const elegido =
      preferencia === 'nueva' ? nuevo : preferencia === 'actual' ? actual : Math.max(actual, nuevo);
    const accion =
      preferencia === 'nueva'
        ? `prevalece ${etiquetaNueva}`
        : preferencia === 'actual'
          ? `prevalece ${etiquetaActual}`
          : 'se usa el mayor';
    avisos.push(
      `Stand ${designador}: ${ETIQUETA_DIMENSION[campo]} distinto entre ${etiquetaActual} ` +
        `(${formatearMedida(actual)} m) y ${etiquetaNueva} (${formatearMedida(nuevo)} m); ` +
        `${accion} (${formatearMedida(elegido)} m).`,
    );
    if (!casiIgual(elegido, actual)) {
      dimensiones[campo] = elegido;
      cambiado = true;
    }
  }
  return { dimensiones, avisos, cambiado };
}

// Redondeo al alza a metros enteros de las medidas máximas que se exportan.
export function redondearDimensionesAlAlza(dimensiones: Dimensiones): Dimensiones {
  const redondear = (valor: number | null): number | null =>
    valor === null ? null : redondearMetrosAlAlza(valor);
  return {
    wingspanMax: redondear(dimensiones.wingspanMax),
    lengthMax: redondear(dimensiones.lengthMax),
    heightMax: redondear(dimensiones.heightMax),
  };
}

export interface ResultadoDimensionesAip {
  stands: Stand[];
  avisos: string[];
  modificados: number;
}

// Al importar un AIP en un aeropuerto con datos guardados: escribe ancho, largo y
// alto del AIP en los campos GRPlugin de cada stand con el mismo designador y
// rampa (o la posición más cercana si falta la rampa) y avisa si hay diferencia
// con lo que ya había. También designa el CODE máximo (A-F) según la envergadura
// máxima del AIP y calcula el radio del stand. Si el AIP y el GRPlugin difieren,
// prevalece el AIP.
export function fusionarDimensionesAipEnStands(
  actuales: readonly Stand[],
  aipNuevo: readonly StandAIP[],
  db: AircraftDatabase | null,
): ResultadoDimensionesAip {
  const pares = emparejarStands(actuales, aipNuevo);
  const stands: Stand[] = [];
  const avisos: string[] = [];
  let modificados = 0;
  actuales.forEach((stand, indice) => {
    const indiceAip = pares[indice] ?? -1;
    const aip = indiceAip === -1 ? undefined : aipNuevo[indiceAip];
    if (aip === undefined) {
      stands.push(stand);
      return;
    }
    const existentes = dimensionesEfectivasDeStand(stand, db);
    const nuevas = dimensionesAipDeStandAip(aip, db);
    const etiquetaActual = stand.origen === 'grplugin' ? 'GRPlugin' : 'el valor existente';
    const combinadas = combinarDimensiones(
      existentes,
      nuevas,
      etiquetaActual,
      'AIP',
      stand.designador,
      'nueva',
    );
    avisos.push(...combinadas.avisos);
    const codigoNuevo = codigoOaciDesdeEnvergadura(nuevas.wingspanMax);
    const codigoCambiado = codigoNuevo !== null && codigoNuevo !== stand.codeMax;
    if (codigoCambiado && stand.codeMax !== '') {
      avisos.push(
        `Stand ${stand.designador}: CODE máximo distinto entre ${etiquetaActual} (${stand.codeMax}) y AIP (${codigoNuevo}); ` +
          `prevalece AIP (${codigoNuevo}).`,
      );
    }
    const codeMax = codigoNuevo ?? stand.codeMax;
    const radioNuevo = radioDesdeDimensiones(nuevas) ?? RADIO_POR_DEFECTO;
    const radioAnteriorAip = radioAipDeStand(stand, db);
    const procedeGrPlugin =
      stand.grpluginOriginal !== undefined && stand.radio === stand.grpluginOriginal.radio;
    const reemplazarRadio =
      procedeGrPlugin ||
      stand.radio === RADIO_POR_DEFECTO ||
      (radioAnteriorAip !== null && stand.radio === radioAnteriorAip);
    const radio = reemplazarRadio ? radioNuevo : stand.radio;
    const camposActuales = dimensionesDeStand(stand);
    if (
      CAMPOS_DIMENSION.some((campo) => combinadas.dimensiones[campo] !== camposActuales[campo]) ||
      codeMax !== stand.codeMax ||
      radio !== stand.radio
    ) {
      stands.push({ ...stand, ...combinadas.dimensiones, codeMax, radio });
      modificados += 1;
    } else {
      stands.push(stand);
    }
  });
  return { stands, avisos, modificados };
}

// Búsqueda de aeronaves por ICAO, alias o nombre (fabricante y modelo), sin
// distinguir mayúsculas ni acentos. Sin consulta devuelve la lista ordenada.
export function buscarAeronavesFaa(
  consulta: string,
  db: AircraftDatabase | null,
  limite = 12,
): AircraftCharacteristics[] {
  if (db === null || limite <= 0) return [];
  const normalizar = (texto: string): string =>
    texto
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, ' ')
      .trim();
  const terminos = normalizar(consulta).split(' ').filter((termino) => termino !== '');
  const completo = terminos.join(' ');
  const compacto = completo.replace(/ /g, '');
  // Los alias se buscan igual que el código ICAO: CL215 o CL-215 → CL2T.
  const aliasPorCodigo = new Map<string, string[]>();
  for (const [alias, codigo] of Object.entries(ALIAS_CODIGOS_AERONAVES)) {
    const lista = aliasPorCodigo.get(codigo);
    if (lista === undefined) aliasPorCodigo.set(codigo, [normalizar(alias)]);
    else lista.push(normalizar(alias));
  }
  const candidatos: Array<{ aeronave: AircraftCharacteristics; puntuacion: number }> = [];
  for (const aeronave of Object.values(db)) {
    const icao = normalizar(aeronave.icaoCode);
    const alias = aliasPorCodigo.get(aeronave.icaoCode.toUpperCase()) ?? [];
    const nombre = normalizar(`${aeronave.manufacturer} ${aeronave.model}`);
    if (terminos.length === 0) {
      candidatos.push({ aeronave, puntuacion: 10 });
      continue;
    }
    const texto = `${icao} ${alias.join(' ')} ${nombre}`;
    if (!terminos.every((termino) => texto.includes(termino))) continue;
    let puntuacion = 5;
    if (icao === completo || alias.includes(compacto)) puntuacion = 0;
    else if (icao.startsWith(terminos[0] ?? '')) puntuacion = 1;
    else if (icao.includes(terminos[0] ?? '')) puntuacion = 2;
    else if (nombre.startsWith(terminos[0] ?? '')) puntuacion = 3;
    else if (nombre.split(' ').some((palabra) => palabra.startsWith(terminos[0] ?? ''))) puntuacion = 4;
    candidatos.push({ aeronave, puntuacion });
  }
  candidatos.sort(
    (a, b) => a.puntuacion - b.puntuacion || a.aeronave.icaoCode.localeCompare(b.aeronave.icaoCode),
  );
  return candidatos.slice(0, limite).map((candidato) => candidato.aeronave);
}

// Copia los stands con las medidas máximas (WINGSPAN, LENGTH y HEIGHT) que se
// exportan a GRPlugin:
// - Se toma el valor mayor entre los campos GRPlugin y lo que aporta el AIP
//   (metros explícitos o tabla FAA según MAX ACFT).
// - Si MAX ACFT se editó en la app, se recalcula con el valor nuevo.
// - Las medidas máximas se redondean al alza a metros enteros (34.11 → 35).
// - Si CODE máximo está vacío, se deduce del MAX ACFT del AIP.
// - El radio se calcula del MAX ACFT si el actual procede de GRPlugin o es el
//   valor por defecto; un radio editado a mano se conserva.
export function prepararStandsParaExportar(
  stands: readonly Stand[],
  db: AircraftDatabase | null,
): Stand[] {
  return stands.map((stand) => {
    const exportables = redondearDimensionesAlAlza(dimensionesEfectivasDeStand(stand, db));
    const actuales = dimensionesDeStand(stand);
    const codeMax = stand.codeMax === '' ? (codigoMaximoAipDeStand(stand, db) ?? '') : stand.codeMax;
    const radio = radioVigenteDeStand(stand, db);
    if (
      codeMax === stand.codeMax &&
      radio === stand.radio &&
      CAMPOS_DIMENSION.every((campo) => actuales[campo] === exportables[campo])
    ) {
      return stand;
    }
    return { ...stand, ...exportables, codeMax, radio };
  });
}
