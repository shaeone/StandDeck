// Base de datos local de características de aeronaves de la FAA (Aircraft
// Characteristics Database):
//   - descarga del libro Excel y parseo con SheetJS,
//   - almacenamiento atómico en data/aircraft-db.json y aircraft-db.version.json,
//   - caché en memoria y comprobación de versión con timeout corto,
//   - registro de eventos en logs/aircraft-db.log (JSONL).
import fs from 'node:fs';
import path from 'node:path';
import * as XLSX from 'xlsx';
import {
  descubrirUrlDescargaFaa,
  esBaseDatosAircraft,
  fechaIsoDeCabeceraHttp,
  hayVersionMasReciente,
  mismaVersion,
  normalizarCabecera,
  normalizarVersionInfo,
  parsearFechaActualizacionFaa,
  parsearFilasAircraftDatabase,
  type AircraftDatabase,
  type AvisoActualizacionAircraftDb,
  type EstadoBaseAeronaves,
  type ResultadoComprobacionVersion,
  type ResultadoParseoAircraft,
  type VersionInfo,
} from '../shared/aircraft-db';
import { completarAeronavesConHelicopteros } from '../shared/helicopteros';
import { escribirJsonAtomico, registrarEventoAircraftDb, rutaRaizDatos } from './persistencia';

const URL_PAGINA_FAA = 'https://www.faa.gov/airports/engineering/aircraft_char_database';
// La FAA sirve el libro Excel en esta URL sin extensión (enlace "Aircraft
// Characteristics" de la página oficial). El patrón antiguo queda como respaldo.
const URL_DATOS_FAA = 'https://www.faa.gov/airports/engineering/aircraft_char_database/aircraft_data';
const URL_LEGACY_FAA =
  'https://www.faa.gov/airports/engineering/aircraft_char_database/media/FAA-Aircraft-Char-Database-v2-201810.xlsx';

const TIMEOUT_COMPROBACION_MS = 5000;
const TIMEOUT_PAGINA_DESCARGA_MS = 15000;
const TIMEOUT_DESCARGA_MS = 60000;

let cacheDb: AircraftDatabase | null = null;
let cacheCargada = false;
let estadoActual: EstadoBaseAeronaves | null = null;

function mensajeDeError(error: unknown): string {
  if (error instanceof Error) {
    const causa = (error as Error & { cause?: unknown }).cause;
    if (causa instanceof Error && causa.message !== '' && !error.message.includes(causa.message)) {
      return `${error.message} (${causa.message})`;
    }
    return error.message;
  }
  return String(error);
}

function fechaIsoHoy(): string {
  return new Date().toISOString().slice(0, 10);
}

function unicos(valores: ReadonlyArray<string | null | undefined>): string[] {
  const resultado: string[] = [];
  for (const valor of valores) {
    if (valor === null || valor === undefined) continue;
    const limpio = valor.trim();
    if (limpio !== '' && !resultado.includes(limpio)) resultado.push(limpio);
  }
  return resultado;
}

// Ejecuta una tarea con un tiempo máximo. Si se agota, aborta la petición y
// lanza un error controlado.
async function conTiempoLimite<T>(ms: number, tarea: (signal: AbortSignal) => Promise<T>): Promise<T> {
  const controlador = new AbortController();
  let agotado = false;
  const temporizador = setTimeout(() => {
    agotado = true;
    controlador.abort();
  }, ms);
  try {
    return await tarea(controlador.signal);
  } catch (error) {
    if (agotado) throw new Error(`Tiempo de espera agotado (${ms} ms)`);
    throw error;
  } finally {
    clearTimeout(temporizador);
  }
}

async function descargarTexto(url: string, signal: AbortSignal): Promise<string> {
  const respuesta = await fetch(url, {
    signal,
    redirect: 'follow',
    headers: { Accept: 'text/html,application/xhtml+xml' },
  });
  if (!respuesta.ok) throw new Error(`HTTP ${respuesta.status} al consultar ${url}`);
  return await respuesta.text();
}

