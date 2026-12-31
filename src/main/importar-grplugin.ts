// Importación de ficheros GRPlugin: análisis previo y fusión con los stands actuales.
import { dialog } from 'electron';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type {
  AnalisisGrPlugin,
  AvisoParseo,
  DatosGlobalesGrPlugin,
  EstrategiaFusion,
  LineaStandlist,
  PrevisualizacionGrPlugin,
  PrevisualizacionIcao,
  ResultadoImportacion,
  ResultadoImportacionIcao,
  Stand,
  StandGRPlugin,
} from '../shared/types';
import {
  fusionarGrPlugin,
  fusionarOriginalesGrPlugin,
  type EntradaGrPlugin,
} from '../shared/fusion';
import { cargarAircraftDbLocal } from './aircraft-db';
import { obtenerCarpetaArchivoRecordada, recordarCarpetaArchivo } from './configuracion';
import { parsearGRPlugin } from './parser-grplugin';
import * as persistencia from './persistencia';
import { rutaDeDiagnostico } from './diagnostico';
import { decodificarTexto } from './carga-aip';

interface AnalisisInterno {
  fichero: string;
  porIcao: Map<string, EntradaGrPlugin[]>;
  avisos: AvisoParseo[];
  errores: AvisoParseo[];
  grupos: Record<string, string[]>;
  standlists: LineaStandlist[];
}

interface EstadoPrevioIcao {
  stands: Stand[] | null;
  grplugin: StandGRPlugin[] | null;
  globales: DatosGlobalesGrPlugin | null;
}

const MAX_ANALISIS = 5;
const analisisPendientes = new Map<string, AnalisisInterno>();

const ESTRATEGIAS: readonly EstrategiaFusion[] = ['reemplazar', 'fusionar', 'solo-nuevos'];

function mensajeDeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function esEstrategia(valor: unknown): valor is EstrategiaFusion {
  return typeof valor === 'string' && (ESTRATEGIAS as readonly string[]).includes(valor);
}

// Lee y analiza un fichero GRPlugin. Devuelve null si el usuario cancela el diálogo.
export async function importarGrPluginDesdeArchivo(rutaIndicada?: string): Promise<AnalisisGrPlugin | null> {
  let ruta = rutaIndicada ?? rutaDeDiagnostico('grplugin') ?? undefined;
  if (ruta === undefined) {
    const carpetaRecordada = obtenerCarpetaArchivoRecordada('grplugin');
    const seleccion = await dialog.showOpenDialog({
      title: 'Importar fichero GRPlugin',
      ...(carpetaRecordada !== null ? { defaultPath: carpetaRecordada } : {}),
      properties: ['openFile'],
      filters: [
        { name: 'Fichero GRPlugin (*.txt)', extensions: ['txt'] },
        { name: 'Todos los archivos', extensions: ['*'] },
      ],
    });
    if (seleccion.canceled || seleccion.filePaths.length === 0) return null;
    ruta = seleccion.filePaths[0];
    if (ruta !== undefined) recordarCarpetaArchivo('grplugin', ruta);
  }
  if (ruta === undefined) return null;

  let texto: string;
  try {
    texto = decodificarTexto(fs.readFileSync(ruta));
  } catch (error) {
    throw new Error(`No se pudo leer el archivo ${path.basename(ruta)}: ${mensajeDeError(error)}`);
  }

  const parseo = parsearGRPlugin(texto);
  const porIcao = new Map<string, EntradaGrPlugin[]>();
  parseo.stands.forEach((stand, indice) => {
    const entrada: EntradaGrPlugin = { stand, presentes: parseo.presentes[indice] ?? [] };
    const lista = porIcao.get(stand.icao);
    if (lista === undefined) porIcao.set(stand.icao, [entrada]);
    else lista.push(entrada);
  });

  const id = randomUUID();
  const fichero = path.basename(ruta);
  analisisPendientes.set(id, {
    fichero,
    porIcao,
    avisos: parseo.avisos,
    errores: parseo.errores,
    grupos: parseo.grupos,
    standlists: parseo.standlists,
  });
  // Se conservan solo los últimos análisis para no acumular memoria.
  while (analisisPendientes.size > MAX_ANALISIS) {
    const masAntiguo = analisisPendientes.keys().next().value;
    if (masAntiguo === undefined) break;
    analisisPendientes.delete(masAntiguo);
  }

  const icaos = [...porIcao.entries()]
    .map(([icao, entradas]) => ({ icao, cantidad: entradas.length }))
    .sort((a, b) => a.icao.localeCompare(b.icao));

  return {
    id,
    fichero,
    bloques: parseo.bloques,
    icaos,
    avisos: parseo.avisos,
    errores: parseo.errores,
  };
}

interface AnalisisSeleccionado {
  analisis: AnalisisInterno;
  seleccion: string[];
  estrategia: EstrategiaFusion;
}

