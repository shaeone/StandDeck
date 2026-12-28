// Parser del HTML del AIP de ENAIRE: extrae los stands de la tabla PRKG.
//
// La tabla se localiza por el texto de sus cabeceras (PRKG y COORD/COOR), nunca por
// posición. Se admiten cabeceras con varias filas, rowspan/colspan y celdas con
// colspan en los datos. Coordenadas admitidas: formato con separadores
// (4*1*17:17.41"N 002*04*45.93"E) y formato compacto de ENAIRE (393253.57N 0024323.17E).
import { load } from 'cheerio/slim';
import type { Cheerio, CheerioAPI } from 'cheerio/slim';
import type { Element } from 'domhandler';
import type { AvisoParseo, Salida, StandAIP } from '../shared/types';
import { parsearCoordenadaDMS } from '../shared/coords';
import { separarTokenDesignadores } from '../shared/designadores';
import { interpretarDimensionesAip, interpretarUsoAip } from '../shared/aircraft-db';

export interface ResultadoParserAIP {
  stands: StandAIP[];
  avisos: AvisoParseo[];
}

export const ERROR_TABLA_PRKG = 'No se detectó la tabla PRKG en el HTML';

interface MapaColumnas {
  designador: number;
  rampa?: number;
  coord: number;
  salida?: number;
  maxAcft?: number;
  observaciones?: number;
  totalColumnas: number;
}

const PALABRAS_INCOMPATIBILIDAD_IGNORADAS = new Set([
  'A',
  'CON',
  'DE',
  'DEL',
  'E',
  'EL',
  'EN',
  'LA',
  'LAS',
  'LOS',
  'O',
  'PARA',
  'POR',
  'PRKG',
  'STAND',
  'STANDS',
  'U',
  'Y',
]);

function normalizar(texto: string): string {
  return texto
    .replace(/\u00a0/g, ' ')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

function normalizarCabecera(texto: string): string {
  return normalizar(texto).toUpperCase();
}

// Texto visible de una celda. Cada párrafo, elemento de lista o <br> queda en una
// línea distinta: así las observaciones posteriores a "INCOMP." no se mezclan.
function textoCelda(celda: Cheerio<Element>): string {
  celda.find('br').replaceWith('\n');
  celda.find('p, li, div').after('\n');
  return celda
    .text()
    .replace(/\u00a0/g, ' ')
    .split('\n')
    .map((parte) => parte.replace(/\s+/g, ' ').trim())
    .filter((parte) => parte !== '')
    .join('\n');
}

function aPlano(texto: string): string {
  return texto.replace(/\n/g, ' ').replace(/\s+/g, ' ').trim();
}

// Expande una fila a columnas: una celda con colspan ocupa tantas columnas como indica.
function expandirFila($: CheerioAPI, fila: Cheerio<Element>): string[] {
  const columnas: string[] = [];
  fila.children('td, th').each((_, nodo) => {
    const celda = $(nodo);
    const colspan = Number.parseInt(celda.attr('colspan') ?? '1', 10);
    const repeticiones = Number.isFinite(colspan) && colspan > 1 ? colspan : 1;
    const texto = textoCelda(celda);
    for (let i = 0; i < repeticiones; i += 1) columnas.push(texto);
  });
  return columnas;
}

function mapearColumnas(cabeceras: readonly string[]): MapaColumnas | null {
  let designador: number | undefined;
  let rampa: number | undefined;
  let coord: number | undefined;
  let salida: number | undefined;
  let maxAcft: number | undefined;
  let observaciones: number | undefined;

  cabeceras.forEach((texto, indice) => {
    const nombre = normalizarCabecera(texto);
    if (nombre === '') return;
    if (designador === undefined && /^PRKG\b/.test(nombre)) designador = indice;
    else if (rampa === undefined && /^RAMPA\b/.test(nombre)) rampa = indice;
    else if (coord === undefined && /^COOR/.test(nombre)) coord = indice;
    else if (salida === undefined && (/^SALIDA\b/.test(nombre) || /^EXIT\b/.test(nombre))) salida = indice;
    else if (maxAcft === undefined && (/^MAX[\s_]*ACFT\b/.test(nombre) || nombre === 'MAX')) maxAcft = indice;
    else if (observaciones === undefined && (/^OBSERV/.test(nombre) || /^REMARK/.test(nombre) || /^RMK\b/.test(nombre))) observaciones = indice;
  });

  if (designador === undefined || coord === undefined) return null;
  const mapa: MapaColumnas = { designador, coord, totalColumnas: cabeceras.length };
  if (rampa !== undefined) mapa.rampa = rampa;
  if (salida !== undefined) mapa.salida = salida;
  if (maxAcft !== undefined) mapa.maxAcft = maxAcft;
  if (observaciones !== undefined) mapa.observaciones = observaciones;
  return mapa;
}

// "-" y "–" significan "sin dato" en las tablas del AIP.
function limpiarGuion(texto: string): string {
  const plano = aPlano(texto);
  return /^[-–—]+$/.test(plano) ? '' : plano;
}

// Interpreta la columna SALIDA: textos ("Autónoma", "Remolcada") y códigos de
// ENAIRE ("A" = autónoma, "R" = remolcada). "A-R", "A/R", "A y R", "Ambas" o
// "Autónoma y remolcada" indican que las dos salidas son posibles. Los guiones
// o el vacío → desconocida.
export function interpretarSalida(texto: string): Salida {
  const normalizado = normalizar(texto);
  if (normalizado === '' || /^[-–—]+$/.test(normalizado)) return 'desconocida';
  // Se ignoran las notas entre paréntesis, como en "R (7)" o "A-R (2)".
  const sinNotas = normalizado.replace(/\([^)]*\)/g, ' ').replace(/\s+/g, ' ').trim();
  if (sinNotas === '' || /^[-–—]+$/.test(sinNotas)) return 'desconocida';
  if (/\bambas\b/.test(sinNotas)) return 'ambas';
  if (
    /\ba\s*[-–—/+]\s*r\b/.test(sinNotas) ||
    /\br\s*[-–—/+]\s*a\b/.test(sinNotas) ||
    /\ba\s+(?:y|o)\s+r\b/.test(sinNotas) ||
    /\br\s+(?:y|o)\s+a\b/.test(sinNotas)
  ) {
    return 'ambas';
  }
  const esAutonoma = /autonom|\bauto\b/.test(sinNotas);
  const esRemolcada = /remolc/.test(sinNotas);
  if (esAutonoma && esRemolcada) return 'ambas';
  if (esRemolcada) return 'remolcada';
  if (esAutonoma) return 'autonoma';
  const codigo = normalizado.replace(/\([^)]*\)/g, '').replace(/[\s.]+/g, '');
  if (codigo === 'a') return 'autonoma';
  if (codigo === 'r') return 'remolcada';
  return 'desconocida';
}