// --- rutas ------------------------------------------------------------------

function rutaCarpetaDataGlobal(): string {
  return path.join(rutaRaizDatos(), 'data');
}

export function rutaAircraftDbLocal(): string {
  return path.join(rutaCarpetaDataGlobal(), 'aircraft-db.json');
}

export function rutaVersionAircraftDbLocal(): string {
  return path.join(rutaCarpetaDataGlobal(), 'aircraft-db.version.json');
}

function rutaVersionPospuesta(): string {
  return path.join(rutaCarpetaDataGlobal(), 'aircraft-db.postponed.json');
}

// --- lectura y escritura local ----------------------------------------------

// Devuelve la base de datos local. La primera lectura se guarda en memoria.
export function cargarAircraftDbLocal(): AircraftDatabase | null {
  if (cacheCargada) return cacheDb;
  cacheCargada = true;
  const ruta = rutaAircraftDbLocal();
  if (!fs.existsSync(ruta)) {
    cacheDb = null;
    return null;
  }
  try {
    const datos: unknown = JSON.parse(fs.readFileSync(ruta, 'utf8'));
    if (!esBaseDatosAircraft(datos)) {
      throw new Error('el fichero no contiene una base de datos de aeronaves válida');
    }
    // La base de la FAA no trae helicópteros: se añade el suplemento al cargar,
    // también para las bases locales guardadas antes de existir el suplemento.
    cacheDb = completarAeronavesConHelicopteros(datos);
    return cacheDb;
  } catch (error) {
    cacheDb = null;
    registrarEventoAircraftDb({
      evento: 'error',
      mensaje: `No se pudo leer aircraft-db.json: ${mensajeDeError(error)}`,
    });
    return null;
  }
}

export function cargarVersionLocal(): VersionInfo | null {
  const ruta = rutaVersionAircraftDbLocal();
  if (!fs.existsSync(ruta)) return null;
  try {
    const version = normalizarVersionInfo(JSON.parse(fs.readFileSync(ruta, 'utf8')) as unknown);
    if (version === null) throw new Error('el contenido no es un VersionInfo válido');
    return version;
  } catch (error) {
    registrarEventoAircraftDb({
      evento: 'warning',
      mensaje: `No se pudo leer aircraft-db.version.json: ${mensajeDeError(error)}`,
    });
    return null;
  }
}

export function guardarAircraftDbLocal(db: AircraftDatabase, version: VersionInfo): void {
  escribirJsonAtomico(rutaAircraftDbLocal(), db);
  escribirJsonAtomico(rutaVersionAircraftDbLocal(), version);
  cacheDb = db;
  cacheCargada = true;
}

function cargarVersionPospuesta(): VersionInfo | null {
  const ruta = rutaVersionPospuesta();
  if (!fs.existsSync(ruta)) return null;
  try {
    return normalizarVersionInfo(JSON.parse(fs.readFileSync(ruta, 'utf8')) as unknown);
  } catch {
    return null;
  }
}

// Guarda la versión que el usuario no quiere que se le vuelva a avisar.
export function posponerVersionFAA(version: VersionInfo): void {
  const normalizada = normalizarVersionInfo(version);
  if (normalizada === null) throw new Error('Versión de la base de datos no válida');
  escribirJsonAtomico(rutaVersionPospuesta(), normalizada);
  registrarEventoAircraftDb({
    evento: 'posposicion',
    version: normalizada.fechaActualizacion,
    urlDescarga: normalizada.urlDescarga,
  });
}

function borrarVersionPospuesta(): void {
  try {
    fs.rmSync(rutaVersionPospuesta(), { force: true });
  } catch {
    // Limpieza de mejor esfuerzo.
  }
}

// --- parseo del libro Excel -------------------------------------------------

