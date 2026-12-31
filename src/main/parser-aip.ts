// Parser del HTML del AIP de ENAIRE: extrae los stands de la tabla PRKG.
//
// La tabla se localiza por el texto de sus cabeceras (PRKG y COORD/COOR), nunca por
// posición. Se admiten cabeceras con varias filas, rowspan/colspan y celdas con
// colspan en los datos. Coordenadas admitidas: formato con separadores
// (4*1*17:17.41"N 002*04*45.93"E) y formato compacto de ENAIRE (393253.57N 0024323.17E).
import { load } from 'cheerio/slim';
import type { Cheerio, CheerioAPI } from 'cheerio/slim';
import type { Element } from 'domhandler';
import type {
  AjusteMaxAcft,
  AvisoParseo,
  IncompatibilidadNoDescifrable,
  Salida,
  StandAIP,
} from '../shared/types';
import { parsearCoordenadaDMS } from '../shared/coords';
import { claveStand } from '../shared/emparejamiento';
import {
  interpretarDimensionesAip,
  interpretarUsoAip,
  normalizarMaxAcft,
  type AircraftDatabase,
} from '../shared/aircraft-db';

export interface ResultadoParserAIP {
  stands: StandAIP[];
  avisos: AvisoParseo[];
  noDescifrables: IncompatibilidadNoDescifrable[];
  maxAcftAjustes: AjusteMaxAcft[];
}

export const ERROR_TABLA_PRKG = 'No se detectó la tabla PRKG en el HTML';

// Texto común del aviso de MAX ACFT para HTML y PDF.
export function mensajeAjusteMaxAcft(fila: number, designador: string, ajuste: AjusteMaxAcft): string {
  const prefijo = `Fila ${fila} (${designador}): MAX ACFT «${ajuste.texto}»`;
  if (ajuste.motivo === 'omitido') return `${prefijo}: ${ajuste.detalle}; se omite`;
  if (ajuste.motivo === 'aeronave-mayor') return `${prefijo}: ${ajuste.detalle}`;
  const resultado = ajuste.resultado === '' ? '' : ` → ${ajuste.resultado}`;
  return `${prefijo}${resultado}: ${ajuste.detalle}`;
}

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

// Palabras que pueden unir designadores en una lista ("5 y 6").
const CONECTORES_INCOMPATIBILIDAD = new Set(['Y', 'E', 'O', 'U', 'AND']);

// Notas de medidas o de empuje que pueden seguir a la lista de stands y que no
// son condiciones ni incompatibilidades no descifrables.
const NOTAS_TRAS_INCOMPATIBILIDAD = /^(?:MAX\b|D\s*MAX\b|SPAN\b|WINGSPAN\b|PUSH\s*[-–]?\s*BACK\b)/i;

// Resuelve un token como designador de stand: un designador conocido (aunque no
// lleve cifras) o un código alfanumérico con cifras. Con guiones ("50-52",
// "T12-T13") se separa en designadores si el conjunto entero no es un
// designador conocido (p. ej. "PE-15").
function resolverDesignadorIncompatible(
  token: string,
  conocidos?: ReadonlySet<string>,
): string[] | null {
  const mayusculas = token.toUpperCase();
  if (conocidos?.has(mayusculas) === true) return [mayusculas];
  if (PALABRAS_INCOMPATIBILIDAD_IGNORADAS.has(mayusculas)) return null;
  const partes = mayusculas.split(/[-–—]/);
  if (partes.length > 1) {
    const resultado: string[] = [];
    for (const parte of partes) {
      if (parte === '') return null;
      if (conocidos?.has(parte) === true || /\d/.test(parte)) resultado.push(parte);
      else return null;
    }
    return resultado;
  }
  if (/\d/.test(mayusculas)) return [mayusculas];
  return null;
}