// Extrae los designadores incompatibles de la celda de observaciones.
// Cada párrafo que contiene "INCOMP." aporta sus tokens alfanuméricos separados
// por comas, espacios o guiones ("50-52" = stands 50 y 52); las notas entre
// paréntesis se descartan. `conocidos` son los designadores del aeropuerto: si
// un token completo es uno de ellos (p. ej. "PE-15"), no se parte por el guion.
export function extraerIncompatibilidades(
  observaciones: string,
  conocidos?: ReadonlySet<string>,
): string[] {
  if (!/INCOMP/i.test(observaciones)) return [];
  const resultado: string[] = [];
  const vistos = new Set<string>();

  for (const parrafo of observaciones.split('\n')) {
    // Sin \b inicial: en el HTML real hay celdas como "HEL MAX DIM 14 mINCOMP. 7D".
    const coincidencia = /INCOMP\.?\s*(.*)$/i.exec(parrafo);
    if (coincidencia === null) continue;
    const resto = (coincidencia[1] ?? '').replace(/\([^)]*\)/g, ' ');
    for (const bruto of resto.split(/[\s,;]+/)) {
      const token = bruto.replace(/^[^A-Za-z0-9]+|[^A-Za-z0-9]+$/g, '').toUpperCase();
      if (token === '' || !/[A-Z0-9]/.test(token)) continue;
      if (PALABRAS_INCOMPATIBILIDAD_IGNORADAS.has(token)) continue;
      for (const designador of separarTokenDesignadores(token, conocidos)) {
        const clave = designador.toUpperCase();
        if (clave === '' || PALABRAS_INCOMPATIBILIDAD_IGNORADAS.has(clave) || vistos.has(clave)) continue;
        vistos.add(clave);
        resultado.push(clave);
      }
    }
  }
  return resultado;
}

function buscarMapaDeColumnas($: CheerioAPI, $tabla: Cheerio<Element>): MapaColumnas | null {
  const filasCabecera = $tabla.find('thead tr').toArray();
  if (filasCabecera.length === 0) {
    const primera = $tabla.find('tr').first();
    if (primera.length > 0 && primera.find('th').length > 0) filasCabecera.push(primera.get(0) as Element);
  }

  const expandidas = filasCabecera.map((fila) => expandirFila($, $(fila)));

  // Se prefiere la fila de cabecera que ya contiene PRKG y COORD (las tablas
  // bilingües repiten la cabecera en dos filas).
  for (const cabeceras of expandidas) {
    const mapa = mapearColumnas(cabeceras);
    if (mapa !== null) return mapa;
  }

  // Si PRKG y COORD están en filas distintas, se combinan las cabeceras por columna.
  if (expandidas.length === 0) return null;
  const totalColumnas = Math.max(...expandidas.map((cabeceras) => cabeceras.length));
  const combinadas: string[] = [];
  for (let columna = 0; columna < totalColumnas; columna += 1) {
    const nombre = expandidas.map((cabeceras) => cabeceras[columna] ?? '').find((texto) => texto.trim() !== '');
    combinadas.push(nombre ?? '');
  }
  return mapearColumnas(combinadas);
}

