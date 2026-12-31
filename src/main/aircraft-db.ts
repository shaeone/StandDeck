// Base de datos local de características de aeronaves (FAA Aircraft
// Characteristics Database + suplemento del programa):
//   - descarga del libro Excel y parseo con SheetJS,
//   - archivo único data/aircraft-db.json (versión, aeronaves activas,
//     eliminadas y revisiones pendientes de la FAA),
//   - integración de la FAA: altas automáticas, revisión de códigos existentes
//     con datos distintos y conservación de códigos eliminados o ausentes,
//   - caché en memoria y comprobación de versión con timeout corto,
//   - registro de eventos en logs/aircraft-db.log (JSONL).
import { app, dialog, type BrowserWindow, type SaveDialogOptions } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import * as XLSX from 'xlsx';
import {
  aplicarRevisionAeronave,
  camposDiferentesEntreAeronaves,
  crearArchivoAeronavesInicial,
  descartarRevisionAeronave,
  descubrirUrlDescargaFaa,
  esBaseDatosAircraft,
  fechaIsoDeCabeceraHttp,
  hayVersionMasReciente,
  integrarFaaEnArchivo,
  mismaVersion,
  normalizarAjustesAeronaves,
  normalizarArchivoAeronaves,
  normalizarCabecera,
  normalizarVersionInfo,
  parsearFechaActualizacionFaa,
  parsearFilasAircraftDatabase,
  validarDatosEdicionAeronave,
  type AircraftCharacteristics,
  type AircraftDatabase,
  type AjustesBaseAeronaves,
  type AvisoActualizacionAircraftDb,
  type BaseAeronavesArchivo,
  type EstadoBaseAeronaves,
  type ResultadoComprobacionVersion,
  type ResultadoExportacionAeronaves,
  type ResultadoIntegracionFaa,
  type ResultadoParseoAircraft,
  type RevisionAeronave,
  type VersionInfo,
} from '../shared/aircraft-db';
import { completarAeronavesConSuplemento } from '../shared/aeronaves-especiales';
import {
  cargarConfiguracion,
  escribirJsonAtomico,
  registrarEventoAircraftDb,
  rutaRaizDatos,
} from './persistencia';

const URL_PAGINA_FAA = 'https://www.faa.gov/airports/engineering/aircraft_char_database';
// La FAA sirve el libro Excel en esta URL sin extensión (enlace "Aircraft
// Characteristics" de la página oficial). El patrón antiguo queda como respaldo.
const URL_DATOS_FAA = 'https://www.faa.gov/airports/engineering/aircraft_char_database/aircraft_data';
const URL_LEGACY_FAA =
  'https://www.faa.gov/airports/engineering/aircraft_char_database/media/FAA-Aircraft-Char-Database-v2-201810.xlsx';

const TIMEOUT_COMPROBACION_MS = 5000;
const TIMEOUT_PAGINA_DESCARGA_MS = 15000;
const TIMEOUT_DESCARGA_MS = 60000;

let cacheArchivo: BaseAeronavesArchivo | null = null;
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

// Archivo único de la base de aeronaves del programa.
export function rutaAircraftDbLocal(): string {
  return path.join(rutaCarpetaDataGlobal(), 'aircraft-db.json');
}

// Archivos del formato anterior. Solo se leen para migrar a aircraft-db.json.
function rutaLegacyVersion(): string {
  return path.join(rutaCarpetaDataGlobal(), 'aircraft-db.version.json');
}

function rutaLegacyVersionPospuesta(): string {
  return path.join(rutaCarpetaDataGlobal(), 'aircraft-db.postponed.json');
}

function rutaLegacyAjustes(): string {
  return path.join(rutaCarpetaDataGlobal(), 'aircraft-db.local.json');
}

// --- lectura y escritura local ----------------------------------------------

function cargarAjustesLegacy(): AjustesBaseAeronaves {
  const ruta = rutaLegacyAjustes();
  if (!fs.existsSync(ruta)) return { ediciones: {}, eliminados: [] };
  try {
    const ajustes = normalizarAjustesAeronaves(JSON.parse(fs.readFileSync(ruta, 'utf8')) as unknown);
    if (ajustes === null) throw new Error('el contenido no es una lista de cambios válida');
    return ajustes;
  } catch (error) {
    registrarEventoAircraftDb({
      evento: 'warning',
      mensaje: `No se pudo leer aircraft-db.local.json: ${mensajeDeError(error)}`,
    });
    return { ediciones: {}, eliminados: [] };
  }
}

