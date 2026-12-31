// Carga del AIP: descarga o lectura de uno o varios documentos (HTML o PDF),
// parseo, comprobación de coherencia con el aeropuerto seleccionado, unión de
// resultados, caché y primera persistencia.
import { dialog, net } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import type { AvisoParseo, ResultadoCargaAip, RevisionAip } from '../shared/types';
import { fusionarDimensionesAipEnStands } from '../shared/aircraft-db';
import { cargarAircraftDbLocal } from './aircraft-db';
import { comprobarIcaoDocumento, detectarIcaoEnHtml, detectarIcaoEnNombre } from '../shared/coherencia';
import { calcularRevisionAip, hayCambios } from '../shared/diff-aip';
import { incongruenciasAlImportarAip } from '../shared/importacion';
import { parsearAIPDetallado, type ResultadoParserAIP } from './parser-aip';
import { esPdf, parsearAIPDesdePdf, type ResultadoParserPdf } from './parser-aip-pdf';
import * as persistencia from './persistencia';
import { obtenerCarpetaArchivoRecordada, recordarCarpetaArchivo } from './configuracion';
import { registrarRevisionAip } from './revision-aip';
import { rutasDeDiagnostico } from './diagnostico';
import { combinarResultadosAip } from '../shared/combinar-aip';

const TAMANO_MAXIMO_AIP = 25 * 1024 * 1024; // 25 MB
const TIEMPO_MAXIMO_DESCARGA_MS = 30_000;
const MAX_AVISOS_EN_LOG = 500;

// Documento del AIP ya obtenido, antes o después de parsearlo.
export type DocumentoAip = { tipo: 'html'; html: string } | { tipo: 'pdf'; datos: Uint8Array };

// Resultado de descargar y parsear las URL del AIP de un aeropuerto.
export interface DescargaUrlsAip {
  parseo: ResultadoParserAIP;
  documentos: DocumentoAip[];
}

interface ParseadoAip {
  contenido: DocumentoAip;
  parseo: ResultadoParserAIP;
}

function mensajeDeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