// Valida el análisis pendiente, los aeropuertos marcados y la estrategia.
function resolverSeleccion(
  idAnalisis: unknown,
  icaosSeleccionados: unknown,
  estrategia: unknown,
): AnalisisSeleccionado {
  if (typeof idAnalisis !== 'string') throw new Error('Análisis GRPlugin no válido');
  if (!Array.isArray(icaosSeleccionados)) throw new Error('Lista de aeropuertos no válida');
  if (!esEstrategia(estrategia)) throw new Error(`Estrategia de fusión no válida: ${String(estrategia)}`);

  const analisis = analisisPendientes.get(idAnalisis);
  if (analisis === undefined) {
    throw new Error('El análisis del fichero GRPlugin ya no está disponible. Vuelve a importar el fichero.');
  }

  const seleccion: string[] = [];
  for (const valor of icaosSeleccionados) {
    if (typeof valor !== 'string') throw new Error('Código de aeropuerto no válido');
    const codigo = persistencia.normalizarIcao(valor);
    if (analisis.porIcao.has(codigo) && !seleccion.includes(codigo)) seleccion.push(codigo);
  }
  if (seleccion.length === 0) {
    throw new Error('Selecciona al menos un aeropuerto presente en el fichero GRPlugin');
  }
  return { analisis, seleccion, estrategia };
}

// Calcula, sin modificar datos, el listado de cambios e incongruencias que se
// verán al importar un GRPlugin sobre los aeropuertos y la estrategia marcados.
export function previsualizarGrPlugin(
  idAnalisis: unknown,
  icaosSeleccionados: unknown,
  estrategia: unknown,
): PrevisualizacionGrPlugin {
  const resuelto = resolverSeleccion(idAnalisis, icaosSeleccionados, estrategia);
  const db = cargarAircraftDbLocal();
  const porIcao: PrevisualizacionIcao[] = [];
  for (const codigo of resuelto.seleccion) {
    const actuales = persistencia.cargarStands(codigo) ?? [];
    const entradas = resuelto.analisis.porIcao.get(codigo) ?? [];
    const fusion = fusionarGrPlugin(
      actuales,
      entradas,
      resuelto.estrategia,
      () => '',
      db,
      persistencia.designadoresVistosEnEstado(codigo),
    );
    porIcao.push({
      icao: codigo,
      nuevos: fusion.nuevos,
      actualizados: fusion.actualizados,
      ignorados: fusion.ignorados,
      eliminados: fusion.eliminados,
      cambios: fusion.cambios,
      incongruencias: fusion.incongruencias,
    });
  }
  return { estrategia: resuelto.estrategia, porIcao };
}