function parsearLibroAircraft(libro: XLSX.WorkBook, sourceVersion: string): ResultadoParseoAircraft {
  const nombres = libro.SheetNames;
  const porNombre = new Map(nombres.map((nombre) => [normalizarCabecera(nombre), nombre]));
  const preferida = porNombre.get('aircraft database') ?? porNombre.get('acd data');
  if (preferida !== undefined) {
    const hoja = libro.Sheets[preferida];
    if (hoja === undefined) throw new Error(`La hoja «${preferida}» no está disponible`);
    const filas = XLSX.utils.sheet_to_json<unknown[]>(hoja, { header: 1, defval: null, raw: true });
    return parsearFilasAircraftDatabase(filas, sourceVersion);
  }

  const errores: string[] = [];
  for (const nombre of nombres) {
    const hoja = libro.Sheets[nombre];
    if (hoja === undefined) continue;
    try {
      const filas = XLSX.utils.sheet_to_json<unknown[]>(hoja, { header: 1, defval: null, raw: true });
      const resultado = parsearFilasAircraftDatabase(filas, sourceVersion);
      return {
        db: resultado.db,
        avisos: [`No se encontró la hoja «Aircraft Database»; se usó «${nombre}».`, ...resultado.avisos],
      };
    } catch (error) {
      errores.push(`${nombre}: ${mensajeDeError(error)}`);
    }
  }
  throw new Error(
    `No se encontró la hoja «Aircraft Database» ni ninguna hoja con la columna «ICAO Code»${
      errores.length > 0 ? ` (${errores.join(' | ')})` : ''
    }`,
  );
}

// --- descarga y actualización -----------------------------------------------

// Descarga el libro Excel de la FAA y lo parsea a AircraftDatabase.
// Los avisos del parser se escriben en logs/aircraft-db.log.
export async function descargarYParsearFAA(): Promise<{
  db: AircraftDatabase;
  version: VersionInfo;
}> {
  let html: string | null = null;
  try {
    html = await conTiempoLimite(TIMEOUT_PAGINA_DESCARGA_MS, (signal) =>
      descargarTexto(URL_PAGINA_FAA, signal),
    );
  } catch {
    html = null;
  }
  const fechaPagina = html !== null ? parsearFechaActualizacionFaa(html) : null;
  const descubierta = html !== null ? descubrirUrlDescargaFaa(html, URL_PAGINA_FAA) : null;
  const candidatos = unicos([descubierta, URL_DATOS_FAA, URL_LEGACY_FAA]);
  const errores: string[] = [];

  for (const url of candidatos) {
    try {
      const descarga = await conTiempoLimite(TIMEOUT_DESCARGA_MS, async (signal) => {
        const respuesta = await fetch(url, {
          redirect: 'follow',
          signal,
          headers: {
            Accept:
              'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet, application/vnd.ms-excel, */*',
          },
        });
        if (!respuesta.ok) throw new Error(`HTTP ${respuesta.status}`);
        const datos = Buffer.from(await respuesta.arrayBuffer());
        const etag = respuesta.headers.get('etag');
        const lastModified = respuesta.headers.get('last-modified');
        return {
          datos,
          ...(etag !== null && etag.trim() !== '' ? { etag: etag.trim() } : {}),
          ...(lastModified !== null && lastModified.trim() !== '' ? { lastModified: lastModified.trim() } : {}),
        };
      });
      const libro = XLSX.read(descarga.datos, { type: 'buffer' });
      const fechaCabecera =
        descarga.lastModified !== undefined ? fechaIsoDeCabeceraHttp(descarga.lastModified) : null;
      const version: VersionInfo = {
        fechaActualizacion: fechaPagina ?? fechaCabecera ?? fechaIsoHoy(),
        urlDescarga: url,
        ...(descarga.etag !== undefined ? { etag: descarga.etag } : {}),
        ...(descarga.lastModified !== undefined ? { lastModified: descarga.lastModified } : {}),
      };
      const resultado = parsearLibroAircraft(libro, version.fechaActualizacion);
      for (const aviso of resultado.avisos) {
        registrarEventoAircraftDb({ evento: 'warning', mensaje: aviso });
      }
      // Se fusionan los helicópteros para que cada actualización de la FAA los
      // conserve en la base guardada.
      const db = completarAeronavesConHelicopteros(resultado.db) ?? resultado.db;
      return { db, version };
    } catch (error) {
      errores.push(`${url}: ${mensajeDeError(error)}`);
    }
  }
  throw new Error(`No se pudo descargar o parsear la base de datos de la FAA: ${errores.join(' | ')}`);
}

