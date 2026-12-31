// Parser de PDFs del AIP de ENAIRE: extrae los stands de la tabla PRKG.
//
// Los PDF del AIP tienen capa de texto. Cada texto se coloca por su posición:
// se agrupan los textos en líneas (misma Y) y cada línea se reparte en columnas
// según los centros de la cabecera de la tabla de esa página (PRKG, RAMPA,
// COORD, SALIDA, MAX ACFT, APROAR, OBSERVACIONES). Las páginas sin esa cabecera
// (planos, notas) se ignoran. Las líneas sin coordenada que solo ocupan la
// columna OBSERVACIONES se añaden a la fila anterior: así las observaciones
// repartidas en varias líneas se interpretan completas.
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
// El worker se importa en el mismo proceso: registra globalThis.pdfjsWorker y pdfjs lo
// usa como "fake worker" sin cargar ningún fichero externo (funciona empaquetado).
import 'pdfjs-dist/legacy/build/pdf.worker.mjs';
import type { AjusteMaxAcft, AvisoParseo, IncompatibilidadNoDescifrable, StandAIP } from '../shared/types';
import { parsearCoordenadaDMS } from '../shared/coords';
import { claveStand } from '../shared/emparejamiento';
import { detectarIcaoEnTexto } from '../shared/coherencia';
import {
  analizarIncompatibilidades,
  interpretarSalida,
  mensajeAjusteMaxAcft,
  type ResultadoParserAIP,
} from './parser-aip';
import {
  interpretarDimensionesAip,
  interpretarUsoAip,
  normalizarMaxAcft,
  type AircraftDatabase,
} from '../shared/aircraft-db';

export const ERROR_TABLA_PRKG_PDF = 'No se detectó la tabla PRKG en el PDF';
export const ERROR_PDF_ILEGIBLE = 'No se pudo leer el PDF';

const MAX_PAGINAS = 120;
const TOLERANCIA_LINEA = 2; // puntos: textos con Y más próximas van en la misma línea
const MAX_LINEAS_CABECERA_DOCUMENTO = 8; // líneas iniciales donde se busca "AD 2-XXXX"

export interface ResultadoParserPdf extends ResultadoParserAIP {
  icaoDetectado: string | null;
  paginas: number;
}

interface Fragmento {
  texto: string;
  x: number;
  y: number;
  ancho: number;
  centro: number;
}

interface Linea {
  y: number;
  fragmentos: Fragmento[];
}

type CampoColumna = 'designador' | 'rampa' | 'coord' | 'salida' | 'maxAcft' | 'observaciones';

interface Columna {
  campo: CampoColumna | null; // null = columna que no se usa (p. ej. APROAR)
  centro: number;
}

interface FilaEnCurso {
  designador: string;
  rampa: string;
  lat: number;
  lon: number;
  salida: string;
  maxAcft: string;
  observaciones: string[];
}

interface Reparto {
  porCampo: Map<CampoColumna, string[]>;
  // true si todos los fragmentos de la línea caen en la columna OBSERVACIONES
  todasEnObservaciones: boolean;
}

function mensajeDeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

// Cabecera del fichero PDF en los primeros bytes (algunos PDF llevan basura delante).
export function esPdf(datos: Uint8Array): boolean {
  const limite = Math.min(datos.length, 1024);
  return Buffer.from(datos.subarray(0, limite)).toString('latin1').includes('%PDF-');
}

function normalizarCabecera(texto: string): string {
  return texto
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toUpperCase();
}

function campoDeCabecera(texto: string): CampoColumna | null {
  const nombre = normalizarCabecera(texto);
  if (/^PRKG\b/.test(nombre)) return 'designador';
  if (/^RAMPA?\b/.test(nombre)) return 'rampa';
  if (/^COOR/.test(nombre)) return 'coord';
  if (/^SALIDA\b/.test(nombre)) return 'salida';
  if (/^MAX\b/.test(nombre)) return 'maxAcft';
  if (/^OBSERV/.test(nombre) || /^REMARK/.test(nombre) || /^RMK\b/.test(nombre)) return 'observaciones';
  return null;
}

function esCabeceraAproar(texto: string): boolean {
  const nombre = normalizarCabecera(texto);
  return /^APROAR\b/.test(nombre) || /^NOSE\b/.test(nombre);
}