// Aplica la estrategia elegida a los aeropuertos seleccionados de un análisis previo.
// Si falla la persistencia de algún aeropuerto, se revierte lo ya escrito.
export function aplicarGrPlugin(
  idAnalisis: unknown,
  icaosSeleccionados: unknown,
  estrategia: unknown,
): ResultadoImportacion {
  const resuelto = resolverSeleccion(idAnalisis, icaosSeleccionados, estrategia);
  const analisis = resuelto.analisis;
  const seleccion = resuelto.seleccion;
  const estrategiaAplicada = resuelto.estrategia;

  // Se lee el estado previo de todos los aeropuertos antes de escribir nada.
  const previos = new Map<string, EstadoPrevioIcao>();
  for (const codigo of seleccion) {
    previos.set(codigo, {
      stands: persistencia.cargarStands(codigo),
      grplugin: persistencia.cargarGrpluginOriginal(codigo),
      globales: persistencia.cargarGrpluginGlobal(codigo),
    });
  }

  const procesados: string[] = [];
  const porIcao: ResultadoImportacionIcao[] = [];
  const avisosImportacion: AvisoParseo[] = [];
  const db = cargarAircraftDbLocal();
  try {
    for (const codigo of seleccion) {
      const previo = previos.get(codigo) ?? { stands: null, grplugin: null, globales: null };
      const actuales = previo.stands ?? [];
      const entradas = analisis.porIcao.get(codigo) ?? [];
      const fusion = fusionarGrPlugin(
        actuales,
        entradas,
        estrategiaAplicada,
        () => randomUUID(),
        db,
        persistencia.designadoresVistosEnEstado(codigo),
      );
      avisosImportacion.push(...fusion.avisos);

      persistencia.guardarStands(codigo, fusion.stands, `Importar GRPlugin (${estrategiaAplicada}: ${analisis.fichero})`);
      procesados.push(codigo);

      const originales = fusionarOriginalesGrPlugin(
        previo.grplugin ?? [],
        fusion.aplicados,
        estrategiaAplicada === 'reemplazar',
        fusion.conservarOriginales,
      );
      persistencia.guardarGrpluginOriginal(codigo, originales);

      // GROUP y STANDLIST del fichero que afectan a este aeropuerto.
      const globales = fusionarGlobalesGrPlugin(
        previo.globales,
        analisis.grupos,
        analisis.standlists,
        codigo,
        estrategiaAplicada === 'reemplazar',
      );
      if (globales !== null) persistencia.guardarGrpluginGlobal(codigo, globales);

      porIcao.push({
        icao: codigo,
        nuevos: fusion.nuevos,
        actualizados: fusion.actualizados,
        ignorados: fusion.ignorados,
        eliminados: fusion.eliminados,
      });
      const incidencias = [
        ...analisis.errores.filter((aviso) => aviso.icao === codigo).map((aviso) => `ERROR GRPlugin: ${aviso.mensaje}`),
        ...analisis.avisos.filter((aviso) => aviso.icao === codigo).map((aviso) => `AVISO GRPlugin: ${aviso.mensaje}`),
        ...fusion.avisos.map((aviso) => `AVISO medidas: ${aviso.mensaje}`),
        ...fusion.incongruencias.map(
          (incongruencia) =>
            `INCONGRUENCIA (prevalece el AIP): stand ${incongruencia.designador}, ${incongruencia.campo}: ` +
            `AIP «${incongruencia.aip}» / GRPlugin «${incongruencia.grplugin}».`,
        ),
      ];
      const MAX_INCIDENCIAS_LOG = 300;
      persistencia.registrarLogParseo(codigo, [
        `Importación GRPlugin (${analisis.fichero}) con estrategia "${estrategiaAplicada}": ` +
          `${fusion.nuevos} nuevos, ${fusion.actualizados} actualizados, ${fusion.ignorados} ignorados, ${fusion.eliminados} eliminados` +
          `${fusion.avisos.length > 0 ? `, ${fusion.avisos.length} diferencias de medidas` : ''}` +
          `${fusion.incongruencias.length > 0 ? `, ${fusion.incongruencias.length} incongruencias con el AIP (prevalece el AIP)` : ''}.`,
        ...incidencias.slice(0, MAX_INCIDENCIAS_LOG),
        ...(incidencias.length > MAX_INCIDENCIAS_LOG
          ? [`… y ${incidencias.length - MAX_INCIDENCIAS_LOG} avisos/errores más de este aeropuerto`]
          : []),
      ]);
    }
  } catch (error) {
    // Rollback de los aeropuertos ya escritos para no dejar una importación a medias.
    for (const codigo of procesados) {
      const previo = previos.get(codigo);
      if (previo === undefined) continue;
      try {
        if (previo.stands === null) persistencia.eliminarStands(codigo);
        else persistencia.guardarStands(codigo, previo.stands, 'Revertir importación GRPlugin fallida');
        if (previo.grplugin === null) persistencia.eliminarGrpluginOriginal(codigo);
        else persistencia.guardarGrpluginOriginal(codigo, previo.grplugin);
        if (previo.globales === null) persistencia.eliminarGrpluginGlobal(codigo);
        else persistencia.guardarGrpluginGlobal(codigo, previo.globales);
      } catch {
        // Reversión de mejor esfuerzo; se propaga el error original.
      }
    }
    throw error;
  }

  return { estrategia: estrategiaAplicada, porIcao, avisos: avisosImportacion };
}

// Clave de una línea STANDLIST: mismo aeropuerto, callsigns y puntos.
function claveStandlist(linea: LineaStandlist): string {
  return `${linea.icao}|${linea.callsigns.join(',')}|${linea.puntos}`;
}

// Calcula los datos globales (GROUP y STANDLIST) que quedan para un aeropuerto tras
// importar un fichero. Devuelve null si no hay nada que guardar.
export function fusionarGlobalesGrPlugin(
  previos: DatosGlobalesGrPlugin | null,
  gruposFichero: Record<string, string[]>,
  standlistsFichero: readonly LineaStandlist[],
  icao: string,
  reemplazar: boolean,
): DatosGlobalesGrPlugin | null {
  const grupos: Record<string, string[]> = reemplazar
    ? {}
    : { ...(previos?.grupos ?? {}) };
  for (const [nombre, items] of Object.entries(gruposFichero)) {
    grupos[nombre] = [...items];
  }

  const propias = standlistsFichero.filter((linea) => linea.icao === icao);
  const porClave = new Map<string, LineaStandlist>();
  if (!reemplazar) {
    for (const linea of previos?.standlists ?? []) {
      if (linea.icao === icao) porClave.set(claveStandlist(linea), { ...linea, stands: [...linea.stands] });
    }
  }
  for (const linea of propias) {
    const clave = claveStandlist(linea);
    const anterior = porClave.get(clave);
    const stands = anterior === undefined ? [...linea.stands] : [...anterior.stands];
    for (const stand of linea.stands) {
      if (!stands.includes(stand)) stands.push(stand);
    }
    porClave.set(clave, {
      icao,
      callsigns: [...linea.callsigns],
      puntos: linea.puntos,
      stands,
    });
  }

  const gruposVacios = Object.keys(grupos).length === 0;
  if (gruposVacios && porClave.size === 0) return null;
  return { grupos, standlists: [...porClave.values()] };
}