// Decide el juego de caracteres: cabecera Content-Type, <meta charset> o UTF-8.
function detectarCharset(buffer: Buffer, contentType: string): string {
  const enCabecera = /charset\s*=\s*["']?([\w-]+)/i.exec(contentType);
  if (enCabecera?.[1] !== undefined) return enCabecera[1].toLowerCase();
  const muestra = buffer.subarray(0, 4096).toString('latin1');
  const enMeta = /<meta[^>]+charset\s*=\s*["']?([\w-]+)/i.exec(muestra);
  if (enMeta?.[1] !== undefined) return enMeta[1].toLowerCase();
  return 'utf-8';
}

// Decodifica un buffer de texto (HTML o TXT) respetando su codificación.
export function decodificarTexto(buffer: Buffer, contentType = ''): string {
  const charset = detectarCharset(buffer, contentType);
  const etiqueta =
    charset === 'iso-8859-1' || charset === 'latin1' || charset === 'windows-1252' || charset === 'cp1252'
      ? 'windows-1252'
      : 'utf-8';
  try {
    return new TextDecoder(etiqueta).decode(buffer);
  } catch {
    return new TextDecoder('utf-8').decode(buffer);
  }
}

// Valida la URL del AIP y exige http:// o https://.
function normalizarUrlAip(url: string): URL {
  let destino: URL;
  try {
    destino = new URL(url.trim());
  } catch {
    throw new Error('La URL no es válida');
  }
  if (destino.protocol !== 'http:' && destino.protocol !== 'https:') {
    throw new Error('Solo se admiten direcciones http:// o https://');
  }
  return destino;
}

// Descarga el documento del AIP (página HTML o PDF) sin interpretarlo.
async function descargarAip(destino: URL): Promise<{ datos: Buffer; contentType: string }> {
  let respuesta: Response;
  try {
    respuesta = await net.fetch(destino.toString(), {
      headers: {
        'User-Agent': 'StandDeck/0.2 (VATSIM Spain)',
        Accept: 'text/html,application/xhtml+xml,application/pdf;q=0.9,*/*;q=0.8',
      },
      signal: AbortSignal.timeout(TIEMPO_MAXIMO_DESCARGA_MS),
      redirect: 'follow',
    });
  } catch (error) {
    throw new Error(`No se pudo descargar el AIP: ${mensajeDeError(error)}`);
  }
  if (!respuesta.ok) {
    throw new Error(`El servidor respondió HTTP ${respuesta.status} ${respuesta.statusText}`.trim());
  }

  const longitud = Number(respuesta.headers.get('content-length') ?? '0');
  if (Number.isFinite(longitud) && longitud > TAMANO_MAXIMO_AIP) {
    throw new Error(`El archivo descargado es demasiado grande (${Math.round(longitud / 1048576)} MB)`);
  }
  const datos = Buffer.from(await respuesta.arrayBuffer());
  if (datos.byteLength > TAMANO_MAXIMO_AIP) {
    throw new Error('El archivo descargado es demasiado grande (más de 25 MB)');
  }
  return { datos, contentType: respuesta.headers.get('content-type') ?? '' };
}

function lineasDeLog(
  cabecera: string,
  resumen: { stands: number; avisos: number; errores: number },
  avisos: readonly AvisoParseo[],
  notas: readonly string[],
): string[] {
  const lineas = [
    cabecera,
    `${resumen.stands} stands parseados, ${resumen.avisos} warnings, ${resumen.errores} errores`,
    ...notas,
  ];
  const mostrados = avisos.slice(0, MAX_AVISOS_EN_LOG);
  for (const aviso of mostrados) {
    lineas.push(`AVISO: ${aviso.mensaje}`);
  }
  if (avisos.length > mostrados.length) {
    lineas.push(`… y ${avisos.length - mostrados.length} avisos más`);
  }
  return lineas;
}

// Sufijo de caché para documentos múltiples: -1, -2... (sin sufijo si hay uno).
function sufijoDocumento(total: number, indice: number): string {
  return total > 1 ? `-${indice + 1}` : '';
}

function guardarDocumentosRaw(codigo: string, documentos: readonly DocumentoAip[]): void {
  documentos.forEach((documento, indice) => {
    const sufijo = sufijoDocumento(documentos.length, indice);
    if (documento.tipo === 'html') persistencia.guardarHTMLRaw(codigo, documento.html, sufijo);
    else persistencia.guardarPdfRaw(codigo, documento.datos, sufijo);
  });
}

// Guarda los documentos de una recarga pendiente y devuelve sus rutas relativas a la caché.
function guardarDocumentosPendientes(codigo: string, documentos: readonly DocumentoAip[]): string[] {
  persistencia.eliminarAipPendiente(codigo);
  const rutas: string[] = [];
  documentos.forEach((documento, indice) => {
    const sufijo = sufijoDocumento(documentos.length, indice);
    if (documento.tipo === 'html') {
      persistencia.guardarHTMLPendiente(codigo, documento.html, sufijo);
      rutas.push(`cache/${codigo}-aip-pendiente${sufijo}.html`);
    } else {
      persistencia.guardarPdfPendiente(codigo, documento.datos, sufijo);
      rutas.push(`cache/${codigo}-aip-pendiente${sufijo}.pdf`);
    }
  });
  return rutas;
}

// Comprueba la coherencia documento ↔ aeropuerto y parsea un HTML del AIP.
// `nombrePista` es el nombre del fichero o la URL (para identificar el aeropuerto si el
// HTML no lo indica en el título).
function parsearHtmlAip(
  codigo: string,
  html: string,
  fuente: string,
  nombrePista: string,
): ResultadoParserAIP {
  const detectado =
    detectarIcaoEnHtml(html) ?? detectarIcaoEnNombre(nombrePista) ?? detectarIcaoEnNombre(fuente);
  comprobarIcaoDocumento(codigo, detectado);
  return parsearAIPDetallado(html, codigo, cargarAircraftDbLocal());
}

// Comprueba la coherencia documento ↔ aeropuerto y parsea un PDF del AIP.
async function parsearPdfAip(
  codigo: string,
  datos: Uint8Array,
  fuente: string,
  nombrePista: string,
): Promise<ResultadoParserPdf> {
  const parseo = await parsearAIPDesdePdf(datos, codigo, cargarAircraftDbLocal());
  const detectado =
    parseo.icaoDetectado ?? detectarIcaoEnNombre(nombrePista) ?? detectarIcaoEnNombre(fuente);
  comprobarIcaoDocumento(codigo, detectado);
  return parseo;
}

// Une los resultados de varios documentos (si hay uno, lo devuelve tal cual).
function combinarParseados(parseados: readonly ParseadoAip[], nombres: readonly string[]): ResultadoParserAIP {
  if (parseados.length === 1) return parseados[0].parseo;
  return combinarResultadosAip(
    parseados.map((documento, indice) => ({
      nombre: nombres[indice] ?? `documento ${indice + 1}`,
      stands: documento.parseo.stands,
      avisos: documento.parseo.avisos,
      noDescifrables: documento.parseo.noDescifrables,
      maxAcftAjustes: documento.parseo.maxAcftAjustes,
    })),
  );
}

// Procesa un documento del AIP ya parseado (venga de HTML o de PDF).
// - Primera carga (sin stands.json): devuelve una revisión pendiente con todos los
//   stands como altas para que el usuario los edite y confirme la importación.
// - Si ya hay stands.json: NO sobrescribe. Calcula la revisión de cambios (diff por
//   campo, altas y bajas) contra el estado actual y el último aip-original.json.
//   - Sin cambios: actualiza aip-original.json y devuelve 'sin-cambios'.
//   - Con cambios: guarda el documento como pendiente y devuelve la revisión para que
//     el usuario elija qué aplicar ('revision-pendiente').
function procesarCargaAip(
  codigo: string,
  fuente: string,
  parseo: ResultadoParserAIP,
  documentos: readonly DocumentoAip[],
): ResultadoCargaAip {
  const cabecera = `Carga de AIP de ${codigo} (${fuente})`;
  const resumen = { stands: parseo.stands.length, avisos: parseo.avisos.length, errores: 0 };
  const totalNoDescifrables = parseo.noDescifrables.length;
  const notaNoDescifrables =
    totalNoDescifrables === 0
      ? ''
      : ` ${totalNoDescifrables} ${
          totalNoDescifrables === 1
            ? 'texto condicional no descifrable omitido'
            : 'textos condicionales no descifrables omitidos'
        }.`;
  const totalAjustesMaxAcft = parseo.maxAcftAjustes.length;
  const notaMaxAcft =
    totalAjustesMaxAcft === 0
      ? ''
      : ` ${totalAjustesMaxAcft} ${
          totalAjustesMaxAcft === 1
            ? 'valor de MAX ACFT ajustado u omitido'
            : 'valores de MAX ACFT ajustados u omitidos'
        } (solo se admite un código ICAO o una medida en metros; con dos aeronaves se elige la mayor).`;
  const notaMaxAcftLog =
    totalAjustesMaxAcft === 0
      ? []
      : [
          `MAX ACFT: ${totalAjustesMaxAcft} ${
            totalAjustesMaxAcft === 1 ? 'valor ajustado u omitido' : 'valores ajustados u omitidos'
          }; revisa los avisos del registro.`,
        ];

  guardarDocumentosRaw(codigo, documentos);

  const existentes = persistencia.cargarStands(codigo);
  if (existentes !== null) {
    // Recarga con datos en disco: nunca se sobrescribe sin revisión.
    if (parseo.stands.length === 0) {
      persistencia.eliminarAipPendiente(codigo);
      const mensaje =
        `El AIP de ${codigo} no contiene ningún stand válido. Se conservan los ${existentes.length} stands ` +
        'guardados; revisa los avisos del registro.';
      persistencia.registrarLogParseo(
        codigo,
        lineasDeLog(cabecera, resumen, parseo.avisos, [
          'AVISO: 0 stands parseados; no se modifica stands.json.',
        ]),
      );
      return {
        icao: codigo,
        estado: 'revision-pendiente',
        mensaje,
        stands: existentes,
        resumen,
        avisos: parseo.avisos,
        errores: [],
        noDescifrables: parseo.noDescifrables,
        maxAcftAjustes: parseo.maxAcftAjustes,
      };
    }

    // Medidas comunes, CODE máximo y radio: ancho, largo y alto del AIP se
    // escriben en los campos GRPlugin de los stands existentes; CODE máximo y
    // radio se deducen del AIP; se avisa si las medidas difieren de lo que ya había.
    const db = cargarAircraftDbLocal();
    const medidas = fusionarDimensionesAipEnStands(existentes, parseo.stands, db);
    const avisosMedidas: AvisoParseo[] = medidas.avisos.map((mensaje) => ({ icao: codigo, mensaje }));
    const standsActuales = medidas.stands;
    if (medidas.modificados > 0) {
      persistencia.guardarStands(codigo, standsActuales, 'Medidas, CODE máximo y radio del AIP → GRPlugin');
    }
    const avisosLog = [...parseo.avisos, ...avisosMedidas];
    const notaMedidas = medidas.modificados > 0
      ? [`Medidas de ancho, largo y alto, CODE máximo y radio del AIP escritos en ${medidas.modificados} stands.`]
      : [];
    const notaMedidasTexto = avisosMedidas.length > 0 || medidas.modificados > 0
      ? ` Medidas de ancho, largo y alto, CODE máximo y radio revisados: ${medidas.modificados} stands con cambios, ${avisosMedidas.length} diferencias notificadas.`
      : '';

    const incongruencias = incongruenciasAlImportarAip(standsActuales, parseo.stands, db);
    const notaIncongruencias =
      incongruencias.length === 0
        ? ''
        : incongruencias.length === 1
          ? ' 1 incongruencia entre el AIP y el GRPlugin (prevalece el AIP).'
          : ` ${incongruencias.length} incongruencias entre el AIP y el GRPlugin (prevalece el AIP).`;
    const aipPrevio = persistencia.cargarAipOriginal(codigo);
    const eliminadosPreviamente = persistencia.designadoresVistosEnEstado(codigo);
    const revision = calcularRevisionAip(
      codigo,
      standsActuales,
      parseo.stands,
      aipPrevio,
      parseo.noDescifrables,
      parseo.maxAcftAjustes,
      incongruencias,
      eliminadosPreviamente,
    );
    if (!hayCambios(revision)) {
      // Sin cambios: el AIP nuevo pasa a ser el original de referencia.
      persistencia.guardarAipOriginal(codigo, parseo.stands);
      persistencia.eliminarAipPendiente(codigo);
      const mensaje =
        `El AIP de ${codigo} no tiene cambios respecto a los ${existentes.length} stands guardados.` +
        notaMedidasTexto +
        notaNoDescifrables +
        notaMaxAcft +
        notaIncongruencias;
      persistencia.registrarLogParseo(
        codigo,
        lineasDeLog(cabecera, resumen, avisosLog, [
          `Recarga de AIP sin cambios (${existentes.length} stands en estado). Se actualiza aip-original.json.`,
          ...notaMedidas,
          ...notaMaxAcftLog,
          ...(incongruencias.length > 0
            ? [`Incongruencias con el GRPlugin (prevalece el AIP): ${incongruencias.length}.`]
            : []),
        ]),
      );
      return {
        icao: codigo,
        estado: 'sin-cambios',
        mensaje,
        stands: standsActuales,
        resumen,
        avisos: parseo.avisos,
        errores: [],
        avisosMedidas,
        noDescifrables: parseo.noDescifrables,
        maxAcftAjustes: parseo.maxAcftAjustes,
      };
    }

    const rutasPendientes = guardarDocumentosPendientes(codigo, documentos);
    const idRevision = registrarRevisionAip(revision, parseo.stands);
    const camposCambiados = revision.modificados.reduce((suma, stand) => suma + stand.cambios.length, 0);
    const mensaje =
      `El AIP de ${codigo} tiene cambios: ${camposCambiados} campos en ${revision.modificados.length} stands, ` +
      `${revision.altas.length} nuevos y ${revision.bajas.length} desaparecidos. ` +
      'Revisa y elige qué aplicar (o edita los stands nuevos antes de importarlos); el resto de datos AIP todavía no se ha modificado.' +
      notaMedidasTexto +
      notaNoDescifrables +
      notaMaxAcft +
      notaIncongruencias;
    persistencia.registrarLogParseo(
      codigo,
      lineasDeLog(cabecera, resumen, avisosLog, [
        `Recarga pendiente de revisión (el AIP tiene ${parseo.stands.length} stands): ` +
          `${revision.modificados.length} modificados (${camposCambiados} campos), ${revision.altas.length} nuevos ` +
          `(${revision.altasPreviamenteEliminadas.length} eliminados previamente), ` +
          `${revision.bajas.length} desaparecidos. No se modifica el resto de stands.json.${notaNoDescifrables}`,
        rutasPendientes.length === 1
          ? `Documento guardado en ${rutasPendientes[0]}.`
          : `Documentos guardados en ${rutasPendientes.join(', ')}.`,
        ...notaMedidas,
        ...notaMaxAcftLog,
        ...(incongruencias.length > 0
          ? [`Incongruencias con el GRPlugin (prevalece el AIP): ${incongruencias.length}.`]
          : []),
      ]),
    );
    return {
      icao: codigo,
      estado: 'revision-pendiente',
      mensaje,
      stands: standsActuales,
      resumen,
      avisos: parseo.avisos,
      errores: [],
      idRevision,
      revision,
      avisosMedidas,
      noDescifrables: parseo.noDescifrables,
      maxAcftAjustes: parseo.maxAcftAjustes,
    };
  }

  if (parseo.stands.length === 0) {
    const mensaje = `El AIP de ${codigo} no contiene ningún stand válido. Revisa los avisos del registro.`;
    persistencia.registrarLogParseo(
      codigo,
      lineasDeLog(cabecera, resumen, parseo.avisos, [
        'AVISO: 0 stands parseados; no se guarda stands.json.',
      ]),
    );
    return {
      icao: codigo,
      estado: 'cargada',
      mensaje,
      stands: [],
      resumen,
      avisos: parseo.avisos,
      errores: [],
      noDescifrables: parseo.noDescifrables,
      maxAcftAjustes: parseo.maxAcftAjustes,
    };
  }

  // Primera carga: todos los stands se presentan como altas en el resumen de la
  // importación para que el usuario pueda editarlos antes de confirmar.
  const rutasPendientes = guardarDocumentosPendientes(codigo, documentos);
  const revision: RevisionAip = {
    icao: codigo,
    standsAip: parseo.stands.length,
    standsActuales: 0,
    modificados: [],
    altas: parseo.stands,
    altasPreviamenteEliminadas: [],
    bajas: [],
    noDescifrables: [...parseo.noDescifrables],
    maxAcftAjustes: [...parseo.maxAcftAjustes],
    incongruencias: [],
  };
  const idRevision = registrarRevisionAip(revision, parseo.stands);
  const mensaje =
    `El AIP de ${codigo} tiene ${parseo.stands.length} stands nuevos. Revisa y edita los datos antes de importarlos; ` +
    'todavía no se ha modificado nada.' +
    notaNoDescifrables +
    notaMaxAcft;
  persistencia.registrarLogParseo(
    codigo,
    lineasDeLog(cabecera, resumen, parseo.avisos, [
      `Importación inicial pendiente de revisión (${parseo.stands.length} stands nuevos). No se modifica stands.json todavía.${notaNoDescifrables}`,
      rutasPendientes.length === 1
        ? `Documento guardado en ${rutasPendientes[0]}.`
        : `Documentos guardados en ${rutasPendientes.join(', ')}.`,
      ...notaMaxAcftLog,
    ]),
  );
  return {
    icao: codigo,
    estado: 'revision-pendiente',
    mensaje,
    stands: [],
    resumen,
    avisos: parseo.avisos,
    errores: [],
    idRevision,
    revision,
    noDescifrables: parseo.noDescifrables,
    maxAcftAjustes: parseo.maxAcftAjustes,
  };
}

// Descarga y parsea una o varias URL del AIP (HTML o PDF) sin tocar los datos
// guardados. Cada documento se valida, se descarga y se parsea por separado; los
// resultados se unen en un único conjunto de stands (sin duplicados). Lo usan la
// carga normal y la comprobación de cambios de todos los aeropuertos.
export async function descargarYParsearUrlsAip(
  codigo: string,
  urlsIndicadas: readonly string[],
): Promise<DescargaUrlsAip> {
  const urls = [...new Set(urlsIndicadas.map((url) => url.trim()).filter((url) => url !== ''))];
  if (urls.length === 0) throw new Error('No hay ninguna URL del AIP');
  const parseados: ParseadoAip[] = [];
  const destinos = urls.map((url, indice) => {
    try {
      return normalizarUrlAip(url);
    } catch (error) {
      const mensaje = mensajeDeError(error);
      throw new Error(urls.length > 1 ? `URL ${indice + 1} (${url}): ${mensaje}` : mensaje);
    }
  });
  for (let indice = 0; indice < urls.length; indice += 1) {
    const url = urls[indice];
    const destino = destinos[indice];
    try {
      const descarga = await descargarAip(destino);
      const fuenteDocumento = `URL ${url}`;
      if (esPdf(descarga.datos) || /application\/pdf/i.test(descarga.contentType)) {
        const parseo = await parsearPdfAip(codigo, descarga.datos, fuenteDocumento, url);
        parseados.push({ contenido: { tipo: 'pdf', datos: descarga.datos }, parseo });
      } else {
        const html = decodificarTexto(descarga.datos, descarga.contentType);
        const parseo = parsearHtmlAip(codigo, html, fuenteDocumento, url);
        parseados.push({ contenido: { tipo: 'html', html }, parseo });
      }
    } catch (error) {
      const mensaje = mensajeDeError(error);
      throw new Error(urls.length > 1 ? `${url}: ${mensaje}` : mensaje);
    }
  }
  return {
    parseo: combinarParseados(parseados, urls),
    documentos: parseados.map((documento) => documento.contenido),
  };
}

// Carga una o varias URL del AIP (HTML o PDF). Cada documento se valida, se
// descarga y se parsea por separado; los resultados se unen en un único conjunto
// de stands (sin duplicados) que se compara con lo que ya hay cargado.
export async function cargarAipDesdeUrl(
  icao: string,
  urlsIndicadas: readonly string[],
): Promise<ResultadoCargaAip> {
  const codigo = persistencia.normalizarIcao(icao);
  const urls = [...new Set(urlsIndicadas.map((url) => url.trim()).filter((url) => url !== ''))];
  if (urls.length === 0) throw new Error('No hay ninguna URL del AIP');
  const fuente = urls.length === 1 ? `URL ${urls[0]}` : `URLs ${urls.join(', ')}`;
  const cabecera = `Carga de AIP de ${codigo} (${fuente})`;

  let descarga: DescargaUrlsAip;
  try {
    descarga = await descargarYParsearUrlsAip(codigo, urls);
  } catch (error) {
    persistencia.registrarLogParseo(codigo, [cabecera, `ERROR: ${mensajeDeError(error)}`]);
    throw error;
  }

  const resultado = procesarCargaAip(codigo, fuente, descarga.parseo, descarga.documentos);
  // Recuerda las URL válidas para poder recargar el AIP con un clic.
  try {
    persistencia.guardarUrlsAip(codigo, urls);
  } catch (error) {
    persistencia.registrarLogParseo(codigo, [
      `AVISO: no se pudieron recordar las URL del AIP: ${mensajeDeError(error)}`,
    ]);
  }
  return resultado;
}

// Carga uno o varios archivos del AIP (HTML o PDF). Cada archivo se valida y se
// parsea por separado; los resultados se unen en un único conjunto de stands
// (sin duplicados) que se compara con lo que ya hay cargado en la aplicación.
export async function cargarAipDesdeArchivo(
  icao: string,
  rutasIndicadas?: readonly string[],
): Promise<ResultadoCargaAip | null> {
  const codigo = persistencia.normalizarIcao(icao);
  let rutas: string[];
  if (rutasIndicadas !== undefined) {
    rutas = [...new Set(rutasIndicadas.map((ruta) => ruta.trim()).filter((ruta) => ruta !== ''))];
  } else {
    const delEntorno = rutasDeDiagnostico('aip');
    if (delEntorno !== null) {
      rutas = [...new Set(delEntorno)];
    } else {
      const carpetaRecordada = obtenerCarpetaArchivoRecordada('aip');
      const seleccion = await dialog.showOpenDialog({
        title: `Cargar AIP de ${codigo} (uno o varios archivos HTML o PDF)`,
        ...(carpetaRecordada !== null ? { defaultPath: carpetaRecordada } : {}),
        properties: ['openFile', 'multiSelections'],
        filters: [
          { name: 'Documento del AIP (*.html, *.htm, *.pdf)', extensions: ['html', 'htm', 'pdf'] },
          { name: 'Todos los archivos', extensions: ['*'] },
        ],
      });
      if (seleccion.canceled || seleccion.filePaths.length === 0) return null;
      rutas = [...new Set(seleccion.filePaths)];
      const primeraRuta = rutas[0];
      if (primeraRuta !== undefined) recordarCarpetaArchivo('aip', primeraRuta);
    }
  }
  if (rutas.length === 0) return null;

  const nombres = rutas.map((ruta) => path.basename(ruta));
  const fuente = rutas.length === 1 ? `archivo ${nombres[0]}` : `archivos ${nombres.join(', ')}`;
  const cabecera = `Carga de AIP de ${codigo} (${fuente})`;
  const parseados: ParseadoAip[] = [];

  try {
    for (let indice = 0; indice < rutas.length; indice += 1) {
      const ruta = rutas[indice] ?? '';
      const nombre = nombres[indice] ?? ruta;
      let buffer: Buffer;
      try {
        buffer = fs.readFileSync(ruta);
      } catch (error) {
        throw new Error(`No se pudo leer el archivo ${nombre}: ${mensajeDeError(error)}`);
      }
      try {
        const fuenteDocumento = `archivo ${nombre}`;
        if (esPdf(buffer) || /\.pdf$/i.test(ruta)) {
          const parseo = await parsearPdfAip(codigo, buffer, fuenteDocumento, nombre);
          parseados.push({ contenido: { tipo: 'pdf', datos: buffer }, parseo });
        } else {
          const html = decodificarTexto(buffer);
          const parseo = parsearHtmlAip(codigo, html, fuenteDocumento, nombre);
          parseados.push({ contenido: { tipo: 'html', html }, parseo });
        }
      } catch (error) {
        const mensaje = mensajeDeError(error);
        throw new Error(rutas.length > 1 ? `${nombre}: ${mensaje}` : mensaje);
      }
    }
  } catch (error) {
    persistencia.registrarLogParseo(codigo, [cabecera, `ERROR: ${mensajeDeError(error)}`]);
    throw error;
  }

  const parseo = combinarParseados(parseados, nombres);
  return procesarCargaAip(
    codigo,
    fuente,
    parseo,
    parseados.map((documento) => documento.contenido),
  );
}