// Separa la lista inicial de designadores de un fragmento que sigue a "INCOMP.".
// Devuelve los designadores y el texto restante que no forma parte de la lista.
function separarListaIncompatibles(
  texto: string,
  conocidos?: ReadonlySet<string>,
): { designadores: string[]; resto: string } {
  const designadores: string[] = [];
  let posicion = 0;
  while (posicion < texto.length) {
    const separador = /^[\s,;/&+\-–—]*/.exec(texto.slice(posicion))?.[0] ?? '';
    posicion += separador.length;
    if (posicion >= texto.length) break;
    const restoTexto = texto.slice(posicion);
    const coincidencia = /^[A-Za-z0-9]+(?:[-–—][A-Za-z0-9]+)*/.exec(restoTexto);
    if (coincidencia === null) break;
    const bruto = coincidencia[0];
    const mayusculas = bruto.toUpperCase();
    const fin = posicion + bruto.length;
    if (CONECTORES_INCOMPATIBILIDAD.has(mayusculas) && designadores.length > 0) {
      const trasConector = texto.slice(fin);
      const separadorSiguiente = /^[\s,;/&+\-–—]*/.exec(trasConector)?.[0] ?? '';
      const siguiente = /^[A-Za-z0-9]+(?:[-–—][A-Za-z0-9]+)*/.exec(
        trasConector.slice(separadorSiguiente.length),
      )?.[0];
      if (siguiente !== undefined && resolverDesignadorIncompatible(siguiente, conocidos) !== null) {
        posicion = fin;
        continue;
      }
      const sobrante = trasConector.replace(/[\s,.;:/&+–—-]+/g, '');
      if (sobrante === '') {
        posicion = texto.length;
        break;
      }
      break;
    }
    const resueltos = resolverDesignadorIncompatible(bruto, conocidos);
    if (resueltos === null) break;
    for (const designador of resueltos) {
      if (!designadores.includes(designador)) designadores.push(designador);
    }
    posicion = fin;
  }
  const resto = texto
    .slice(posicion)
    .replace(/^[\s,.;:/&+–—-]+|[\s,.;:/&+–—-]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  return { designadores, resto };
}

// Analiza las observaciones de un stand:
// - designadores: stands incompatibles que sí se pueden leer. Un designador con
//   una nota entre paréntesis ("7A (8)", "10A (1)") se importa igualmente.
// - noDescifrables: texto condicional que sigue a la lista de designadores y que
//   no se puede descifrar (p. ej. "entrada si PRKG 4 está ocupado").
// Cada párrafo puede tener varios "INCOMP."; la traducción tras "//" se ignora.
export function analizarIncompatibilidades(
  observaciones: string,
  conocidos?: ReadonlySet<string>,
): { designadores: string[]; noDescifrables: string[] } {
  const designadores: string[] = [];
  const noDescifrables: string[] = [];
  const vistos = new Set<string>();

  const anadir = (lista: readonly string[]): void => {
    for (const designador of lista) {
      const clave = designador.toUpperCase();
      if (clave === '' || vistos.has(clave)) continue;
      vistos.add(clave);
      designadores.push(clave);
    }
  };

  for (const parrafo of observaciones.split('\n')) {
    // Sin exigir límite de palabra delante: en el HTML real hay celdas como
    // "HEL MAX DIM 14 mINCOMP. 7D". Sí se excluye "INCOMPATIBLE".
    const marcador = /INCOMP(?![A-Za-z])\.?/gi;
    const posiciones: Array<{ inicio: number; fin: number }> = [];
    let coincidencia: RegExpExecArray | null;
    while ((coincidencia = marcador.exec(parrafo)) !== null) {
      posiciones.push({ inicio: coincidencia.index, fin: coincidencia.index + coincidencia[0].length });
    }
    posiciones.forEach((posicion, indice) => {
      const fin = posiciones[indice + 1]?.inicio ?? parrafo.length;
      let segmento = parrafo.slice(posicion.fin, fin);
      const separadorBilingue = segmento.indexOf('//');
      if (separadorBilingue !== -1) segmento = segmento.slice(0, separadorBilingue);
      // Las notas entre paréntesis ("7A (6)", "10A (1)") se quitan sin borrar
      // el designador: el stand se importa como incompatible.
      segmento = segmento
        .replace(/\([^)]*\)/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
      if (segmento === '') return;
      const { designadores: lista, resto } = separarListaIncompatibles(segmento, conocidos);
      anadir(lista);
      if (resto === '' || NOTAS_TRAS_INCOMPATIBILIDAD.test(resto)) return;
      if (!noDescifrables.includes(resto)) noDescifrables.push(resto);
    });
  }

  return { designadores, noDescifrables };
}

// Extrae los designadores incompatibles de la celda de observaciones. El texto
// condicional que sigue a la lista no se importa como designador.
export function extraerIncompatibilidades(
  observaciones: string,
  conocidos?: ReadonlySet<string>,
): string[] {
  return analizarIncompatibilidades(observaciones, conocidos).designadores;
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

export function parsearAIPDetallado(
  html: string,
  icao: string,
  db: AircraftDatabase | null = null,
): ResultadoParserAIP {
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
    return extraerStands($, $tabla, mapa, codigo, db);
  }

  throw new Error(ERROR_TABLA_PRKG);
}

function extraerStands(
  $: CheerioAPI,
  $tabla: Cheerio<Element>,
  mapa: MapaColumnas,
  icao: string,
  db: AircraftDatabase | null,
): ResultadoParserAIP {
  const stands: StandAIP[] = [];
  const avisos: AvisoParseo[] = [];
  const noDescifrables: IncompatibilidadNoDescifrable[] = [];
  const maxAcftAjustes: AjusteMaxAcft[] = [];
  const vistos = new Set<string>();
  const observacionesPorStand: Array<{ observaciones: string; fila: number }> = [];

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
    let coordenada = parsearCoordenadaDMS(textoCoord);
    if (coordenada === null) {
      // Sin coordenada válida: se avisa, pero el stand se añade igualmente.
      avisos.push({
        fila: numeroFila,
        mensaje: `Fila ${numeroFila} (${designador}): coordenada no válida "${textoCoord}"; se añade sin coordenadas`,
      });
      coordenada = { lat: Number.NaN, lon: Number.NaN };
    }

    const leer = (columna: number | undefined): string =>
      columna === undefined ? '' : aPlano(celdas[columna] ?? '');
    const rampa = limpiarGuion(leer(mapa.rampa));
    // La rampa especificada forma parte de la identidad: el mismo designador en
    // rampas distintas son stands distintos; en la misma rampa es duplicado.
    const clave = claveStand(designador, rampa);
    if (vistos.has(clave)) {
      avisos.push({
        fila: numeroFila,
        mensaje:
          `Fila ${numeroFila}: designador duplicado "${designador}"` +
          `${rampa === '' ? '' : ` (rampa ${rampa})`}; se conserva el primero`,
      });
      return;
    }
    vistos.add(clave);

    // Las observaciones conservan los saltos entre párrafos para extraer solo la
    // lista que sigue a INCOMP. (y no el texto explicativo de otros párrafos).
    const observaciones = mapa.observaciones === undefined ? '' : (celdas[mapa.observaciones] ?? '');

    const maxAcftBruto = limpiarGuion(leer(mapa.maxAcft));
    const maxAcftNormalizado = normalizarMaxAcft(maxAcftBruto, db);
    if (maxAcftNormalizado.ajuste !== undefined) {
      const ajuste: AjusteMaxAcft = {
        designador,
        texto: maxAcftBruto,
        resultado: maxAcftNormalizado.valor,
        motivo: maxAcftNormalizado.ajuste.motivo,
        detalle: maxAcftNormalizado.ajuste.detalle,
      };
      maxAcftAjustes.push(ajuste);
      avisos.push({ fila: numeroFila, mensaje: mensajeAjusteMaxAcft(numeroFila, designador, ajuste) });
    }
    stands.push({
      icao,
      designador,
      rampa,
      lat: coordenada.lat,
      lon: coordenada.lon,
      salida: interpretarSalida(leer(mapa.salida)),
      maxAcft: maxAcftNormalizado.valor,
      incompatibilidades: [],
    });
    observacionesPorStand.push({ observaciones, fila: numeroFila });
  });

  // Las incompatibilidades se extraen al conocer todos los designadores del
  // aeropuerto, para conservar los que llevan guion (p. ej. "PE-15").
  const conocidos = new Set(stands.map((stand) => stand.designador.toUpperCase()));
  stands.forEach((stand, indice) => {
    const datosObservaciones = observacionesPorStand[indice] ?? { observaciones: '', fila: 0 };
    const { observaciones, fila } = datosObservaciones;
    const analisis = analizarIncompatibilidades(observaciones, conocidos);
    stand.incompatibilidades = analisis.designadores;
    for (const texto of analisis.noDescifrables) {
      noDescifrables.push({ designador: stand.designador, texto });
      avisos.push({
        fila,
        mensaje:
          `Fila ${fila} (${stand.designador}): texto condicional no descifrable; ` +
          `se omite «${texto}»`,
      });
    }
    const use = interpretarUsoAip(`${stand.maxAcft}\n${observaciones}`);
    if (use !== '') stand.use = use;
    const dimensiones = interpretarDimensionesAip(stand.maxAcft, observaciones);
    if (dimensiones.wingspanM !== null) stand.wingspanM = dimensiones.wingspanM;
    if (dimensiones.lengthM !== null) stand.lengthM = dimensiones.lengthM;
    if (dimensiones.heightM !== null) stand.heightM = dimensiones.heightM;
  });

  return { stands, avisos, noDescifrables, maxAcftAjustes };
}