// Comprueba si hay versión más reciente en la FAA sin descargar el Excel:
// consulta la página oficial ("Last updated") y hace HEAD al libro para leer
// ETag / Last-Modified. Timeout total de 5 segundos.
export async function comprobarVersionFAA(): Promise<ResultadoComprobacionVersion> {
  try {
    const versionRemota = await conTiempoLimite(TIMEOUT_COMPROBACION_MS, async (signal) => {
      let html: string | null = null;
      let errorPagina = '';
      try {
        html = await descargarTexto(URL_PAGINA_FAA, signal);
      } catch (error) {
        errorPagina = mensajeDeError(error);
        if (signal.aborted) throw error;
      }

      const descubierta = html !== null ? descubrirUrlDescargaFaa(html, URL_PAGINA_FAA) : null;
      const candidatos = unicos([descubierta, URL_DATOS_FAA, URL_LEGACY_FAA]);
      let respuestaHead: { url: string; etag?: string; lastModified?: string } | null = null;
      let errorHead = '';
      for (const url of candidatos) {
        try {
          const respuesta = await fetch(url, { method: 'HEAD', redirect: 'follow', signal });
          if (!respuesta.ok) {
            errorHead = `HTTP ${respuesta.status} en ${url}`;
            continue;
          }
          const etag = respuesta.headers.get('etag');
          const lastModified = respuesta.headers.get('last-modified');
          respuestaHead = {
            url,
            ...(etag !== null && etag.trim() !== '' ? { etag: etag.trim() } : {}),
            ...(lastModified !== null && lastModified.trim() !== '' ? { lastModified: lastModified.trim() } : {}),
          };
          break;
        } catch (error) {
          errorHead = mensajeDeError(error);
          if (signal.aborted) throw error;
        }
      }

      if (html === null && respuestaHead === null) {
        const detalle = errorHead !== '' ? errorHead : errorPagina !== '' ? errorPagina : 'sin respuesta';
        throw new Error(detalle);
      }

      const fechaPagina = html !== null ? parsearFechaActualizacionFaa(html) : null;
      const fechaCabecera =
        respuestaHead?.lastModified !== undefined
          ? fechaIsoDeCabeceraHttp(respuestaHead.lastModified)
          : null;
      const version: VersionInfo = {
        fechaActualizacion: fechaPagina ?? fechaCabecera ?? fechaIsoHoy(),
        urlDescarga: respuestaHead?.url ?? descubierta ?? URL_DATOS_FAA,
        ...(respuestaHead?.etag !== undefined ? { etag: respuestaHead.etag } : {}),
        ...(respuestaHead?.lastModified !== undefined ? { lastModified: respuestaHead.lastModified } : {}),
      };
      return version;
    });

    const versionLocal = cargarVersionLocal();
    const pospuesta = cargarVersionPospuesta();
    let hayActualizacion = hayVersionMasReciente(versionRemota, versionLocal);
    const omitidaPorPosposicion =
      hayActualizacion && pospuesta !== null && mismaVersion(versionRemota, pospuesta);
    if (omitidaPorPosposicion) hayActualizacion = false;

    registrarEventoAircraftDb({
      evento: 'comprobacion-version',
      hayActualizacion,
      fechaRemota: versionRemota.fechaActualizacion,
      fechaLocal: versionLocal?.fechaActualizacion ?? null,
      ...(omitidaPorPosposicion ? { pospuesta: true } : {}),
    });
    return { hayActualizacion, versionRemota, versionLocal };
  } catch (error) {
    const mensaje = mensajeDeError(error);
    registrarEventoAircraftDb({
      evento: 'error',
      nivel: 'warning',
      mensaje: `No se pudo comprobar la versión de la FAA: ${mensaje}`,
    });
    throw error instanceof Error ? error : new Error(mensaje);
  }
}

