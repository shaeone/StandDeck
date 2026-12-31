// Persistencia en disco. Todo vive en userData/standdeck:
//
//   data/{ICAO}/stands.json            estado actual (editado)
//   data/{ICAO}/aip-original.json      último parseo AIP (solo lectura)
//   data/{ICAO}/grplugin-original.json último GRPlugin importado
//   data/{ICAO}/grplugin-global.json   GROUP y STANDLIST del GRPlugin importado
//   data/configuracion.json            configuración global (carpeta de exportación y últimas carpetas elegidas)
//   data/urls-aip.json                 últimas URL del AIP por aeropuerto (se conservan al eliminar)
//   data/{ICAO}/aip-url.json           formato anterior de las URL del AIP (se migra al leer)
//   data/{ICAO}/historial/*.json       copias automáticas anteriores a cada guardado
//   data/{ICAO}/historial-movimientos.json  histórico de guardados, deshechos y restauraciones
//   data/aircraft-db.json              archivo único de la base de aeronaves: versión FAA, versión pospuesta, aeronaves activas, eliminadas y revisiones pendientes
//   cache/{ICAO}-aip-raw.html          último HTML de AIP cargado
//   cache/{ICAO}-aip-raw.pdf           último PDF de AIP cargado
//   cache/{ICAO}-aip-pendiente.html    HTML de una recarga pendiente de revisión
//   cache/{ICAO}-aip-pendiente.pdf     PDF de una recarga pendiente de revisión
//   logs/{ICAO}-parseo.log             trazas de carga y errores
//   logs/cambios.log                   JSONL de aplicaciones de diff
//   logs/aircraft-db.log               JSONL de descargas, comprobaciones, actualizaciones, revisiones y errores de la base de aeronaves
//
// Las escrituras son atómicas: se escribe en *.tmp y después se renombra.
import { app, shell } from 'electron';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type {
  Configuracion,
  DatosGlobalesGrPlugin,
  EntradaHistorial,
  LineaStandlist,
  MovimientoHistorial,
  ResultadoHistorialRestaurado,
  TipoMovimientoHistorial,
  Stand,
  StandAIP,
  StandGRPlugin,
} from '../shared/types';
import { normalizarStandGRPlugin, normalizarStandGuardado } from '../shared/grplugin';
import { normalizarListaDesignadores } from '../shared/designadores';
import { normalizarCapasOsm } from '../shared/capas-osm';
import { NOMBRE_CARPETA } from './migracion-datos';
const PATRON_ICAO = /^[A-Z]{4}$/;
const MAX_VERSIONES_HISTORIAL = 20;
const MAX_MOVIMIENTOS_HISTORIAL = 200;
const PATRON_ID_HISTORIAL = /^[A-Za-z0-9_-]+$/;

function mensajeDeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function fechaIso(): string {
  return new Date().toISOString();
}

// Valida y normaliza un código ICAO. Evita rutas fuera de la carpeta de datos.
export function normalizarIcao(icao: string): string {
  const codigo = typeof icao === 'string' ? icao.trim().toUpperCase() : '';
  if (!PATRON_ICAO.test(codigo)) {
    throw new Error(`Código de aeropuerto no válido: ${String(icao)}`);
  }
  return codigo;
}

export function rutaRaizDatos(): string {
  return path.join(app.getPath('userData'), NOMBRE_CARPETA);
}

export function rutaCarpetaAeropuerto(icao: string): string {
  return path.join(rutaRaizDatos(), 'data', normalizarIcao(icao));
}

export function rutaLogParseo(icao: string): string {
  return path.join(rutaRaizDatos(), 'logs', `${normalizarIcao(icao)}-parseo.log`);
}

export function rutaConfiguracion(): string {
  return path.join(rutaRaizDatos(), 'data', 'configuracion.json');
}

function normalizarCarpetaConfiguracion(valor: unknown): string | null {
  if (typeof valor !== 'string') return null;
  const ruta = valor.trim();
  return ruta === '' ? null : ruta;
}

// --- Registro de aeropuertos ------------------------------------------------
// Nombre, FIR y marca de aeropuerto añadido a mano de cada aeropuerto. Se
// guardan en data/aeropuertos.json como { ICAO: { nombre?, fir?, anadido? } }.

const MAX_NOMBRE_AEROPUERTO = 80;
const PATRON_FIR = /^[A-Z0-9]{2,8}$/;

export interface RegistroAeropuertoDatos {
  nombre?: string;
  fir?: string;
  anadido?: boolean;
}

function rutaRegistroAeropuertos(): string {
  return path.join(rutaRaizDatos(), 'data', 'aeropuertos.json');
}