// Línea que abre las notas al pie al terminar la tabla ("Observaciones // Remarks:").
// No debe confundirse con "REMARKS" de la fila bilingüe de la cabecera.
function esLineaDeNotas(linea: Linea): boolean {
  return linea.fragmentos.some((fragmento) => {
    const nombre = normalizarCabecera(fragmento.texto);
    return /^OBSERVACIONES\b/.test(nombre) || /^REMARKS\b\s*[:(]/.test(nombre);
  });
}

// Designador de una nota al pie ("(3)"), no de un stand.
function esDesignadorDeNota(designador: string): boolean {
  return /^\(\d+\)$/.test(designador);
}

function extraerFragmentos(items: readonly unknown[]): Fragmento[] {
  const fragmentos: Fragmento[] = [];
  for (const bruto of items) {
    if (typeof bruto !== 'object' || bruto === null) continue;
    const item = bruto as { str?: unknown; transform?: unknown; width?: unknown };
    if (typeof item.str !== 'string') continue;
    const texto = item.str.replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim();
    if (texto === '') continue;
    const transform = item.transform;
    if (!Array.isArray(transform) || transform.length < 6) continue;
    const x = Number(transform[4]);
    const y = Number(transform[5]);
    if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
    const ancho =
      typeof item.width === 'number' && Number.isFinite(item.width) ? item.width : texto.length * 4;
    fragmentos.push({ texto, x, y, ancho, centro: x + ancho / 2 });
  }
  return fragmentos;
}

// Agrupa los fragmentos en líneas: misma Y (con tolerancia) y ordenados por X.
function construirLineas(fragmentos: readonly Fragmento[]): Linea[] {
  const ordenados = [...fragmentos].sort((a, b) => b.y - a.y || a.x - b.x);
  const lineas: Linea[] = [];
  for (const fragmento of ordenados) {
    const ultima = lineas[lineas.length - 1];
    if (ultima !== undefined && Math.abs(ultima.y - fragmento.y) <= TOLERANCIA_LINEA) {
      ultima.fragmentos.push(fragmento);
    } else {
      lineas.push({ y: fragmento.y, fragmentos: [fragmento] });
    }
  }
  for (const linea of lineas) linea.fragmentos.sort((a, b) => a.x - b.x);
  return lineas;
}

// Devuelve las columnas de la tabla si la línea es su cabecera (contiene PRKG y COORD).
function analizarCabecera(linea: Linea): Columna[] | null {
  let hayPrkg = false;
  let hayCoord = false;
  const columnas: Columna[] = [];

  for (let i = 0; i < linea.fragmentos.length; i += 1) {
    const fragmento = linea.fragmentos[i];
    if (fragmento === undefined) continue;
    const siguiente = linea.fragmentos[i + 1];
    // Cabeceras partidas en dos columnas: "MAX" + "ACFT" se centran juntas.
    if (
      normalizarCabecera(fragmento.texto) === 'MAX' &&
      siguiente !== undefined &&
      normalizarCabecera(siguiente.texto) === 'ACFT'
    ) {
      columnas.push({ campo: 'maxAcft', centro: (fragmento.centro + siguiente.centro) / 2 });
      i += 1;
      continue;
    }
    const campo = campoDeCabecera(fragmento.texto);
    if (campo === 'designador') hayPrkg = true;
    if (campo === 'coord') hayCoord = true;
    if (campo !== null || esCabeceraAproar(fragmento.texto)) {
      columnas.push({ campo, centro: fragmento.centro });
    }
  }
  if (!hayPrkg || !hayCoord) return null;

  columnas.sort((a, b) => a.centro - b.centro);
  // Si una cabecera viene partida ("MAX" + "ACFT"), sobra la segunda columna del mismo campo.
  const vistas = new Set<CampoColumna>();
  const resultado: Columna[] = [];
  for (const columna of columnas) {
    if (columna.campo === null) {
      resultado.push(columna);
      continue;
    }
    if (vistas.has(columna.campo)) continue;
    vistas.add(columna.campo);
    resultado.push(columna);
  }
  return resultado;
}

// Bordes de cada columna: punto medio entre los centros de columnas consecutivas.
function bordesDeColumnas(columnas: readonly Columna[]): number[] {
  const bordes: number[] = [Number.NEGATIVE_INFINITY];
  for (let i = 1; i < columnas.length; i += 1) {
    const anterior = columnas[i - 1]?.centro ?? 0;
    const actual = columnas[i]?.centro ?? 0;
    bordes.push((anterior + actual) / 2);
  }
  bordes.push(Number.POSITIVE_INFINITY);
  return bordes;
}

// Reparte los fragmentos de una línea entre las columnas de la tabla.
function repartirEnColumnas(fragmentos: readonly Fragmento[], columnas: readonly Columna[]): Reparto {
  const bordes = bordesDeColumnas(columnas);
  const porCampo = new Map<CampoColumna, string[]>();
  let enObservaciones = 0;
  let enOtras = 0;

  for (const fragmento of fragmentos) {
    let indice = -1;
    for (let i = 0; i < columnas.length; i += 1) {
      if (fragmento.centro >= (bordes[i] ?? 0) && fragmento.centro < (bordes[i + 1] ?? 0)) {
        indice = i;
        break;
      }
    }
    const campo = indice === -1 ? null : (columnas[indice]?.campo ?? null);
    if (campo === null) {
      enOtras += 1;
      continue;
    }
    if (campo === 'observaciones') enObservaciones += 1;
    else enOtras += 1;
    const lista = porCampo.get(campo);
    if (lista === undefined) porCampo.set(campo, [fragmento.texto]);
    else lista.push(fragmento.texto);
  }

  return { porCampo, todasEnObservaciones: enObservaciones > 0 && enOtras === 0 };
}

function textoDe(reparto: Reparto, campo: CampoColumna): string {
  return (reparto.porCampo.get(campo) ?? []).join(' ').replace(/\s+/g, ' ').trim();
}

// "-" y "–" significan "sin dato" en las tablas del AIP.
function limpiarGuion(texto: string): string {
  const plano = texto.replace(/\s+/g, ' ').trim();
  return /^[-–—]+$/.test(plano) ? '' : plano;
}

export async function parsearAIPDesdePdf(
  datos: Uint8Array,
  icao: string,
  db: AircraftDatabase | null = null,
): Promise<ResultadoParserPdf> {
  if (!(datos instanceof Uint8Array) || datos.byteLength === 0) {
    throw new Error('El PDF está vacío');
  }
  const codigo = icao.trim().toUpperCase();
  if (!/^[A-Z]{4}$/.test(codigo)) {
    throw new Error(`Código de aeropuerto no válido: ${icao}`);
  }
  if (!esPdf(datos)) {
    throw new Error(`${ERROR_PDF_ILEGIBLE}: el archivo no es un PDF`);
  }

  // Copia: pdfjs transfiere el búfer y el llamador puede necesitarlo (caché).
  const tarea = getDocument({
    data: new Uint8Array(datos),
    useSystemFonts: true,
    isEvalSupported: false,
    verbosity: 0,
  });

  let documento;
  try {
    documento = await tarea.promise;
  } catch (error) {
    await tarea.destroy().catch(() => undefined);
    throw new Error(`${ERROR_PDF_ILEGIBLE}: ${mensajeDeError(error)}`);
  }

  const avisos: AvisoParseo[] = [];
  const noDescifrables: IncompatibilidadNoDescifrable[] = [];
  const maxAcftAjustes: AjusteMaxAcft[] = [];
  const filas: FilaEnCurso[] = [];
  let icaoDetectado: string | null = null;
  let cabecerasEncontradas = 0;
  const totalPaginas = documento.numPages;
  const paginasALeer = Math.min(totalPaginas, MAX_PAGINAS);
  if (totalPaginas > MAX_PAGINAS) {
    avisos.push({ mensaje: `El PDF tiene ${totalPaginas} páginas; solo se leen las ${MAX_PAGINAS} primeras.` });
  }

  try {
    for (let numero = 1; numero <= paginasALeer; numero += 1) {
      let lineas: Linea[];
      try {
        const pagina = await documento.getPage(numero);
        const contenido = await pagina.getTextContent();
        lineas = construirLineas(extraerFragmentos(contenido.items));
      } catch (error) {
        avisos.push({ mensaje: `Página ${numero} ilegible: ${mensajeDeError(error)}` });
        continue;
      }

      if (icaoDetectado === null) {
        const cabeceraPagina = lineas
          .slice(0, MAX_LINEAS_CABECERA_DOCUMENTO)
          .map((linea) => linea.fragmentos.map((fragmento) => fragmento.texto).join(' '))
          .join('\n');
        icaoDetectado = detectarIcaoEnTexto(cabeceraPagina);
      }

      // Cada página con tabla repite su propia cabecera y puede tener otras X.
      let columnas: Columna[] | null = null;
      let ultima: FilaEnCurso | null = null;

      for (const linea of lineas) {
        const cabecera = analizarCabecera(linea);
        if (cabecera !== null) {
          columnas = cabecera;
          ultima = null;
          cabecerasEncontradas += 1;
          continue;
        }
        if (columnas === null) continue;
        // Las notas al pie van después de la tabla: se deja de leer la tabla en esta página.
        if (esLineaDeNotas(linea)) {
          columnas = null;
          ultima = null;
          continue;
        }

        const reparto = repartirEnColumnas(linea.fragmentos, columnas);
        const textoCoord = textoDe(reparto, 'coord');

        if (textoCoord !== '') {
          const designador = textoDe(reparto, 'designador');
          // "(3)" en la columna PRKG es una nota al pie: termina la tabla.
          if (esDesignadorDeNota(designador)) {
            columnas = null;
            ultima = null;
            continue;
          }
          if (designador === '') {
            avisos.push({
              fila: filas.length + 1,
              mensaje: `Página ${numero}: fila con coordenada sin designador; se ignora la fila`,
            });
            ultima = null;
            continue;
          }
          // Coordenada no válida ("-", "–"): se avisa, pero el stand se añade igualmente.
          let coordenada = parsearCoordenadaDMS(textoCoord);
          if (coordenada === null) {
            avisos.push({
              fila: filas.length + 1,
              mensaje: `Página ${numero} (${designador}): coordenada no válida "${textoCoord}"; se añade sin coordenadas`,
            });
            coordenada = { lat: Number.NaN, lon: Number.NaN };
          }
          const observaciones = textoDe(reparto, 'observaciones');
          const fila: FilaEnCurso = {
            designador,
            rampa: textoDe(reparto, 'rampa'),
            lat: coordenada.lat,
            lon: coordenada.lon,
            salida: textoDe(reparto, 'salida'),
            maxAcft: textoDe(reparto, 'maxAcft'),
            observaciones: observaciones === '' ? [] : [observaciones],
          };
          filas.push(fila);
          ultima = fila;
          continue;
        }

        // Línea sin coordenada: continuación de las observaciones de la fila anterior.
        if (reparto.todasEnObservaciones && ultima !== null) {
          const texto = textoDe(reparto, 'observaciones');
          if (texto !== '') ultima.observaciones.push(texto);
        }
      }
    }
  } finally {
    await tarea.destroy().catch(() => undefined);
  }

  if (cabecerasEncontradas === 0) {
    throw new Error(ERROR_TABLA_PRKG_PDF);
  }

  const stands: StandAIP[] = [];
  const vistos = new Set<string>();
  const conocidos = new Set(filas.map((fila) => fila.designador.toUpperCase()));
  filas.forEach((fila, indice) => {
    const rampa = limpiarGuion(fila.rampa);
    // La rampa especificada forma parte de la identidad: el mismo designador en
    // rampas distintas son stands distintos; en la misma rampa es duplicado.
    const clave = claveStand(fila.designador, rampa);
    if (vistos.has(clave)) {
      avisos.push({
        fila: indice + 1,
        mensaje:
          `Fila ${indice + 1}: designador duplicado "${fila.designador}"` +
          `${rampa === '' ? '' : ` (rampa ${rampa})`}; se conserva el primero`,
      });
      return;
    }
    vistos.add(clave);
    const observaciones = fila.observaciones.join('\n');
    const maxAcftBruto = limpiarGuion(fila.maxAcft);
    const maxAcftNormalizado = normalizarMaxAcft(maxAcftBruto, db);
    const maxAcft = maxAcftNormalizado.valor;
    if (maxAcftNormalizado.ajuste !== undefined) {
      const ajuste: AjusteMaxAcft = {
        designador: fila.designador,
        texto: maxAcftBruto,
        resultado: maxAcft,
        motivo: maxAcftNormalizado.ajuste.motivo,
        detalle: maxAcftNormalizado.ajuste.detalle,
      };
      maxAcftAjustes.push(ajuste);
      avisos.push({ fila: indice + 1, mensaje: mensajeAjusteMaxAcft(indice + 1, fila.designador, ajuste) });
    }
    const analisis = analizarIncompatibilidades(observaciones, conocidos);
    for (const textoNoDescifrable of analisis.noDescifrables) {
      noDescifrables.push({ designador: fila.designador, texto: textoNoDescifrable });
      avisos.push({
        fila: indice + 1,
        mensaje:
          `Fila ${indice + 1} (${fila.designador}): texto condicional no descifrable; ` +
          `se omite «${textoNoDescifrable}»`,
      });
    }
    const stand: StandAIP = {
      icao: codigo,
      designador: fila.designador,
      rampa,
      lat: fila.lat,
      lon: fila.lon,
      salida: interpretarSalida(fila.salida),
      maxAcft,
      incompatibilidades: analisis.designadores,
    };
    const use = interpretarUsoAip(`${maxAcft}\n${observaciones}`);
    if (use !== '') stand.use = use;
    const dimensiones = interpretarDimensionesAip(maxAcft, observaciones);
    if (dimensiones.wingspanM !== null) stand.wingspanM = dimensiones.wingspanM;
    if (dimensiones.lengthM !== null) stand.lengthM = dimensiones.lengthM;
    if (dimensiones.heightM !== null) stand.heightM = dimensiones.heightM;
    stands.push(stand);
  });

  return { stands, avisos, noDescifrables, maxAcftAjustes, icaoDetectado, paginas: totalPaginas };
}