function cargarVersionLegacy(): VersionInfo | null {
  const ruta = rutaLegacyVersion();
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

function cargarVersionPospuestaLegacy(): VersionInfo | null {
  const ruta = rutaLegacyVersionPospuesta();
  if (!fs.existsSync(ruta)) return null;
  try {
    return normalizarVersionInfo(JSON.parse(fs.readFileSync(ruta, 'utf8')) as unknown);
  } catch {
    return null;
  }
}

function eliminarArchivosLegacy(): void {
  for (const ruta of [rutaLegacyAjustes(), rutaLegacyVersion(), rutaLegacyVersionPospuesta()]) {
    try {
      fs.rmSync(ruta, { force: true });
    } catch {
      // Limpieza de mejor esfuerzo.
    }
  }
}

// Añade al archivo los códigos del suplemento del programa que faltan. No toca
// los códigos activos ni los eliminados por el usuario.
function sembrarSuplementoEnArchivo(archivo: BaseAeronavesArchivo): {
  archivo: BaseAeronavesArchivo;
  cambiado: boolean;
} {
  const existentes: AircraftDatabase = { ...archivo.aeronaves };
  for (const [codigo, datos] of Object.entries(archivo.eliminadas)) {
    if (existentes[codigo] === undefined) existentes[codigo] = datos;
  }
  const completa = completarAeronavesConSuplemento(existentes);
  if (completa === null) return { archivo, cambiado: false };
  const aeronaves: AircraftDatabase = { ...archivo.aeronaves };
  let cambiado = false;
  for (const [codigo, datos] of Object.entries(completa)) {
    if (existentes[codigo] === undefined) {
      aeronaves[codigo] = datos;
      cambiado = true;
    }
  }
  return cambiado ? { archivo: { ...archivo, aeronaves }, cambiado: true } : { archivo, cambiado: false };
}

// Devuelve el archivo único de la base de aeronaves. La primera lectura se
// guarda en memoria. Si encuentra el formato anterior (base indexada por ICAO
// más archivos de versión, posposición y cambios locales), lo migra a un solo
// archivo y elimina los archivos antiguos.
export function cargarArchivoAeronavesLocal(): BaseAeronavesArchivo | null {
  if (cacheCargada) return cacheArchivo;
  cacheCargada = true;
  const ruta = rutaAircraftDbLocal();
  if (!fs.existsSync(ruta)) {
    cacheArchivo = null;
    return null;
  }
  try {
    const datos: unknown = JSON.parse(fs.readFileSync(ruta, 'utf8'));
    let archivo: BaseAeronavesArchivo | null = normalizarArchivoAeronaves(datos);
    let migrado = false;
    if (archivo === null) {
      if (!esBaseDatosAircraft(datos)) {
        throw new Error('el fichero no contiene una base de datos de aeronaves válida');
      }
      // Formato anterior: base FAA (con o sin suplemento) + cambios locales.
      // La base de la FAA no trae helicópteros ni aviones anfibios de extinción:
      // se añade el suplemento antes de guardar el archivo único.
      const completada = completarAeronavesConSuplemento(datos) ?? datos;
      archivo = crearArchivoAeronavesInicial(
        completada,
        cargarAjustesLegacy(),
        cargarVersionLegacy(),
        cargarVersionPospuestaLegacy(),
      );
      migrado = true;
    }
    const sembrado = sembrarSuplementoEnArchivo(archivo);
    archivo = sembrado.archivo;
    if (migrado || sembrado.cambiado) {
      try {
        escribirJsonAtomico(ruta, archivo);
        if (migrado) eliminarArchivosLegacy();
      } catch (error) {
        registrarEventoAircraftDb({
          evento: 'warning',
          mensaje: `No se pudo guardar aircraft-db.json: ${mensajeDeError(error)}`,
        });
      }
    }
    cacheArchivo = archivo;
    if (migrado) {
      registrarEventoAircraftDb({
        evento: 'migracion',
        ok: true,
        registros: Object.keys(archivo.aeronaves).length,
        eliminadas: Object.keys(archivo.eliminadas).length,
      });
    }
    return cacheArchivo;
  } catch (error) {
    cacheArchivo = null;
    registrarEventoAircraftDb({
      evento: 'error',
      mensaje: `No se pudo leer aircraft-db.json: ${mensajeDeError(error)}`,
    });
    return null;
  }
}

function guardarArchivoAeronavesLocal(archivo: BaseAeronavesArchivo): void {
  escribirJsonAtomico(rutaAircraftDbLocal(), archivo);
  cacheArchivo = archivo;
  cacheCargada = true;
}

// Devuelve las aeronaves activas de la base del programa.
export function cargarAircraftDbLocal(): AircraftDatabase | null {
  return cargarArchivoAeronavesLocal()?.aeronaves ?? null;
}

export function cargarVersionLocal(): VersionInfo | null {
  return cargarArchivoAeronavesLocal()?.version ?? null;
}

// Guarda la versión que el usuario no quiere que se le vuelva a avisar.
export function posponerVersionFAA(version: VersionInfo): void {
  const normalizada = normalizarVersionInfo(version);
  if (normalizada === null) throw new Error('Versión de la base de datos no válida');
  const archivo = cargarArchivoAeronavesLocal();
  if (archivo === null) throw new Error('No hay base de aeronaves local');
  guardarArchivoAeronavesLocal({ ...archivo, pospuesta: normalizada });
  registrarEventoAircraftDb({
    evento: 'posposicion',
    version: normalizada.fechaActualizacion,
    urlDescarga: normalizada.urlDescarga,
  });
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
      // Se devuelve solo la base de la FAA. El suplemento ya vive en el archivo
      // único del programa y se conserva al integrar la descarga.
      return { db: resultado.db, version };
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
    const pospuesta = cargarArchivoAeronavesLocal()?.pospuesta ?? null;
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

// Fuerza la actualización: descarga la FAA, la integra en el archivo único y
// devuelve las aeronaves activas. Los códigos nuevos se añaden; los existentes
// con datos distintos quedan pendientes de revisar; los eliminados y los que
// ya no están en la FAA se conservan.
export async function actualizarAircraftDb(): Promise<AircraftDatabase> {
  try {
    const { db: dbFaa, version } = await descargarYParsearFAA();
    const archivoActual = cargarArchivoAeronavesLocal();
    let integracion: ResultadoIntegracionFaa | null = null;
    let archivo: BaseAeronavesArchivo;
    if (archivoActual === null) {
      archivo = crearArchivoAeronavesInicial(
        completarAeronavesConSuplemento(dbFaa) ?? dbFaa,
        { ediciones: {}, eliminados: [] },
        version,
        null,
      );
    } else {
      integracion = integrarFaaEnArchivo(archivoActual, dbFaa, version);
      archivo = integracion.archivo;
    }
    guardarArchivoAeronavesLocal(archivo);
    const final = archivo.aeronaves;
    registrarEventoAircraftDb({
      evento: 'actualizacion',
      ok: true,
      registros: Object.keys(final).length,
      version: version.fechaActualizacion,
      nuevas: integracion?.nuevas.length ?? Object.keys(dbFaa).length,
      revisadas: integracion?.revisadas.length ?? 0,
      sinCambios: integracion?.sinCambios ?? 0,
      revisionesPendientes: Object.keys(archivo.revisiones).length,
      conservadas: integracion?.conservadas.length ?? 0,
      eliminadasFaa: integracion?.eliminadasIgnoradas.length ?? 0,
    });
    return final;
  } catch (error) {
    const mensaje = mensajeDeError(error);
    registrarEventoAircraftDb({
      evento: 'error',
      mensaje: `No se pudo actualizar la base de datos: ${mensaje}`,
    });
    throw error instanceof Error ? error : new Error(mensaje);
  }
}

// Edita una aeronave activa del archivo único. Si hay una revisión de la FAA
// pendiente, se recalcula con los datos nuevos del usuario.
export function editarAeronaveLocal(valor: unknown): AircraftCharacteristics {
  const datos = validarDatosEdicionAeronave(valor);
  const archivo = cargarArchivoAeronavesLocal();
  if (archivo === null) {
    throw new Error('No hay base de aeronaves local; descárgala antes de editar');
  }
  const existente = archivo.aeronaves[datos.icaoCode];
  if (existente === undefined) {
    throw new Error(`La aeronave ${datos.icaoCode} no existe en la base de aeronaves`);
  }
  const actualizada: AircraftCharacteristics = {
    ...existente,
    ...datos,
    icaoCode: existente.icaoCode,
    sourceVersion: existente.sourceVersion,
  };
  const revisiones: Record<string, RevisionAeronave> = { ...archivo.revisiones };
  const revision = revisiones[datos.icaoCode];
  if (revision !== undefined) {
    const campos = camposDiferentesEntreAeronaves(actualizada, revision.propuesta);
    if (campos.length === 0) delete revisiones[datos.icaoCode];
    else revisiones[datos.icaoCode] = { ...revision, campos };
  }
  guardarArchivoAeronavesLocal({
    ...archivo,
    aeronaves: { ...archivo.aeronaves, [datos.icaoCode]: actualizada },
    revisiones,
  });
  registrarEventoAircraftDb({ evento: 'edicion-local', icao: datos.icaoCode });
  return actualizada;
}

// Elimina una aeronave de la base activa. La ficha se conserva en «eliminadas»
// dentro del archivo único y no reaparece al actualizar la FAA.
export function eliminarAeronaveLocal(icao: unknown): void {
  if (typeof icao !== 'string' || icao.trim() === '') throw new Error('Código ICAO no válido');
  const codigo = icao.trim().toUpperCase();
  const archivo = cargarArchivoAeronavesLocal();
  if (archivo === null) throw new Error('No hay base de aeronaves local');
  const existente = archivo.aeronaves[codigo];
  if (existente === undefined) {
    throw new Error(`La aeronave ${codigo} no existe en la base de aeronaves`);
  }
  const aeronaves: AircraftDatabase = { ...archivo.aeronaves };
  delete aeronaves[codigo];
  const revisiones: Record<string, RevisionAeronave> = { ...archivo.revisiones };
  delete revisiones[codigo];
  guardarArchivoAeronavesLocal({
    ...archivo,
    aeronaves,
    eliminadas: { ...archivo.eliminadas, [codigo]: existente },
    revisiones,
  });
  registrarEventoAircraftDb({ evento: 'borrado-local', icao: codigo });
}

// Revisiones pendientes de datos que la FAA trae para códigos existentes.
export function obtenerRevisionesAeronaves(): RevisionAeronave[] {
  const archivo = cargarArchivoAeronavesLocal();
  if (archivo === null) return [];
  return Object.values(archivo.revisiones).sort((a, b) => a.icaoCode.localeCompare(b.icaoCode));
}

// Resuelve una revisión pendiente: aplicar = guardar los datos de la FAA;
// descartar = conservar los datos actuales del programa.
export function revisarAeronaveLocal(icao: unknown, aplicar: unknown): AircraftDatabase {
  if (typeof icao !== 'string' || icao.trim() === '') throw new Error('Código ICAO no válido');
  if (typeof aplicar !== 'boolean') throw new Error('Acción de revisión no válida');
  const codigo = icao.trim().toUpperCase();
  const archivo = cargarArchivoAeronavesLocal();
  if (archivo === null) throw new Error('No hay base de aeronaves local');
  if (archivo.revisiones[codigo] === undefined) {
    throw new Error(`No hay datos de la FAA pendientes de revisar para ${codigo}`);
  }
  const actualizado = aplicar
    ? aplicarRevisionAeronave(archivo, codigo)
    : descartarRevisionAeronave(archivo, codigo);
  guardarArchivoAeronavesLocal(actualizado);
  registrarEventoAircraftDb({
    evento: 'revision-faa',
    icao: codigo,
    accion: aplicar ? 'aplicada' : 'descartada',
  });
  return actualizado.aeronaves;
}

// Exporta el archivo único de la base de aeronaves (aeronaves activas,
// eliminadas, revisiones pendientes y versión) al destino que elija el usuario.
// Devuelve null si el usuario cancela el diálogo de guardado.
export async function exportarAircraftDbLocal(
  ventana?: BrowserWindow | null,
): Promise<ResultadoExportacionAeronaves | null> {
  const archivo = cargarArchivoAeronavesLocal();
  if (archivo === null) {
    throw new Error('No hay base de aeronaves local; descárgala antes de exportar');
  }
  const configuracion = cargarConfiguracion();
  const carpetaExportacion = configuracion.carpetaExportacion;
  const carpeta =
    carpetaExportacion !== null && carpetaExportacion.trim() !== '' && fs.existsSync(carpetaExportacion)
      ? carpetaExportacion
      : app.getPath('documents');
  const fecha = new Date().toISOString().slice(0, 10);
  const opciones: SaveDialogOptions = {
    title: 'Exportar base de aeronaves',
    buttonLabel: 'Exportar',
    defaultPath: path.join(carpeta, `StandDeck-aeronaves-${fecha}.json`),
    filters: [{ name: 'Archivo JSON', extensions: ['json'] }],
  };
  const resultado =
    ventana !== undefined && ventana !== null && !ventana.isDestroyed()
      ? await dialog.showSaveDialog(ventana, opciones)
      : await dialog.showSaveDialog(opciones);
  if (resultado.canceled || resultado.filePath.trim() === '') return null;
  let ruta = resultado.filePath.trim();
  if (!ruta.toLowerCase().endsWith('.json')) ruta += '.json';
  try {
    escribirJsonAtomico(ruta, archivo);
  } catch (error) {
    throw new Error(`No se pudo exportar la base de aeronaves: ${mensajeDeError(error)}`);
  }
  const registros = Object.keys(archivo.aeronaves).length;
  registrarEventoAircraftDb({
    evento: 'exportacion',
    ok: true,
    fichero: path.basename(ruta),
    registros,
  });
  return { ruta, fichero: path.basename(ruta), registros };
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
      const { db: dbFaa, version } = await descargarYParsearFAA();
      const archivo = crearArchivoAeronavesInicial(
        completarAeronavesConSuplemento(dbFaa) ?? dbFaa,
        { ediciones: {}, eliminados: [] },
        version,
        null,
      );
      guardarArchivoAeronavesLocal(archivo);
      registrarEventoAircraftDb({
        evento: 'descarga-inicial',
        ok: true,
        registros: Object.keys(archivo.aeronaves).length,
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