function normalizarNombreAeropuerto(valor: string): string {
  return valor
    .replace(/[\u0000-\u001f\u007f]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizarFir(valor: string): string {
  return valor.trim().toUpperCase().replace(/\s+/g, '');
}

// Registro guardado. Tolera claves y valores dañados. También lee los nombres
// del formato anterior (data/nombres-aeropuertos.json).
export function cargarRegistroAeropuertos(): Record<string, RegistroAeropuertoDatos> {
  const registro: Record<string, RegistroAeropuertoDatos> = {};
  const datos = leerJson(rutaRegistroAeropuertos(), 'aeropuertos.json');
  if (typeof datos === 'object' && datos !== null && !Array.isArray(datos)) {
    for (const [icao, valor] of Object.entries(datos as Record<string, unknown>)) {
      const codigo = icao.trim().toUpperCase();
      if (!PATRON_ICAO.test(codigo)) continue;
      if (typeof valor !== 'object' || valor === null || Array.isArray(valor)) continue;
      const crudo = valor as Record<string, unknown>;
      const entrada: RegistroAeropuertoDatos = {};
      if (typeof crudo['nombre'] === 'string') {
        const nombre = normalizarNombreAeropuerto(crudo['nombre']);
        if (nombre !== '' && nombre.length <= MAX_NOMBRE_AEROPUERTO) entrada.nombre = nombre;
      }
      if (typeof crudo['fir'] === 'string') {
        const fir = normalizarFir(crudo['fir']);
        if (PATRON_FIR.test(fir)) entrada.fir = fir;
      }
      if (crudo['anadido'] === true) entrada.anadido = true;
      if (entrada.nombre !== undefined || entrada.fir !== undefined || entrada.anadido === true) {
        registro[codigo] = entrada;
      }
    }
  }
  const antiguos = fs.existsSync(rutaRegistroAeropuertos())
    ? null
    : leerJson(path.join(rutaRaizDatos(), 'data', 'nombres-aeropuertos.json'), 'nombres-aeropuertos.json');
  if (typeof antiguos === 'object' && antiguos !== null && !Array.isArray(antiguos)) {
    for (const [icao, valor] of Object.entries(antiguos as Record<string, unknown>)) {
      const codigo = icao.trim().toUpperCase();
      if (!PATRON_ICAO.test(codigo) || typeof valor !== 'string') continue;
      const nombre = normalizarNombreAeropuerto(valor);
      if (nombre === '' || nombre.length > MAX_NOMBRE_AEROPUERTO) continue;
      if (registro[codigo]?.nombre === undefined) {
        registro[codigo] = { ...registro[codigo], nombre };
      }
    }
  }
  return registro;
}

function guardarRegistroAeropuertos(registro: Record<string, RegistroAeropuertoDatos>): void {
  escribirJsonAtomico(rutaRegistroAeropuertos(), registro);
}

// Actualiza nombre, FIR o la marca de aeropuerto añadido. Un nombre o FIR vacío
// quita el valor personalizado (vuelve al del catálogo o queda sin FIR).
export function actualizarRegistroAeropuerto(
 icao: string,
  cambios: { nombre?: string | null; fir?: string | null; anadido?: boolean },
): void {
  const codigo = normalizarIcao(icao);
  const registro = cargarRegistroAeropuertos();
  const entrada: RegistroAeropuertoDatos = { ...registro[codigo] };
  if (cambios.anadido === true) entrada.anadido = true;
  if (cambios.nombre !== undefined && cambios.nombre !== null) {
    const nombre = normalizarNombreAeropuerto(cambios.nombre);
    if (nombre.length > MAX_NOMBRE_AEROPUERTO) {
      throw new Error(`El nombre no puede superar los ${MAX_NOMBRE_AEROPUERTO} caracteres`);
    }
    if (nombre === '') delete entrada.nombre;
    else entrada.nombre = nombre;
  }
  if (cambios.fir !== undefined && cambios.fir !== null) {
    const fir = normalizarFir(cambios.fir);
    if (fir === '') {
      delete entrada.fir;
    } else if (!PATRON_FIR.test(fir)) {
      throw new Error('El FIR debe tener entre 2 y 8 letras o números (por ejemplo LECB)');
    } else {
      entrada.fir = fir;
    }
  }
  if (entrada.nombre === undefined && entrada.fir === undefined && entrada.anadido !== true) {
    delete registro[codigo];
  } else {
    registro[codigo] = entrada;
  }
  guardarRegistroAeropuertos(registro);
}

export function eliminarRegistroAeropuerto(icao: string): void {
  const codigo = normalizarIcao(icao);
  const registro = cargarRegistroAeropuertos();
  if (registro[codigo] === undefined) return;
  delete registro[codigo];
  guardarRegistroAeropuertos(registro);
}

// Nombres personalizados, para los listados de exportación y comprobación.
export function cargarNombresAeropuertos(): Record<string, string> {
  const nombres: Record<string, string> = {};
  for (const [icao, entrada] of Object.entries(cargarRegistroAeropuertos())) {
    if (entrada.nombre !== undefined) nombres[icao] = entrada.nombre;
  }
  return nombres;
}

// FIR personalizadas, para los listados de exportación y comprobación.
export function cargarFirsAeropuertos(): Record<string, string> {
  const firs: Record<string, string> = {};
  for (const [icao, entrada] of Object.entries(cargarRegistroAeropuertos())) {
    if (entrada.fir !== undefined) firs[icao] = entrada.fir;
  }
  return firs;
}

// Indica si existe la carpeta de datos de un aeropuerto.
export function existeCarpetaAeropuerto(icao: string): boolean {
  return fs.existsSync(rutaCarpetaAeropuerto(icao));
}

// Configuración global. Si el fichero no existe o está dañado, no hay carpeta
// de exportación por defecto (se pedirá al usuario al exportar).
export function cargarConfiguracion(): Configuracion {
  const vacia: Configuracion = {
    carpetaExportacion: null,
    carpetaGrPlugin: null,
    carpetaAip: null,
    capasOsm: [],
  };
  const ruta = rutaConfiguracion();
  if (!fs.existsSync(ruta)) return vacia;
  try {
    const datos: unknown = JSON.parse(fs.readFileSync(ruta, 'utf8'));
    if (typeof datos !== 'object' || datos === null) return vacia;
    const registro = datos as Record<string, unknown>;
    return {
      carpetaExportacion: normalizarCarpetaConfiguracion(registro['carpetaExportacion']),
      carpetaGrPlugin: normalizarCarpetaConfiguracion(registro['carpetaGrPlugin']),
      carpetaAip: normalizarCarpetaConfiguracion(registro['carpetaAip']),
      capasOsm: normalizarCapasOsm(registro['capasOsm']),
    };
  } catch {
    return vacia;
  }
}

export function guardarConfiguracion(configuracion: Configuracion): Configuracion {
  const normalizada: Configuracion = {
    carpetaExportacion: normalizarCarpetaConfiguracion(configuracion.carpetaExportacion),
    carpetaGrPlugin: normalizarCarpetaConfiguracion(configuracion.carpetaGrPlugin),
    carpetaAip: normalizarCarpetaConfiguracion(configuracion.carpetaAip),
    capasOsm: normalizarCapasOsm(configuracion.capasOsm),
  };
  escribirJsonAtomico(rutaConfiguracion(), normalizada);
  return normalizada;
}

// Crea la estructura de carpetas al arrancar la aplicación.
export function inicializarCarpetasDatos(): void {
  for (const carpeta of [
    rutaRaizDatos(),
    path.join(rutaRaizDatos(), 'data'),
    path.join(rutaRaizDatos(), 'cache'),
    path.join(rutaRaizDatos(), 'logs'),
  ]) {
    fs.mkdirSync(carpeta, { recursive: true });
  }
}

// Añade líneas al log de parseo del aeropuerto. Si el log no se puede escribir, no rompe.
export function registrarLogParseo(icao: string, lineas: readonly string[]): void {
  try {
    const ruta = rutaLogParseo(icao);
    fs.mkdirSync(path.dirname(ruta), { recursive: true });
    const texto = lineas.map((linea) => `[${fechaIso()}] ${linea}`).join('\n');
    fs.appendFileSync(ruta, `${texto}\n`, 'utf8');
  } catch {
    // El registro nunca debe interrumpir la aplicación.
  }
}

export function registrarErrorParseo(icao: string, mensaje: string): void {
  registrarLogParseo(icao, [`ERROR: ${mensaje}`]);
}

// Añade una línea JSONL a logs/cambios.log (aplicaciones de diff de la Fase 3.5).
export function registrarCambio(registro: Record<string, unknown>): void {
  try {
    const ruta = path.join(rutaRaizDatos(), 'logs', 'cambios.log');
    fs.mkdirSync(path.dirname(ruta), { recursive: true });
    fs.appendFileSync(ruta, `${JSON.stringify(registro)}\n`, 'utf8');
  } catch {
    // El registro nunca debe interrumpir la aplicación.
  }
}

// Añade una línea JSONL a logs/aircraft-db.log (base de datos FAA de aeronaves).
export function registrarEventoAircraftDb(registro: Record<string, unknown>): void {
  try {
    const ruta = path.join(rutaRaizDatos(), 'logs', 'aircraft-db.log');
    fs.mkdirSync(path.dirname(ruta), { recursive: true });
    fs.appendFileSync(ruta, `${JSON.stringify({ fecha: fechaIso(), ...registro })}\n`, 'utf8');
  } catch {
    // El registro nunca debe interrumpir la aplicación.
  }
}

// Escritura atómica: fichero temporal + rename. Si falla, borra el temporal y propaga.
// Acepta texto (UTF-8) o datos binarios (PDF).
function escribirAtomico(
  rutaDestino: string,
  contenido: string | Uint8Array,
  icao?: string,
  registrarError = true,
): void {
  const temporal = `${rutaDestino}.${process.pid}.${Date.now()}.tmp`;
  try {
    fs.mkdirSync(path.dirname(rutaDestino), { recursive: true });
    if (typeof contenido === 'string') fs.writeFileSync(temporal, contenido, 'utf8');
    else fs.writeFileSync(temporal, contenido);
    fs.renameSync(temporal, rutaDestino);
  } catch (error) {
    try {
      fs.rmSync(temporal, { force: true });
    } catch {
      // Limpieza de mejor esfuerzo.
    }
    const mensaje = `No se pudo escribir ${path.basename(rutaDestino)}: ${mensajeDeError(error)}`;
    if (icao !== undefined && registrarError) {
      try {
        registrarErrorParseo(icao, mensaje);
      } catch {
        // Sin log disponible.
      }
    }
    const fallo = new Error(mensaje) as NodeJS.ErrnoException;
    fallo.code = (error as NodeJS.ErrnoException | null)?.code;
    throw fallo;
  }
}

function rutaFichero(icao: string, nombre: string): string {
  return path.join(rutaCarpetaAeropuerto(icao), nombre);
}

// Escritura atómica de un JSON con formato legible (para ficheros globales).
export function escribirJsonAtomico(rutaDestino: string, datos: unknown): void {
  escribirAtomico(rutaDestino, `${JSON.stringify(datos, null, 2)}\n`);
}

function leerJson(ruta: string, nombre: string): unknown {
  if (!fs.existsSync(ruta)) return null;
  try {
    return JSON.parse(fs.readFileSync(ruta, 'utf8')) as unknown;
  } catch (error) {
    throw new Error(`El fichero ${nombre} está dañado: ${mensajeDeError(error)}`);
  }
}

function leerArray<T>(ruta: string, nombre: string): T[] | null {
  const datos = leerJson(ruta, nombre);
  if (datos === null) return null;
  if (!Array.isArray(datos)) throw new Error(`El fichero ${nombre} no contiene una lista de stands`);
  return datos as T[];
}

// --- historial de versiones ------------------------------------------------

export function rutaCarpetaHistorial(icao: string): string {
  return path.join(rutaCarpetaAeropuerto(icao), 'historial');
}

interface SnapshotHistorial {
  id: string;
  fecha: string;
  motivo: string;
  stands: unknown[];
}

function idHistorial(fecha: Date): string {
  return `${fecha.toISOString().replace(/[-:.]/g, '')}-${randomUUID().slice(0, 8)}`;
}

function podarHistorial(codigo: string): void {
  const carpeta = rutaCarpetaHistorial(codigo);
  if (!fs.existsSync(carpeta)) return;
  const archivos = fs
    .readdirSync(carpeta)
    .filter((nombre) => nombre.endsWith('.json'))
    .sort();
  while (archivos.length > MAX_VERSIONES_HISTORIAL) {
    const sobrante = archivos.shift();
    if (sobrante === undefined) break;
    try {
      fs.rmSync(path.join(carpeta, sobrante), { force: true });
    } catch {
      // Limpieza de mejor esfuerzo.
    }
  }
}

// Guarda una copia de un estado anterior. Si falla, no interrumpe el guardado:
// se anota un aviso en el log de parseo.
function crearSnapshotHistorial(codigo: string, standsPrevios: readonly unknown[], motivo: string): void {
  try {
    const fecha = new Date();
    const id = idHistorial(fecha);
    const carpeta = rutaCarpetaHistorial(codigo);
    const snapshot: SnapshotHistorial = {
      id,
      fecha: fecha.toISOString(),
      motivo: motivo.trim() === '' ? 'Guardado de cambios' : motivo.trim(),
      stands: [...standsPrevios],
    };
    escribirAtomico(
      path.join(carpeta, `${id}.json`),
      `${JSON.stringify(snapshot, null, 2)}\n`,
      codigo,
    );
    podarHistorial(codigo);
  } catch (error) {
    registrarLogParseo(codigo, [
      `AVISO: no se pudo guardar la copia automática del historial: ${mensajeDeError(error)}`,
    ]);
  }
}

function leerStandsPrevios(ruta: string): unknown[] | null {
  if (!fs.existsSync(ruta)) return null;
  try {
    const datos = JSON.parse(fs.readFileSync(ruta, 'utf8')) as unknown;
    return Array.isArray(datos) ? datos : null;
  } catch {
    return null;
  }
}

// Lista las copias disponibles, de la más reciente a la más antigua.
export function listarHistorial(icao: string): EntradaHistorial[] {
  const codigo = normalizarIcao(icao);
  const carpeta = rutaCarpetaHistorial(codigo);
  if (!fs.existsSync(carpeta)) return [];
  const entradas: EntradaHistorial[] = [];
  for (const nombre of fs.readdirSync(carpeta)) {
    if (!nombre.endsWith('.json')) continue;
    const id = nombre.slice(0, -5);
    if (!PATRON_ID_HISTORIAL.test(id)) continue;
    try {
      const datos = JSON.parse(fs.readFileSync(path.join(carpeta, nombre), 'utf8')) as Partial<SnapshotHistorial>;
      if (typeof datos.fecha !== 'string' || !Array.isArray(datos.stands)) continue;
      entradas.push({
        id,
        fecha: datos.fecha,
        motivo: typeof datos.motivo === 'string' && datos.motivo.trim() !== '' ? datos.motivo : 'Guardado de cambios',
        stands: datos.stands.length,
      });
    } catch {
      // Una copia dañada no impide ver las demás.
    }
  }
  return entradas.sort((a, b) => b.fecha.localeCompare(a.fecha) || b.id.localeCompare(a.id));
}

function leerSnapshotHistorial(codigo: string, id: string): SnapshotHistorial {
  if (!PATRON_ID_HISTORIAL.test(id)) throw new Error('Versión del historial no válida');
  const ruta = path.join(rutaCarpetaHistorial(codigo), `${id}.json`);
  if (!fs.existsSync(ruta)) throw new Error(`La versión ${id} ya no está disponible`);
  const datos = leerJson(ruta, `historial/${id}.json de ${codigo}`);
  if (typeof datos !== 'object' || datos === null || Array.isArray(datos)) {
    throw new Error(`La versión ${id} del historial está dañada`);
  }
  const registro = datos as Record<string, unknown>;
  if (typeof registro['fecha'] !== 'string' || !Array.isArray(registro['stands'])) {
    throw new Error(`La versión ${id} del historial está dañada`);
  }
  return {
    id,
    fecha: registro['fecha'],
    motivo:
      typeof registro['motivo'] === 'string' && registro['motivo'].trim() !== ''
        ? registro['motivo']
        : 'Guardado de cambios',
    stands: registro['stands'],
  };
}

function standsDeSnapshot(codigo: string, snapshot: SnapshotHistorial): Stand[] {
  try {
    const stands = snapshot.stands.map((dato) => normalizarStandGuardado(dato, codigo));
    return normalizarDesignadoresGuardados(stands);
  } catch (error) {
    throw new Error(`La versión ${snapshot.id} del historial no es válida: ${mensajeDeError(error)}`);
  }
}

function resumenSnapshot(snapshot: SnapshotHistorial, stands: readonly Stand[]): EntradaHistorial {
  return { id: snapshot.id, fecha: snapshot.fecha, motivo: snapshot.motivo, stands: stands.length };
}

function fechaLegible(fecha: string): string {
  const valor = new Date(fecha);
  if (Number.isNaN(valor.getTime())) return fecha;
  return valor.toLocaleString('es-ES');
}

// --- histórico de movimientos (guardados, deshechos y restauraciones) -------

function rutaMovimientosHistorial(codigo: string): string {
  return rutaFichero(codigo, 'historial-movimientos.json');
}

function leerMovimientosHistorial(codigo: string): MovimientoHistorial[] {
  const ruta = rutaMovimientosHistorial(codigo);
  if (!fs.existsSync(ruta)) return [];
  try {
    const datos = JSON.parse(fs.readFileSync(ruta, 'utf8')) as unknown;
    if (!Array.isArray(datos)) return [];
    const movimientos: MovimientoHistorial[] = [];
    for (const item of datos) {
      if (typeof item !== 'object' || item === null) continue;
      const registro = item as Record<string, unknown>;
      const tipo = registro['tipo'];
      if (tipo !== 'guardado' && tipo !== 'deshecho' && tipo !== 'restaurado') continue;
      if (typeof registro['fecha'] !== 'string' || typeof registro['motivo'] !== 'string') continue;
      movimientos.push({
        id: typeof registro['id'] === 'string' ? registro['id'] : '',
        fecha: registro['fecha'],
        tipo,
        motivo: registro['motivo'],
        stands: typeof registro['stands'] === 'number' ? registro['stands'] : 0,
      });
    }
    return movimientos;
  } catch {
    return [];
  }
}

// Anota un movimiento en el histórico. Si falla, no interrumpe la operación:
// se deja un aviso en el log de parseo.
function registrarMovimientoHistorial(
  codigo: string,
  tipo: TipoMovimientoHistorial,
  motivo: string,
  stands: number,
): void {
  try {
    const fecha = new Date();
    const movimiento: MovimientoHistorial = {
      id: idHistorial(fecha),
      fecha: fecha.toISOString(),
      tipo,
      motivo: motivo.trim() === '' ? 'Guardado de cambios' : motivo.trim(),
      stands,
    };
    const movimientos = [...leerMovimientosHistorial(codigo), movimiento].slice(-MAX_MOVIMIENTOS_HISTORIAL);
    escribirAtomico(rutaMovimientosHistorial(codigo), `${JSON.stringify(movimientos, null, 2)}\n`, codigo);
  } catch (error) {
    registrarLogParseo(codigo, [
      `AVISO: no se pudo guardar el histórico de movimientos: ${mensajeDeError(error)}`,
    ]);
  }
}

// Lista los movimientos del aeropuerto, del más reciente al más antiguo.
export function listarMovimientosHistorial(icao: string): MovimientoHistorial[] {
  const codigo = normalizarIcao(icao);
  return leerMovimientosHistorial(codigo).sort(
    (a, b) => b.fecha.localeCompare(a.fecha) || b.id.localeCompare(a.id),
  );
}

// Restaura una versión concreta. Antes guarda una copia del estado actual con
// motivo "Antes de restaurar…" para poder volver atrás. La versión restaurada
// se consume del historial (pasa a ser el estado actual).
export function restaurarHistorial(icao: string, id: string): ResultadoHistorialRestaurado {
  const codigo = normalizarIcao(icao);
  const snapshot = leerSnapshotHistorial(codigo, id);
  const objetivo = standsDeSnapshot(codigo, snapshot);
  const rutaStands = rutaFichero(codigo, 'stands.json');
  const previos = leerStandsPrevios(rutaStands);
  if (previos !== null) {
    crearSnapshotHistorial(codigo, previos, `Antes de restaurar la versión del ${fechaLegible(snapshot.fecha)}`);
  }
  escribirAtomico(rutaStands, `${JSON.stringify(objetivo, null, 2)}\n`, codigo);
  fs.rmSync(path.join(rutaCarpetaHistorial(codigo), `${id}.json`), { force: true });
  registrarMovimientoHistorial(
    codigo,
    'restaurado',
    `Restaurar versión del ${fechaLegible(snapshot.fecha)}`,
    objetivo.length,
  );
  registrarLogParseo(codigo, [
    `Historial: versión restaurada (${objetivo.length} stands; cambio posterior: ${snapshot.motivo}).`,
  ]);
  return { icao: codigo, entrada: resumenSnapshot(snapshot, objetivo), stands: objetivo };
}

// Deshace el último guardado restaurando la copia más reciente. La copia se
// consume para que pulsar varias veces vaya hacia atrás en la historia.
export function deshacerUltimoCambio(icao: string): ResultadoHistorialRestaurado {
  const codigo = normalizarIcao(icao);
  const entradas = listarHistorial(codigo);
  const ultima = entradas[0];
  if (ultima === undefined) throw new Error(`No hay cambios anteriores para deshacer en ${codigo}`);
  const snapshot = leerSnapshotHistorial(codigo, ultima.id);
  const objetivo = standsDeSnapshot(codigo, snapshot);
  escribirAtomico(rutaFichero(codigo, 'stands.json'), `${JSON.stringify(objetivo, null, 2)}\n`, codigo);
  fs.rmSync(path.join(rutaCarpetaHistorial(codigo), `${ultima.id}.json`), { force: true });
  registrarMovimientoHistorial(codigo, 'deshecho', `Deshacer: ${snapshot.motivo}`, objetivo.length);
  registrarLogParseo(codigo, [
    `Historial: deshecho el último cambio (${snapshot.motivo}); ${objetivo.length} stands restaurados.`,
  ]);
  return { icao: codigo, entrada: resumenSnapshot(snapshot, objetivo), stands: objetivo };
}

export function eliminarHistorial(icao: string): void {
  const codigo = normalizarIcao(icao);
  fs.rmSync(rutaCarpetaHistorial(codigo), { recursive: true, force: true });
  fs.rmSync(rutaMovimientosHistorial(codigo), { force: true });
}

// --- stands.json -----------------------------------------------------------

// Valida y normaliza los stands antes de escribirlos (migra formatos antiguos).
// Antes de sobrescribir guarda una copia del estado anterior en el historial.
export function guardarStands(icao: string, stands: readonly Stand[], motivo = 'Guardado de cambios'): void {
  const codigo = normalizarIcao(icao);
  const normalizados = stands.map((stand) => normalizarStandGuardado(stand, codigo));
  const ruta = rutaFichero(codigo, 'stands.json');
  const previos = leerStandsPrevios(ruta);
  if (previos !== null && JSON.stringify(previos) !== JSON.stringify(normalizados)) {
    crearSnapshotHistorial(codigo, previos, motivo);
    registrarMovimientoHistorial(codigo, 'guardado', motivo, normalizados.length);
  }
  escribirAtomico(ruta, `${JSON.stringify(normalizados, null, 2)}\n`, codigo);
}

// --- URL recordadas del AIP ------------------------------------------------
// Se guardan en data/urls-aip.json por ICAO para conservarlas aunque se
// elimine el aeropuerto. El formato anterior (data/{ICAO}/aip-url.json) se
// sigue leyendo y se migra al fichero global. Si no hay URL guardadas, se
// devuelven las URL incluidas en la aplicación (datos/urls-aip.json, que no
// está versionado en Git y se copia a dist/datos en el build).

function rutaUrlsAipGlobal(): string {
  return path.join(rutaRaizDatos(), 'data', 'urls-aip.json');
}

function rutaUrlsAipAntigua(icao: string): string {
  return rutaFichero(normalizarIcao(icao), 'aip-url.json');
}

interface EntradaUrlsAip {
  urls: string[];
  fecha?: string;
}

function limpiarUrlsAip(urls: readonly unknown[]): string[] {
  const vistas = new Set<string>();
  const limpias: string[] = [];
  for (const valor of urls) {
    if (typeof valor !== 'string') continue;
    const url = valor.trim();
    if (url === '' || vistas.has(url)) continue;
    vistas.add(url);
    limpias.push(url);
  }
  return limpias;
}

function leerRegistroUrlsAip(ruta: string): Record<string, EntradaUrlsAip> {
  const registro: Record<string, EntradaUrlsAip> = {};
  try {
    if (!fs.existsSync(ruta)) return registro;
    const datos = JSON.parse(fs.readFileSync(ruta, 'utf8')) as unknown;
    if (typeof datos !== 'object' || datos === null || Array.isArray(datos)) return registro;
    for (const [icao, valor] of Object.entries(datos as Record<string, unknown>)) {
      const codigo = icao.trim().toUpperCase();
      if (!PATRON_ICAO.test(codigo)) continue;
      let crudas: unknown = null;
      let fecha: string | undefined;
      if (Array.isArray(valor)) {
        crudas = valor;
      } else if (typeof valor === 'object' && valor !== null) {
        const objeto = valor as Record<string, unknown>;
        crudas = objeto['urls'];
        if (typeof objeto['fecha'] === 'string') fecha = objeto['fecha'];
      }
      if (!Array.isArray(crudas)) continue;
      const urls = limpiarUrlsAip(crudas);
      if (urls.length === 0) continue;
      registro[codigo] = fecha === undefined ? { urls } : { urls, fecha };
    }
  } catch {
    // Si el fichero está dañado se empieza de cero.
  }
  return registro;
}

function cargarRegistroUrlsAip(): Record<string, EntradaUrlsAip> {
  return leerRegistroUrlsAip(rutaUrlsAipGlobal());
}

// URL incluidas en la aplicación (dist/datos/urls-aip.json). Se leen una vez.
let registroUrlsAipIncluidas: Record<string, EntradaUrlsAip> | null = null;

function cargarRegistroUrlsAipIncluidas(): Record<string, EntradaUrlsAip> {
  if (registroUrlsAipIncluidas === null) {
    registroUrlsAipIncluidas = leerRegistroUrlsAip(
      path.join(__dirname, '..', 'datos', 'urls-aip.json'),
    );
  }
  return registroUrlsAipIncluidas;
}

function guardarRegistroUrlsAip(registro: Record<string, EntradaUrlsAip>): void {
  escribirJsonAtomico(rutaUrlsAipGlobal(), registro);
}

export function guardarUrlsAip(icao: string, urls: readonly string[]): void {
  const codigo = normalizarIcao(icao);
  const limpias = limpiarUrlsAip(urls);
  const registro = cargarRegistroUrlsAip();
  if (limpias.length === 0) delete registro[codigo];
  else registro[codigo] = { urls: limpias, fecha: fechaIso() };
  guardarRegistroUrlsAip(registro);
  try {
    fs.rmSync(rutaUrlsAipAntigua(codigo), { force: true });
  } catch {
    // Limpieza de mejor esfuerzo del formato anterior.
  }
}

function cargarUrlsAipAntiguas(codigo: string): string[] {
  try {
    const ruta = rutaUrlsAipAntigua(codigo);
    if (!fs.existsSync(ruta)) return [];
    const datos = JSON.parse(fs.readFileSync(ruta, 'utf8')) as unknown;
    if (typeof datos !== 'object' || datos === null || Array.isArray(datos)) return [];
    const urls = (datos as Record<string, unknown>)['urls'];
    if (!Array.isArray(urls)) return [];
    return limpiarUrlsAip(urls);
  } catch {
    return [];
  }
}

export function cargarUrlsAip(icao: string): string[] {
  const codigo = normalizarIcao(icao);
  const registro = cargarRegistroUrlsAip();
  const guardadas = registro[codigo]?.urls;
  if (guardadas !== undefined && guardadas.length > 0) return guardadas;
  const antiguas = cargarUrlsAipAntiguas(codigo);
  if (antiguas.length === 0) return cargarRegistroUrlsAipIncluidas()[codigo]?.urls ?? [];
  // Migra las URL del formato anterior al fichero global.
  try {
    registro[codigo] = { urls: antiguas, fecha: fechaIso() };
    guardarRegistroUrlsAip(registro);
    fs.rmSync(rutaUrlsAipAntigua(codigo), { force: true });
  } catch {
    // Si no se puede migrar, se devuelven igualmente.
  }
  return antiguas;
}

// Aplica la regla actual de listas de designadores ("50-52" = 50 y 52) a los
// datos guardados, conservando los designadores del aeropuerto con guion.
function normalizarDesignadoresGuardados(stands: Stand[]): Stand[] {
  const conocidos = new Set<string>();
  for (const stand of stands) {
    conocidos.add(stand.designador.toUpperCase());
    if (stand.aipOriginal !== undefined) conocidos.add(stand.aipOriginal.designador.toUpperCase());
    if (stand.grpluginOriginal !== undefined) conocidos.add(stand.grpluginOriginal.designador.toUpperCase());
  }
  for (const stand of stands) {
    stand.incompatibilidades = normalizarListaDesignadores(stand.incompatibilidades, conocidos);
    for (const bloqueo of stand.blocks) {
      bloqueo.stands = normalizarListaDesignadores(bloqueo.stands, conocidos);
    }
    if (stand.aipOriginal !== undefined) {
      stand.aipOriginal = {
        ...stand.aipOriginal,
        incompatibilidades: normalizarListaDesignadores(stand.aipOriginal.incompatibilidades, conocidos),
      };
    }
    if (stand.grpluginOriginal !== undefined) {
      const original = stand.grpluginOriginal;
      original.incompatibilidades = normalizarListaDesignadores(original.incompatibilidades, conocidos);
      for (const bloqueo of original.blocks) {
        bloqueo.stands = normalizarListaDesignadores(bloqueo.stands, conocidos);
      }
    }
  }
  return stands;
}

export function cargarStands(icao: string): Stand[] | null {
  const codigo = normalizarIcao(icao);
  const datos = leerArray<unknown>(rutaFichero(codigo, 'stands.json'), `stands.json de ${codigo}`);
  if (datos === null) return null;
  try {
    // Migra los ficheros guardados con el modelo de la Fase 2 y las listas de
    // incompatibilidades separadas por guiones.
    return normalizarDesignadoresGuardados(datos.map((dato) => normalizarStandGuardado(dato, codigo)));
  } catch (error) {
    throw new Error(`El fichero stands.json de ${codigo} no es válido: ${mensajeDeError(error)}`);
  }
}

export function eliminarStands(icao: string): void {
  fs.rmSync(rutaFichero(icao, 'stands.json'), { force: true });
}

// Códigos ICAO de las carpetas de data/ que tienen algún dato guardado.
export function listarIcaosConCarpetaDatos(): string[] {
  const carpeta = path.join(rutaRaizDatos(), 'data');
  if (!fs.existsSync(carpeta)) return [];
  return fs
    .readdirSync(carpeta, { withFileTypes: true })
    .filter((entrada) => entrada.isDirectory() && PATRON_ICAO.test(entrada.name))
    .map((entrada) => entrada.name)
    .filter((icao) => {
      try {
        return fs.readdirSync(path.join(carpeta, icao)).length > 0;
      } catch {
        return false;
      }
    })
    .sort();
}

// Códigos ICAO de las carpetas de data/ que tienen stands.json (aeropuertos con
// datos guardados, incluidos los importados que no están en el catálogo).
export function listarIcaosConDatos(): string[] {
  const carpeta = path.join(rutaRaizDatos(), 'data');
  if (!fs.existsSync(carpeta)) return [];
  return fs
    .readdirSync(carpeta, { withFileTypes: true })
    .filter((entrada) => entrada.isDirectory() && PATRON_ICAO.test(entrada.name))
    .map((entrada) => entrada.name)
    .filter((icao) => fs.existsSync(rutaFichero(icao, 'stands.json')))
    .sort();
}

// --- aip-original.json -----------------------------------------------------

export function guardarAipOriginal(icao: string, stands: StandAIP[]): void {
  const codigo = normalizarIcao(icao);
  escribirAtomico(rutaFichero(codigo, 'aip-original.json'), `${JSON.stringify(stands, null, 2)}\n`, codigo);
}

// Designadores que aparecen en las copias del historial (estuvieron alguna vez
// en el estado guardado del aeropuerto). Una baja hecha en la app deja una copia
// con el stand antes de borrarlo.
function designadoresEnHistorial(codigo: string): Set<string> {
  const vistos = new Set<string>();
  try {
    const carpeta = rutaCarpetaHistorial(codigo);
    if (!fs.existsSync(carpeta)) return vistos;
    for (const nombre of fs.readdirSync(carpeta)) {
      if (!nombre.endsWith('.json')) continue;
      try {
        const datos = JSON.parse(fs.readFileSync(path.join(carpeta, nombre), 'utf8')) as unknown;
        if (typeof datos !== 'object' || datos === null) continue;
        const stands = (datos as Record<string, unknown>)['stands'];
        if (!Array.isArray(stands)) continue;
        for (const stand of stands) {
          if (typeof stand !== 'object' || stand === null) continue;
          const designador = (stand as Record<string, unknown>)['designador'];
          if (typeof designador === 'string' && designador.trim() !== '') {
            vistos.add(designador.trim().toUpperCase());
          }
        }
      } catch {
        // Una copia dañada no impide revisar las demás.
      }
    }
  } catch {
    // Sin historial disponible.
  }
  return vistos;
}

// Designadores de altas aplicadas del AIP según logs/cambios.log.
function designadoresAltaEnCambios(codigo: string): Set<string> {
  const vistos = new Set<string>();
  try {
    const ruta = path.join(rutaRaizDatos(), 'logs', 'cambios.log');
    if (!fs.existsSync(ruta)) return vistos;
    for (const linea of fs.readFileSync(ruta, 'utf8').split('\n')) {
      if (linea.trim() === '') continue;
      try {
        const registro = JSON.parse(linea) as unknown;
        if (typeof registro !== 'object' || registro === null) continue;
        const objeto = registro as Record<string, unknown>;
        if (typeof objeto['icao'] !== 'string' || objeto['icao'].toUpperCase() !== codigo) continue;
        const altas = objeto['altas'];
        if (!Array.isArray(altas)) continue;
        for (const designador of altas) {
          if (typeof designador === 'string' && designador.trim() !== '') {
            vistos.add(designador.trim().toUpperCase());
          }
        }
      } catch {
        // Una línea dañada no impide revisar las demás.
      }
    }
  } catch {
    // Sin log de cambios disponible.
  }
  return vistos;
}

// Designadores que alguna vez estuvieron en el estado del aeropuerto, según el
// historial o las altas aplicadas del AIP. Sirve para indicar que un alta ya
// existió y se eliminó en la app.
export function designadoresVistosEnEstado(icao: string): Set<string> {
  const codigo = normalizarIcao(icao);
  return new Set([...designadoresEnHistorial(codigo), ...designadoresAltaEnCambios(codigo)]);
}

export function cargarAipOriginal(icao: string): StandAIP[] | null {
  const codigo = normalizarIcao(icao);
  const stands = leerArray<StandAIP>(rutaFichero(codigo, 'aip-original.json'), `aip-original.json de ${codigo}`);
  if (stands === null) return null;
  const conocidos = new Set(stands.map((stand) => stand.designador.toUpperCase()));
  for (const stand of stands) {
    // Un stand AIP sin coordenadas se guarda con null en JSON; en memoria usa NaN.
    if (typeof stand.lat !== 'number' || !Number.isFinite(stand.lat)) stand.lat = Number.NaN;
    if (typeof stand.lon !== 'number' || !Number.isFinite(stand.lon)) stand.lon = Number.NaN;
    stand.incompatibilidades = normalizarListaDesignadores(
      Array.isArray(stand.incompatibilidades) ? stand.incompatibilidades : [],
      conocidos,
    );
  }
  return stands;
}

export function eliminarAipOriginal(icao: string): void {
  fs.rmSync(rutaFichero(icao, 'aip-original.json'), { force: true });
}

// --- grplugin-original.json ------------------------------------------------

export function guardarGrpluginOriginal(icao: string, stands: readonly StandGRPlugin[]): void {
  const codigo = normalizarIcao(icao);
  escribirAtomico(
    rutaFichero(codigo, 'grplugin-original.json'),
    `${JSON.stringify(stands, null, 2)}\n`,
    codigo,
  );
}

export function cargarGrpluginOriginal(icao: string): StandGRPlugin[] | null {
  const codigo = normalizarIcao(icao);
  const datos = leerArray<unknown>(
    rutaFichero(codigo, 'grplugin-original.json'),
    `grplugin-original.json de ${codigo}`,
  );
  if (datos === null) return null;
  const stands: StandGRPlugin[] = [];
  for (const dato of datos) {
    // Migra los originales guardados con el modelo de la Fase 2.
    const stand = normalizarStandGRPlugin(dato);
    if (stand === null) {
      throw new Error(`El fichero grplugin-original.json de ${codigo} contiene un stand no válido`);
    }
    stands.push(stand);
  }
  const conocidosPorIcao = new Map<string, Set<string>>();
  for (const stand of stands) {
    let conocidos = conocidosPorIcao.get(stand.icao);
    if (conocidos === undefined) {
      conocidos = new Set<string>();
      conocidosPorIcao.set(stand.icao, conocidos);
    }
    conocidos.add(stand.designador.toUpperCase());
  }
  for (const stand of stands) {
    const conocidos = conocidosPorIcao.get(stand.icao);
    stand.incompatibilidades = normalizarListaDesignadores(stand.incompatibilidades, conocidos);
    for (const bloqueo of stand.blocks) {
      bloqueo.stands = normalizarListaDesignadores(bloqueo.stands, conocidos);
    }
  }
  return stands;
}

export function eliminarGrpluginOriginal(icao: string): void {
  fs.rmSync(rutaFichero(icao, 'grplugin-original.json'), { force: true });
}

// --- grplugin-global.json (GROUP y STANDLIST del fichero importado) ---------

export function guardarGrpluginGlobal(icao: string, datos: DatosGlobalesGrPlugin): void {
  const codigo = normalizarIcao(icao);
  escribirAtomico(
    rutaFichero(codigo, 'grplugin-global.json'),
    `${JSON.stringify(datos, null, 2)}\n`,
    codigo,
  );
}

export function cargarGrpluginGlobal(icao: string): DatosGlobalesGrPlugin | null {
  const codigo = normalizarIcao(icao);
  const datos = leerJson(rutaFichero(codigo, 'grplugin-global.json'), `grplugin-global.json de ${codigo}`);
  if (datos === null) return null;
  if (typeof datos !== 'object' || Array.isArray(datos)) {
    throw new Error(`El fichero grplugin-global.json de ${codigo} está dañado`);
  }
  const objeto = datos as Record<string, unknown>;
  const grupos: Record<string, string[]> = {};
  const gruposCrudos = objeto['grupos'];
  if (typeof gruposCrudos === 'object' && gruposCrudos !== null && !Array.isArray(gruposCrudos)) {
    for (const [nombre, items] of Object.entries(gruposCrudos as Record<string, unknown>)) {
      if (Array.isArray(items)) {
        grupos[nombre] = items.filter((item): item is string => typeof item === 'string');
      }
    }
  }
  const standlists: LineaStandlist[] = [];
  if (Array.isArray(objeto['standlists'])) {
    for (const linea of objeto['standlists']) {
      if (typeof linea !== 'object' || linea === null) continue;
      const registro = linea as Record<string, unknown>;
      const icaoLinea = typeof registro['icao'] === 'string' ? registro['icao'].toUpperCase() : '';
      const callsigns = Array.isArray(registro['callsigns'])
        ? registro['callsigns'].filter((item): item is string => typeof item === 'string')
        : [];
      const stands = Array.isArray(registro['stands'])
        ? registro['stands'].filter((item): item is string => typeof item === 'string')
        : [];
      const puntos = registro['puntos'];
      if (!PATRON_ICAO.test(icaoLinea) || typeof puntos !== 'number') continue;
      standlists.push({ icao: icaoLinea, callsigns, puntos, stands });
    }
  }
  return { grupos, standlists };
}

export function eliminarGrpluginGlobal(icao: string): void {
  const codigo = normalizarIcao(icao);
  fs.rmSync(path.join(rutaCarpetaAeropuerto(codigo), 'grplugin-global.json'), { force: true });
}

// --- cache de HTML ---------------------------------------------------------

// `sufijo` distingue varios documentos del AIP ("-1", "-2"...); vacío si hay uno.
export function guardarHTMLRaw(icao: string, html: string, sufijo = ''): void {
  const codigo = normalizarIcao(icao);
  escribirAtomico(path.join(rutaRaizDatos(), 'cache', `${codigo}-aip-raw${sufijo}.html`), html, codigo);
}

export function guardarHTMLPendiente(icao: string, html: string, sufijo = ''): void {
  const codigo = normalizarIcao(icao);
  escribirAtomico(path.join(rutaRaizDatos(), 'cache', `${codigo}-aip-pendiente${sufijo}.html`), html, codigo);
}

// --- cache de PDF ----------------------------------------------------------

export function guardarPdfRaw(icao: string, datos: Uint8Array, sufijo = ''): void {
  const codigo = normalizarIcao(icao);
  escribirAtomico(path.join(rutaRaizDatos(), 'cache', `${codigo}-aip-raw${sufijo}.pdf`), datos, codigo);
}

export function guardarPdfPendiente(icao: string, datos: Uint8Array, sufijo = ''): void {
  const codigo = normalizarIcao(icao);
  escribirAtomico(path.join(rutaRaizDatos(), 'cache', `${codigo}-aip-pendiente${sufijo}.pdf`), datos, codigo);
}

// Borra los documentos de una recarga pendiente (al aplicarla, descartarla o quedar sin
// cambios), tanto el nombre único como los numerados de una carga de varios archivos.
export function eliminarAipPendiente(icao: string): void {
  const codigo = normalizarIcao(icao);
  const cache = path.join(rutaRaizDatos(), 'cache');
  for (const extension of ['html', 'pdf']) {
    fs.rmSync(path.join(cache, `${codigo}-aip-pendiente.${extension}`), { force: true });
  }
  if (!fs.existsSync(cache)) return;
  const prefijo = `${codigo}-aip-pendiente-`;
  for (const nombre of fs.readdirSync(cache)) {
    if (nombre.startsWith(prefijo)) {
      fs.rmSync(path.join(cache, nombre), { force: true });
    }
  }
}

// --- exportación GRPlugin --------------------------------------------------

function dosDigitos(valor: number): string {
  return String(valor).padStart(2, '0');
}

function selloFecha(fecha: Date): string {
  return (
    `${fecha.getFullYear()}${dosDigitos(fecha.getMonth() + 1)}${dosDigitos(fecha.getDate())}` +
    `-${dosDigitos(fecha.getHours())}${dosDigitos(fecha.getMinutes())}${dosDigitos(fecha.getSeconds())}`
  );
}

// Carpeta del aeropuerto dentro de la carpeta raíz elegida para exportar.
export function rutaCarpetaExportIcao(carpetaBase: string, icao: string): string {
  return path.join(carpetaBase, normalizarIcao(icao));
}

// Escribe {carpetaBase}/{ICAO}/{ICAO}-stands-YYYYMMDD-HHmmss.txt y
// {carpetaBase}/{ICAO}/{ICAO}-stands-latest.txt.
// Devuelve la ruta del fichero con marca de tiempo.
export function guardarExport(carpetaBase: string, icao: string, contenido: string): string {
  const codigo = normalizarIcao(icao);
  const base = carpetaBase.trim();
  if (base === '') throw new Error('Carpeta de exportación no válida');
  const carpeta = rutaCarpetaExportIcao(base, codigo);
  const sello = selloFecha(new Date());
  const rutaConSello = path.join(carpeta, `${codigo}-stands-${sello}.txt`);
  escribirAtomico(rutaConSello, contenido, codigo);
  escribirAtomico(path.join(carpeta, `${codigo}-stands-latest.txt`), contenido, codigo);
  return rutaConSello;
}

// Ruta de la última exportación ({carpetaBase}/{ICAO}/{ICAO}-stands-latest.txt).
export function rutaExportLatest(carpetaBase: string, icao: string): string {
  const codigo = normalizarIcao(icao);
  return path.join(rutaCarpetaExportIcao(carpetaBase, codigo), `${codigo}-stands-latest.txt`);
}

// Escribe la exportación conjunta en la raíz de la carpeta elegida:
// {carpetaBase}/GRpluginStands-YYYYMMDD-HHmmss.txt y
// {carpetaBase}/GRpluginStands-latest.txt. Devuelve la ruta con marca de tiempo.
export function guardarExportConjunto(carpetaBase: string, contenido: string): string {
  const base = carpetaBase.trim();
  if (base === '') throw new Error('Carpeta de exportación no válida');
  const sello = selloFecha(new Date());
  const rutaConSello = path.join(base, `GRpluginStands-${sello}.txt`);
  escribirAtomico(rutaConSello, contenido);
  escribirAtomico(path.join(base, 'GRpluginStands-latest.txt'), contenido);
  return rutaConSello;
}

// Ruta de la última exportación conjunta ({carpetaBase}/GRpluginStands-latest.txt).
export function rutaExportConjuntoLatest(carpetaBase: string): string {
  const base = carpetaBase.trim();
  if (base === '') throw new Error('Carpeta de exportación no válida');
  return path.join(base, 'GRpluginStands-latest.txt');
}

// --- reset y carpeta de datos ----------------------------------------------

// Borra stands.json, grplugin-original.json y grplugin-global.json.
// Conserva aip-original.json y cache/ (las exportaciones están fuera de data/).
export function resetearAeropuerto(icao: string): void {
  const codigo = normalizarIcao(icao);
  eliminarStands(codigo);
  eliminarGrpluginOriginal(codigo);
  eliminarGrpluginGlobal(codigo);
  eliminarHistorial(codigo);
  registrarLogParseo(codigo, [
    'Reset del aeropuerto: se borran stands.json, grplugin-original.json, grplugin-global.json y el historial ' +
      '(se conservan aip-original.json, la caché y las URL recordadas del AIP).',
  ]);
}

// Elimina todos los datos de un aeropuerto: stands.json, originales, caché del AIP
// y documentos pendientes. El log de parseo y las URL recordadas del AIP se
// conservan y se anota la operación.
export function eliminarAeropuerto(icao: string): void {
  const codigo = normalizarIcao(icao);
  const carpeta = rutaCarpetaAeropuerto(codigo);
  const habiaDatos = fs.existsSync(carpeta);
  fs.rmSync(carpeta, { recursive: true, force: true });
  eliminarRegistroAeropuerto(codigo);
  const cache = path.join(rutaRaizDatos(), 'cache');
  if (fs.existsSync(cache)) {
    for (const nombre of fs.readdirSync(cache)) {
      if (nombre.startsWith(`${codigo}-aip-`)) {
        fs.rmSync(path.join(cache, nombre), { force: true });
      }
    }
  }
  registrarLogParseo(codigo, [
    habiaDatos
      ? 'Aeropuerto eliminado: se borran stands, originales y caché; se conservan las URL recordadas del AIP.'
      : 'Aeropuerto eliminado: no había datos guardados; se conservan las URL recordadas del AIP.',
  ]);
}

// Abre la carpeta del aeropuerto si existe; si no (o sin ICAO), la raíz de datos.
export async function abrirCarpetaDatos(icao?: string): Promise<void> {
  let destino = rutaRaizDatos();
  if (icao !== undefined && icao.trim() !== '') {
    const codigo = normalizarIcao(icao);
    const carpeta = rutaCarpetaAeropuerto(codigo);
    if (fs.existsSync(carpeta)) destino = carpeta;
  }
  fs.mkdirSync(destino, { recursive: true });
  const error = await shell.openPath(destino);
  if (error !== '') throw new Error(`No se pudo abrir la carpeta de datos: ${error}`);
}