// Último estado conocido de la base (lo consulta la barra de herramientas).
export function obtenerEstadoAircraftDb(): EstadoBaseAeronaves | null {
  return estadoActual;
}

export function establecerEstadoAircraftDb(estado: EstadoBaseAeronaves): void {
  estadoActual = estado;
}

// Fuerza la actualización: descarga, parsea, guarda y devuelve la nueva base.
export async function actualizarAircraftDb(): Promise<AircraftDatabase> {
  try {
    const { db, version } = await descargarYParsearFAA();
    guardarAircraftDbLocal(db, version);
    borrarVersionPospuesta();
    registrarEventoAircraftDb({
      evento: 'actualizacion',
      ok: true,
      registros: Object.keys(db).length,
      version: version.fechaActualizacion,
    });
    return db;
  } catch (error) {
    const mensaje = mensajeDeError(error);
    registrarEventoAircraftDb({
      evento: 'error',
      mensaje: `No se pudo actualizar la base de datos: ${mensaje}`,
    });
    throw error instanceof Error ? error : new Error(mensaje);
  }
}

// Comprobación al arrancar la aplicación (no bloqueante):
//   - Sin base local: la descarga y guarda en silencio (sin pop-up).
//   - Con base local: si la FAA tiene una versión más reciente, llama a alAvisar.
// Cualquier fallo se registra en logs/aircraft-db.log y no interrumpe la app.
export async function comprobarAircraftDbAlArrancar(
  alAvisar: (aviso: AvisoActualizacionAircraftDb) => void,
  alComprobar?: (estado: EstadoBaseAeronaves) => void,
): Promise<void> {
  const avisarEstado = (estado: EstadoBaseAeronaves): void => {
    estadoActual = estado;
    alComprobar?.(estado);
  };
  const local = cargarAircraftDbLocal();
  if (local === null) {
    try {
      const { db, version } = await descargarYParsearFAA();
      guardarAircraftDbLocal(db, version);
      registrarEventoAircraftDb({
        evento: 'descarga-inicial',
        ok: true,
        registros: Object.keys(db).length,
        version: version.fechaActualizacion,
      });
      avisarEstado({
        fechaLocal: version.fechaActualizacion,
        fechaRemota: null,
        hayActualizacion: false,
        actualizada: true,
      });
    } catch (error) {
      const mensaje = `No se pudo descargar la base de datos inicial: ${mensajeDeError(error)}`;
      registrarEventoAircraftDb({
        evento: 'error',
        nivel: 'warning',
        ok: false,
        mensaje,
      });
      avisarEstado({ fechaLocal: null, fechaRemota: null, hayActualizacion: false, error: mensaje });
    }
    return;
  }

  try {
    const resultado = await comprobarVersionFAA();
    avisarEstado({
      fechaLocal: resultado.versionLocal?.fechaActualizacion ?? null,
      fechaRemota: resultado.versionRemota.fechaActualizacion,
      hayActualizacion: resultado.hayActualizacion,
    });
    if (resultado.hayActualizacion) {
      alAvisar({ versionRemota: resultado.versionRemota, versionLocal: resultado.versionLocal });
    }
  } catch (error) {
    // comprobarVersionFAA ya registró el error; se pospone a la próxima ejecución.
    avisarEstado({
      fechaLocal: cargarVersionLocal()?.fechaActualizacion ?? null,
      fechaRemota: null,
      hayActualizacion: false,
      error: `No se pudo comprobar la versión de la FAA: ${mensajeDeError(error)}`,
    });
  }
}