export function parsearAIPDetallado(html: string, icao: string): ResultadoParserAIP {
  if (typeof html !== 'string' || html.trim() === '') {
    throw new Error('El HTML del AIP está vacío');
  }
  const codigo = icao.trim().toUpperCase();
  if (!/^[A-Z]{4}$/.test(codigo)) {
    throw new Error(`Código de aeropuerto no válido: ${icao}`);
  }

  const $ = load(html);
  // En las páginas con marcas de enmienda se conserva solo el texto vigente.
  $('.deletion, .viejo').remove();

  const tablas = $('table').toArray();
  for (const nodoTabla of tablas) {
    const $tabla = $(nodoTabla);
    const mapa = buscarMapaDeColumnas($, $tabla);
    if (mapa === null) continue;
    return extraerStands($, $tabla, mapa, codigo);
  }

  throw new Error(ERROR_TABLA_PRKG);
}

function extraerStands(
  $: CheerioAPI,
  $tabla: Cheerio<Element>,
  mapa: MapaColumnas,
  icao: string,
): ResultadoParserAIP {
  const stands: StandAIP[] = [];
  const avisos: AvisoParseo[] = [];
  const vistos = new Set<string>();
  const observacionesPorStand: string[] = [];

  const enTbody = $tabla.find('tbody tr').toArray();
  const filasDatos =
    enTbody.length > 0
      ? enTbody
      : $tabla
          .find('tr')
          .toArray()
          .filter((fila) => $(fila).closest('thead').length === 0 && $(fila).find('th').length === 0);

  filasDatos.forEach((nodoFila, indice) => {
    const numeroFila = indice + 1;
    const celdas = expandirFila($, $(nodoFila));

    if (celdas.length < mapa.totalColumnas) {
      avisos.push({
        fila: numeroFila,
        mensaje: `Fila ${numeroFila}: se esperaban ${mapa.totalColumnas} celdas y hay ${celdas.length}; se ignora la fila`,
      });
      return;
    }

    const designador = aPlano(celdas[mapa.designador] ?? '');
    if (designador === '') {
      avisos.push({
        fila: numeroFila,
        mensaje: `Fila ${numeroFila}: sin designador PRKG; se ignora la fila`,
      });
      return;
    }

    const textoCoord = aPlano(celdas[mapa.coord] ?? '');
    const coordenada = parsearCoordenadaDMS(textoCoord);
    if (coordenada === null) {
      avisos.push({
        fila: numeroFila,
        mensaje: `Fila ${numeroFila} (${designador}): coordenada no válida "${textoCoord}"; se ignora la fila`,
      });
      return;
    }

    const clave = designador.toUpperCase();
    if (vistos.has(clave)) {
      avisos.push({
        fila: numeroFila,
        mensaje: `Fila ${numeroFila}: designador duplicado "${designador}"; se conserva el primero`,
      });
      return;
    }
    vistos.add(clave);

    const leer = (columna: number | undefined): string =>
      columna === undefined ? '' : aPlano(celdas[columna] ?? '');
    // Las observaciones conservan los saltos entre párrafos para extraer solo la
    // lista que sigue a INCOMP. (y no el texto explicativo de otros párrafos).
    const observaciones = mapa.observaciones === undefined ? '' : (celdas[mapa.observaciones] ?? '');

    stands.push({
      icao,
      designador,
      rampa: limpiarGuion(leer(mapa.rampa)),
      lat: coordenada.lat,
      lon: coordenada.lon,
      salida: interpretarSalida(leer(mapa.salida)),
      maxAcft: limpiarGuion(leer(mapa.maxAcft)),
      incompatibilidades: [],
    });
    observacionesPorStand.push(observaciones);
  });

  // Las incompatibilidades se extraen al conocer todos los designadores del
  // aeropuerto, para conservar los que llevan guion (p. ej. "PE-15").
  const conocidos = new Set(stands.map((stand) => stand.designador.toUpperCase()));
  stands.forEach((stand, indice) => {
    const observaciones = observacionesPorStand[indice] ?? '';
    stand.incompatibilidades = extraerIncompatibilidades(observaciones, conocidos);
    const use = interpretarUsoAip(`${stand.maxAcft}\n${observaciones}`);
    if (use !== '') stand.use = use;
    const dimensiones = interpretarDimensionesAip(stand.maxAcft, observaciones);
    if (dimensiones.wingspanM !== null) stand.wingspanM = dimensiones.wingspanM;
    if (dimensiones.lengthM !== null) stand.lengthM = dimensiones.lengthM;
    if (dimensiones.heightM !== null) stand.heightM = dimensiones.heightM;
  });

  return { stands, avisos };
}
