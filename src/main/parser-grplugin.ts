// Parser de ficheros GRpluginStands.txt según el apartado 3.6 de la guía de
// Ground Radar Plugin.
//
// Cada bloque empieza en una línea STAND: y termina en la siguiente línea en blanco
// o en el siguiente STAND:. Se toleran CRLF/LF, BOM, espacios al final, comentarios
// (//, #, ;, {, }, /, /* ... */) y las dos versiones de STAND:
//   STAND:ICAO:Nombre:Lat:Lon:Radio     (área circular)
//   STAND:ICAO:Nombre + líneas COORD    (área poligonal; centro = media de vértices)
//
// Líneas soportadas: COORD, HEADING, MANUAL, AREA, USE, WTC, NOTWTC, SCHENGEN,
// NON-SCHENGEN, ATYP, NOTATYP, ENGINETYPE, NOTENGINETYPE, WINGSPAN, LENGTH, HEIGHT,
// MTOW, CODE, PRIORITY, CALLSIGN, NOTCALLSIGN, ADEP, NOTADEP, VIA, NOTVIA, REMARKS,
// NOTREMARKS, BLOCKS, LIMITS, COPY, GROUP y STANDLIST.
//
// Las líneas desconocidas generan un aviso con su número y el ICAO del bloque; los
// valores inválidos generan un error y el campo no se aplica (el resto del bloque sí).
import type {
  AvisoParseo,
  Bloqueo,
  CampoGRPlugin,
  CamposGrPlugin,
  Coordenada,
  LineaStandlist,
  Limite,
  StandGRPlugin,
} from '../shared/types';
import { parsearCoordenadaFlexible, parsearCoordenadaGRPlugin } from '../shared/coords';
import { normalizarListaDesignadores } from '../shared/designadores';
import {
  CATEGORIAS_WTC,
  CODIGOS_OACI,
  PRIORIDAD_MAXIMA,
  PRIORIDAD_MINIMA,
  TIPOS_MOTOR,
  TOLERANCIA_HEADING_POR_DEFECTO,
  USOS,
  valoresGrPluginPorDefecto,
} from '../shared/defaults';

export interface ResultadoParserGRPlugin {
  stands: StandGRPlugin[];
  // Errores de bloques o de valores: el stand, si se puede construir, se devuelve parcial.
  errores: AvisoParseo[];
  // Líneas no reconocidas o valores tolerados: no interrumpen el bloque.
  avisos: AvisoParseo[];
  // Campos presentes en el fichero para cada stand (mismo orden que stands).
  // Los campos ausentes no sobrescriben al fusionar.
  presentes: CampoGRPlugin[][];
  // Número de bloques iniciados con una línea STAND.
  bloques: number;
  // Líneas GROUP del fichero, por nombre.
  grupos: Record<string, string[]>;
  // Líneas STANDLIST del fichero.
  standlists: LineaStandlist[];
}

interface Linea {
  numero: number;
  contenido: string;
  vacia: boolean;
}

interface BloqueAbierto {
  lineaStand: number;
  icao: string;
  designador: string;
  valido: boolean;
  stand?: StandGRPlugin;
  presentes: Set<CampoGRPlugin>;
  tieneCentro: boolean;
}

interface PlantillaCopia {
  campos: CamposGrPlugin;
  incompatibilidades: string[];
  presentes: CampoGRPlugin[];
}

interface Contexto {
  stands: StandGRPlugin[];
  presentes: CampoGRPlugin[][];
  errores: AvisoParseo[];
  avisos: AvisoParseo[];
  grupos: Map<string, string[]>;
  standlists: LineaStandlist[];
  bloques: number;
}

const PATRON_DECIMAL = /^\d+(?:\.\d+)?$/;
const PATRON_ICAO = /^[A-Z]{4}$/;
const PATRON_COMENTARIO_FINAL = /\s+(?:\/\/|#).*$/;

// Campos que NO se heredan con COPY (guía 3.6, línea COPY).
const CAMPOS_NO_HEREDADOS_COPY: ReadonlySet<CampoGRPlugin> = new Set<CampoGRPlugin>([
  'adep',
  'notAdep',
  'callsign',
  'notCallsign',
  'remarks',
  'notRemarks',
  'via',
  'notVia',
  'schengen',
]);

function recortar(texto: string, maximo = 90): string {
  const limpio = texto.trim();
  return limpio.length > maximo ? `${limpio.slice(0, maximo)}…` : limpio;
}

// --- Preparación de líneas (comentarios y líneas en blanco) -----------------

function prepararLineas(texto: string): Linea[] {
  const crudas = texto.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').split('\n');
  const salida: Linea[] = [];
  let enBloqueComentario = false;

  for (let indice = 0; indice < crudas.length; indice += 1) {
    const numero = indice + 1;
    const cruda = crudas[indice] ?? '';
    let resto = cruda;
    let resultado = '';

    // Quita los comentarios /* ... */ (pueden ocupar varias líneas).
    for (;;) {
      if (enBloqueComentario) {
        const fin = resto.indexOf('*/');
        if (fin === -1) {
          resto = '';
          break;
        }
        resto = resto.slice(fin + 2);
        enBloqueComentario = false;
      }
      const inicio = resto.indexOf('/*');
      if (inicio === -1) {
        resultado += resto;
        break;
      }
      resultado += resto.slice(0, inicio);
      const fin = resto.indexOf('*/', inicio + 2);
      if (fin === -1) {
        enBloqueComentario = true;
        resto = '';
        break;
      }
      resto = resto.slice(fin + 2);
    }

    const recortada = resultado.trim();
    if (recortada === '') {
      // Solo las líneas en blanco reales cierran el bloque; los comentarios no.
      if (cruda.trim() === '') salida.push({ numero, contenido: '', vacia: true });
      continue;
    }
    // Líneas que empiezan por ; # // { } / (regla general de los ficheros GRPlugin).
    if (recortada.startsWith(';') || recortada.startsWith('#') || recortada.startsWith('/')) {
      continue;
    }
    if (recortada.startsWith('{') || recortada.startsWith('}')) continue;

    const contenido = recortada.replace(PATRON_COMENTARIO_FINAL, '').trim();
    if (contenido === '') continue;
    salida.push({ numero, contenido, vacia: false });
  }
  return salida;
}

// --- Utilidades de valores ---------------------------------------------------

function partirLista(valor: string): string[] {
  return valor
    .split(',')
    .map((parte) => parte.trim())
    .filter((parte) => parte !== '');
}

function unirUnicos(actuales: readonly string[], nuevos: readonly string[]): string[] {
  const salida = [...actuales];
  for (const nuevo of nuevos) {
    if (!salida.includes(nuevo)) salida.push(nuevo);
  }
  return salida;
}

// Letras sin repeticiones, ordenadas según el orden de la guía y luego el resto.
function normalizarLetras(valor: string, orden: readonly string[]): string {
  const presentes = new Set(valor.split(''));
  const ordenadas = orden.filter((letra) => presentes.has(letra));
  const resto = [...presentes].filter((letra) => !orden.includes(letra)).sort();
  return [...ordenadas, ...resto].join('');
}

function letrasFueraDe(valor: string, permitidas: readonly string[]): string[] {
  return [...new Set(valor.split('').filter((letra) => !permitidas.includes(letra)))];
}

function parsearDecimal(valor: string): number | null {
  if (!PATRON_DECIMAL.test(valor)) return null;
  const numero = Number(valor);
  return Number.isFinite(numero) ? numero : null;
}

function esLetrasMayusculas(valor: string): boolean {
  return /^[A-Z]+$/.test(valor);
}

// Umbral de tamaño de BLOCKS/LIMITS: número de metros (0..999.9) o letra de código A-F.
function esUmbral(valor: string, minimo: number): boolean {
  if ((CODIGOS_OACI as readonly string[]).includes(valor)) return true;
  const numero = parsearDecimal(valor);
  return numero !== null && numero >= minimo && numero <= 999.9;
}

// WINGSPAN/LENGTH/HEIGHT/MTOW: "Max" o "Min:Max".
function parsearRango(valor: string): { min: number | null; max: number } | null {
  const partes = valor.split(':').map((parte) => parte.trim());
  if (partes.length === 1) {
    const max = parsearDecimal(partes[0] ?? '');
    return max === null ? null : { min: null, max };
  }
  if (partes.length !== 2) return null;
  const min = parsearDecimal(partes[0] ?? '');
  const max = parsearDecimal(partes[1] ?? '');
  if (min === null || max === null || min > max) return null;
  return { min, max };
}

// CODE: "MaxCode" o "MinCode:MaxCode" (A-F).
function parsearCodigo(valor: string): { min: string; max: string } | null {
  const partes = valor.split(':').map((parte) => parte.trim().toUpperCase());
  if (partes.length === 1) {
    const max = partes[0] ?? '';
    return (CODIGOS_OACI as readonly string[]).includes(max) ? { min: '', max } : null;
  }
  if (partes.length !== 2) return null;
  const min = partes[0] ?? '';
  const max = partes[1] ?? '';
  if (
    !(CODIGOS_OACI as readonly string[]).includes(min) ||
    !(CODIGOS_OACI as readonly string[]).includes(max) ||
    CODIGOS_OACI.indexOf(min) > CODIGOS_OACI.indexOf(max)
  ) {
    return null;
  }
  return { min, max };
}

// BLOCKS:StandList[:WingspanOrCode[:Length]]
function parsearBloqueo(valor: string): Bloqueo | string {
  const partes = valor.split(':').map((parte) => parte.trim());
  if (partes.length < 1 || partes.length > 3) {
    return 'BLOCKS debe tener entre 1 y 3 campos separados por ":"';
  }
  const stands = partirLista(partes[0] ?? '');
  if (stands.length === 0) return 'BLOCKS sin lista de stands';
  let wingspan = '';
  if (partes.length >= 2) {
    wingspan = (partes[1] ?? '').toUpperCase();
    if (!esUmbral(wingspan, 0)) {
      return `BLOCKS: envergadura o código no válido: "${partes[1] ?? ''}"`;
    }
  }
  let length: number | null = null;
  if (partes.length === 3) {
    if (wingspan === '') return 'BLOCKS: falta la envergadura o código antes de la longitud';
    const longitud = parsearDecimal(partes[2] ?? '');
    if (longitud === null || longitud > 999.9) {
      return `BLOCKS: longitud no válida: "${partes[2] ?? ''}"`;
    }
    length = longitud;
  }
  return { stands, wingspan, length };
}

// LIMITS:StandList:WingspanOrCode:LimitedWOC[:Length:LimitedLength]
function parsearLimite(valor: string): Limite | string {
  const partes = valor.split(':').map((parte) => parte.trim());
  if (partes.length !== 3 && partes.length !== 5) {
    return 'LIMITS debe tener 3 o 5 campos separados por ":"';
  }
  const stands = partirLista(partes[0] ?? '');
  if (stands.length === 0) return 'LIMITS sin lista de stands';
  const wingspan = (partes[1] ?? '').toUpperCase();
  const limitado = (partes[2] ?? '').toUpperCase();
  if (!esUmbral(wingspan, 0)) {
    return `LIMITS: envergadura o código no válido: "${partes[1] ?? ''}"`;
  }
  if (!esUmbral(limitado, 0.1)) {
    return `LIMITS: envergadura o código limitado no válido: "${partes[2] ?? ''}"`;
  }
  let length: number | null = null;
  let longitudLimitada: number | null = null;
  if (partes.length === 5) {
    const longitud = parsearDecimal(partes[3] ?? '');
    const limitada = parsearDecimal(partes[4] ?? '');
    if (longitud === null || longitud > 999.9) {
      return `LIMITS: longitud no válida: "${partes[3] ?? ''}"`;
    }
    if (limitada === null || limitada < 0.1 || limitada > 999) {
      return `LIMITS: longitud limitada no válida: "${partes[4] ?? ''}"`;
    }
    length = longitud;
    longitudLimitada = limitada;
  }
  return { stands, wingspan, limitado, length, longitudLimitada };
}

// COORD: coordenada GRPlugin (N040.29.38.13 W003.33.49.84) o decimal (40.49 -3.56).
function parsearCoordenadaValor(valor: string): Coordenada | null {
  return parsearCoordenadaFlexible(valor);
}

// --- Parser ------------------------------------------------------------------

export function parsearGRPlugin(texto: string): ResultadoParserGRPlugin {
  if (typeof texto !== 'string') {
    throw new Error('El contenido GRPlugin no es texto');
  }

  const ctx: Contexto = {
    stands: [],
    presentes: [],
    errores: [],
    avisos: [],
    grupos: new Map(),
    standlists: [],
    bloques: 0,
  };

  const error = (linea: number, mensaje: string, icao?: string): void => {
    ctx.errores.push(icao === undefined ? { linea, mensaje } : { linea, icao, mensaje });
  };
  const aviso = (linea: number, mensaje: string, icao?: string): void => {
    ctx.avisos.push(icao === undefined ? { linea, mensaje } : { linea, icao, mensaje });
  };

  // Expande referencias GROUP_<nombre> en listas de texto.
  const expandirGrupos = (
    items: readonly string[],
    linea: number,
    icao: string | undefined,
    pila: ReadonlySet<string> = new Set(),
  ): string[] => {
    const salida: string[] = [];
    for (const item of items) {
      if (!item.toUpperCase().startsWith('GROUP_')) {
        salida.push(item);
        continue;
      }
      const nombre = item.slice('GROUP_'.length);
      const definicion = ctx.grupos.get(nombre) ?? ctx.grupos.get(item.slice('GROUP_'.length).toLowerCase());
      if (definicion === undefined) {
        aviso(linea, `Grupo no definido: ${item}; se omite`, icao);
        continue;
      }
      if (pila.has(nombre)) {
        aviso(linea, `Grupo circular: ${item}; se omite`, icao);
        continue;
      }
      const siguiente = new Set(pila);
      siguiente.add(nombre);
      salida.push(...expandirGrupos(definicion, linea, icao, siguiente));
    }
    return salida;
  };

  const procesarGrupo = (linea: number, contenido: string): void => {
    const partes = contenido.split(':').map((parte) => parte.trim());
    const nombre = partes[1] ?? '';
    const items = partes.slice(2).filter((parte) => parte !== '');
    if (nombre === '' || items.length === 0) {
      error(linea, `Línea GROUP no válida: ${recortar(contenido)}`);
      return;
    }
    ctx.grupos.set(nombre, items);
  };

  const procesarStandlist = (linea: number, contenido: string): void => {
    const partes = contenido.split(':').map((parte) => parte.trim());
    if (partes.length !== 5) {
      error(linea, `Línea STANDLIST no válida: ${recortar(contenido)}`);
      return;
    }
    const icao = (partes[1] ?? '').toUpperCase();
    if (!PATRON_ICAO.test(icao)) {
      error(linea, `STANDLIST con código de aeropuerto no válido: "${partes[1] ?? ''}"`);
      return;
    }
    const callsigns = expandirGrupos(partirLista(partes[2] ?? ''), linea, icao);
    const puntosTexto = partes[3] ?? '';
    if (!/^\d+$/.test(puntosTexto) || Number(puntosTexto) > 10000) {
      error(linea, `STANDLIST con puntos no válidos: "${puntosTexto}" (0 a 10000)`, icao);
      return;
    }
    const stands = expandirGrupos(partirLista(partes[4] ?? ''), linea, icao);
    if (callsigns.length === 0 || stands.length === 0) {
      error(linea, `STANDLIST sin callsigns o sin stands: ${recortar(contenido)}`, icao);
      return;
    }
    ctx.standlists.push({ icao, callsigns, puntos: Number(puntosTexto), stands });
  };

  const bloqueInvalido = (linea: number, icao: string, designador: string): BloqueAbierto => ({
    lineaStand: linea,
    icao,
    designador,
    valido: false,
    presentes: new Set(),
    tieneCentro: false,
  });

  const abrirBloque = (linea: number, contenido: string, plantilla: PlantillaCopia | null): BloqueAbierto => {
    ctx.bloques += 1;
    const partes = contenido.split(':').map((parte) => parte.trim());
    const icao = (partes[1] ?? '').toUpperCase();
    if (partes.length !== 3 && partes.length !== 6) {
      error(
        linea,
        `Línea STAND no válida: ${recortar(contenido)}`,
        PATRON_ICAO.test(icao) ? icao : undefined,
      );
      return bloqueInvalido(linea, icao, '');
    }
    if (!PATRON_ICAO.test(icao)) {
      error(linea, `Código de aeropuerto no válido en STAND: "${partes[1] ?? ''}"`);
      return bloqueInvalido(linea, icao, '');
    }
    const designador = partes[2] ?? '';
    if (designador === '') {
      error(linea, `Línea STAND sin designador: ${recortar(contenido)}`, icao);
      return bloqueInvalido(linea, icao, '');
    }

    let lat = Number.NaN;
    let lon = Number.NaN;
    let radio = 0;
    let tieneCentro = false;
    if (partes.length === 6) {
      const coordenada = parsearCoordenadaGRPlugin(`${partes[3] ?? ''} ${partes[4] ?? ''}`);
      if (coordenada === null || !Number.isFinite(coordenada.lat) || !Number.isFinite(coordenada.lon)) {
        error(linea, `Línea STAND con coordenadas no válidas: ${recortar(contenido)}`, icao);
        return bloqueInvalido(linea, icao, designador);
      }
      // Algunos ficheros reales cierran el radio con una comilla ("20´").
      const radioTexto = (partes[5] ?? '').replace(/['"\u00B4\u2019\u0060]+$/, '').trim();
      const radioLeido = parsearDecimal(radioTexto);
      if (radioLeido === null) {
        error(linea, `Radio no válido en la línea STAND: "${radioTexto}"`, icao);
        return bloqueInvalido(linea, icao, designador);
      }
      lat = coordenada.lat;
      lon = coordenada.lon;
      radio = Math.round(radioLeido);
      tieneCentro = true;
    }

    const stand: StandGRPlugin = {
      icao,
      designador,
      lat,
      lon,
      ...valoresGrPluginPorDefecto(),
      radio,
      incompatibilidades: [],
    };
    const presentes = new Set<CampoGRPlugin>();
    if (tieneCentro) presentes.add('radio');

    if (plantilla !== null) {
      // COPY hereda los campos del bloque anterior salvo los que la guía excluye.
      const heredados = Object.keys(plantilla.campos) as Array<keyof CamposGrPlugin>;
      for (const campo of heredados) {
        if (CAMPOS_NO_HEREDADOS_COPY.has(campo)) continue;
        asignarCampo(stand, campo, plantilla.campos);
      }
      // Los BLOCKS sin umbral (incompatibilidades) también se heredan con COPY.
      stand.incompatibilidades = [...plantilla.incompatibilidades];
      for (const campo of plantilla.presentes) {
        if (!CAMPOS_NO_HEREDADOS_COPY.has(campo)) presentes.add(campo);
      }
    }

    return { lineaStand: linea, icao, designador, valido: true, stand, presentes, tieneCentro };
  };

  const cerrarBloque = (bloque: BloqueAbierto | null): void => {
    if (bloque === null || !bloque.valido || bloque.stand === undefined) return;
    const stand = bloque.stand;
    if (!Number.isFinite(stand.lat) || !Number.isFinite(stand.lon)) {
      // STAND de la versión 2: el centro es la media de los vértices COORD.
      if (stand.coord.length === 0) {
        // Sin coordenadas ni COORD: se avisa, pero el stand se añade igualmente.
        aviso(
          bloque.lineaStand,
          `STAND sin coordenadas ni líneas COORD; se añade sin coordenadas ${stand.designador}`,
          stand.icao,
        );
      } else {
        const suma = stand.coord.reduce(
          (acumulado, punto) => ({ lat: acumulado.lat + punto.lat, lon: acumulado.lon + punto.lon }),
          { lat: 0, lon: 0 },
        );
        stand.lat = Math.round((suma.lat / stand.coord.length) * 1e7) / 1e7;
        stand.lon = Math.round((suma.lon / stand.coord.length) * 1e7) / 1e7;
      }
    }
    ctx.stands.push(stand);
    ctx.presentes.push([...bloque.presentes]);
  };

  const crearPlantilla = (bloque: BloqueAbierto): PlantillaCopia | null => {
    if (bloque.stand === undefined) return null;
    const stand = bloque.stand;
    return {
      campos: {
        use: stand.use,
        wtc: stand.wtc,
        notWtc: stand.notWtc,
        callsign: [...stand.callsign],
        notCallsign: [...stand.notCallsign],
        schengen: stand.schengen,
        atyp: [...stand.atyp],
        notAtyp: [...stand.notAtyp],
        engineType: stand.engineType,
        notEngineType: stand.notEngineType,
        priority: stand.priority,
        wingspanMin: stand.wingspanMin,
        wingspanMax: stand.wingspanMax,
        lengthMin: stand.lengthMin,
        lengthMax: stand.lengthMax,
        heightMin: stand.heightMin,
        heightMax: stand.heightMax,
        mtowMin: stand.mtowMin,
        mtowMax: stand.mtowMax,
        codeMin: stand.codeMin,
        codeMax: stand.codeMax,
        adep: [...stand.adep],
        notAdep: [...stand.notAdep],
        via: [...stand.via],
        notVia: [...stand.notVia],
        remarks: stand.remarks.map((linea) => [...linea]),
        notRemarks: stand.notRemarks.map((linea) => [...linea]),
        manual: stand.manual,
        area: stand.area,
        heading: stand.heading === null ? null : { ...stand.heading },
        coord: stand.coord.map((punto) => ({ lat: punto.lat, lon: punto.lon })),
        blocks: stand.blocks.map((bloqueo) => ({
          stands: [...bloqueo.stands],
          wingspan: bloqueo.wingspan,
          length: bloqueo.length,
        })),
        limits: stand.limits.map((limite) => ({
          stands: [...limite.stands],
          wingspan: limite.wingspan,
          limitado: limite.limitado,
          length: limite.length,
          longitudLimitada: limite.longitudLimitada,
        })),
      },
      incompatibilidades: [...stand.incompatibilidades],
      presentes: [...bloque.presentes],
    };
  };

  const procesarCampo = (bloque: BloqueAbierto, linea: number, contenido: string): void => {
    const stand = bloque.stand;
    if (stand === undefined) return;
    const icao = bloque.icao;
    const err = (mensaje: string): void => error(linea, mensaje, icao);
    const avi = (mensaje: string): void => aviso(linea, mensaje, icao);

    const separador = contenido.indexOf(':');
    const clave = (separador === -1 ? contenido : contenido.slice(0, separador)).trim().toUpperCase();
    const valor = separador === -1 ? '' : contenido.slice(separador + 1).trim();

    switch (clave) {
      case 'COORD': {
        const coordenada = parsearCoordenadaValor(valor);
        if (coordenada === null) {
          err(`COORD no válida: "${valor}"`);
          return;
        }
        stand.coord.push(coordenada);
        bloque.presentes.add('coord');
        return;
      }
      case 'HEADING': {
        const partes = valor.split(':').map((parte) => parte.trim());
        if (partes.length < 1 || partes.length > 2) {
          err(`HEADING no válido: "${valor}" (grados o grados:tolerancia)`);
          return;
        }
        const grados = parsearDecimal(partes[0] ?? '');
        const toleranciaTexto = partes[1];
        const tolerancia =
          toleranciaTexto === undefined ? TOLERANCIA_HEADING_POR_DEFECTO : parsearDecimal(toleranciaTexto);
        if (grados === null || grados > 360) {
          err(`HEADING con rumbo no válido: "${partes[0] ?? ''}" (0 a 360)`);
          return;
        }
        if (tolerancia === null || tolerancia > 180) {
          err(`HEADING con tolerancia no válida: "${toleranciaTexto ?? ''}" (0 a 180)`);
          return;
        }
        stand.heading = { grados, tolerancia };
        bloque.presentes.add('heading');
        return;
      }
      case 'MANUAL':
      case 'AREA': {
        if (separador !== -1) {
          avi(`Línea no reconocida: ${recortar(contenido)}`);
          return;
        }
        if (clave === 'MANUAL') stand.manual = true;
        else stand.area = true;
        bloque.presentes.add(clave === 'MANUAL' ? 'manual' : 'area');
        return;
      }
      case 'USE': {
        const letras = valor.toUpperCase();
        if (!esLetrasMayusculas(letras)) {
          err(`USE no válido: "${valor}" (letras de ${USOS.join(', ')})`);
          return;
        }
        const raras = letrasFueraDe(letras, USOS);
        if (raras.length > 0) {
          err(`USE con categorías no válidas (${raras.join(', ')}); se admiten ${USOS.join(', ')}`);
          return;
        }
        stand.use = normalizarLetras(letras, USOS);
        bloque.presentes.add('use');
        return;
      }
      case 'WTC':
      case 'NOTWTC': {
        const letras = valor.toUpperCase();
        if (!esLetrasMayusculas(letras)) {
          err(`${clave} no válido: "${valor}" (letras de ${CATEGORIAS_WTC.join(', ')})`);
          return;
        }
        const raras = letrasFueraDe(letras, CATEGORIAS_WTC);
        if (raras.length > 0) {
          avi(`${clave} con categorías desconocidas (${raras.join(', ')}); se conservan tal cual`);
        }
        const normalizadas = normalizarLetras(letras, CATEGORIAS_WTC);
        if (clave === 'WTC') stand.wtc = normalizadas;
        else stand.notWtc = normalizadas;
        bloque.presentes.add(clave === 'WTC' ? 'wtc' : 'notWtc');
        return;
      }
      case 'SCHENGEN':
      case 'NON-SCHENGEN': {
        if (separador !== -1) {
          avi(`Línea no reconocida: ${recortar(contenido)}`);
          return;
        }
        const nuevo = clave === 'SCHENGEN' ? 'schengen' : 'non-schengen';
        if (stand.schengen !== 'cualquiera' && stand.schengen !== nuevo) {
          avi('SCHENGEN y NON-SCHENGEN en el mismo stand; prevalece el último');
        }
        stand.schengen = nuevo;
        bloque.presentes.add('schengen');
        return;
      }
      case 'ATYP':
      case 'NOTATYP':
      case 'CALLSIGN':
      case 'NOTCALLSIGN':
      case 'ADEP':
      case 'NOTADEP':
      case 'VIA':
      case 'NOTVIA': {
        const crudos = partirLista(valor);
        if (crudos.length === 0) {
          err(`${clave} sin valor`);
          return;
        }
        const items = expandirGrupos(crudos, linea, icao);
        if (items.length === 0) return; // solo referencias a grupos no definidos (ya avisado)
        const campo =
          clave === 'ATYP'
            ? 'atyp'
            : clave === 'NOTATYP'
              ? 'notAtyp'
              : clave === 'CALLSIGN'
                ? 'callsign'
                : clave === 'NOTCALLSIGN'
                  ? 'notCallsign'
                  : clave === 'ADEP'
                    ? 'adep'
                    : clave === 'NOTADEP'
                      ? 'notAdep'
                      : clave === 'VIA'
                        ? 'via'
                        : 'notVia';
        stand[campo] = unirUnicos(stand[campo], items);
        bloque.presentes.add(campo);
        return;
      }
      case 'REMARKS':
      case 'NOTREMARKS': {
        // REMARKS:Text1:Text2:... — todos los textos de la línea deben aparecer.
        const crudos = valor
          .split(':')
          .map((parte) => parte.trim())
          .filter((parte) => parte !== '');
        if (crudos.length === 0) {
          err(`${clave} sin valor`);
          return;
        }
        const textos = expandirGrupos(crudos, linea, icao);
        if (textos.length === 0) return; // solo referencias a grupos no definidos (ya avisado)
        if (clave === 'REMARKS') stand.remarks.push(textos);
        else stand.notRemarks.push(textos);
        bloque.presentes.add(clave === 'REMARKS' ? 'remarks' : 'notRemarks');
        return;
      }
      case 'ENGINETYPE':
      case 'NOTENGINETYPE': {
        const letras = valor.toUpperCase();
        if (!esLetrasMayusculas(letras)) {
          err(`${clave} no válido: "${valor}" (letras de ${TIPOS_MOTOR.join(', ')})`);
          return;
        }
        const raras = letrasFueraDe(letras, TIPOS_MOTOR);
        if (raras.length > 0) {
          err(`${clave} con tipos no válidos (${raras.join(', ')}); se admiten ${TIPOS_MOTOR.join(', ')}`);
          return;
        }
        const normalizadas = normalizarLetras(letras, TIPOS_MOTOR);
        if (clave === 'ENGINETYPE') stand.engineType = normalizadas;
        else stand.notEngineType = normalizadas;
        bloque.presentes.add(clave === 'ENGINETYPE' ? 'engineType' : 'notEngineType');
        return;
      }
      case 'WINGSPAN':
      case 'LENGTH':
      case 'HEIGHT':
      case 'MTOW': {
        const rango = parsearRango(valor);
        if (rango === null) {
          err(`${clave} no es un número válido: "${valor}" (máximo o mínimo:máximo)`);
          return;
        }
        if (clave === 'WINGSPAN') {
          stand.wingspanMin = rango.min;
          stand.wingspanMax = rango.max;
          bloque.presentes.add('wingspanMin');
          bloque.presentes.add('wingspanMax');
        } else if (clave === 'LENGTH') {
          stand.lengthMin = rango.min;
          stand.lengthMax = rango.max;
          bloque.presentes.add('lengthMin');
          bloque.presentes.add('lengthMax');
        } else if (clave === 'HEIGHT') {
          stand.heightMin = rango.min;
          stand.heightMax = rango.max;
          bloque.presentes.add('heightMin');
          bloque.presentes.add('heightMax');
        } else {
          stand.mtowMin = rango.min;
          stand.mtowMax = rango.max;
          bloque.presentes.add('mtowMin');
          bloque.presentes.add('mtowMax');
        }
        return;
      }
      case 'CODE': {
        const codigo = parsearCodigo(valor);
        if (codigo === null) {
          err(`CODE no válido: "${valor}" (letra A-F o mínimo:máximo)`);
          return;
        }
        stand.codeMin = codigo.min;
        stand.codeMax = codigo.max;
        bloque.presentes.add('codeMin');
        bloque.presentes.add('codeMax');
        return;
      }
      case 'PRIORITY': {
        if (!/^-?\d+$/.test(valor)) {
          err(`PRIORITY no es un entero: "${valor}"`);
          return;
        }
        const prioridad = Number(valor);
        if (prioridad < PRIORIDAD_MINIMA || prioridad > PRIORIDAD_MAXIMA) {
          err(`PRIORITY fuera de rango: ${valor} (de ${PRIORIDAD_MINIMA} a ${PRIORIDAD_MAXIMA})`);
          return;
        }
        stand.priority = prioridad;
        bloque.presentes.add('priority');
        return;
      }
      case 'BLOCKS': {
        const resultado = parsearBloqueo(valor);
        if (typeof resultado === 'string') {
          err(resultado);
          return;
        }
        // BLOCKS:StandList (sin umbral): los stands son incompatibles con este stand
        // y se guardan en incompatibilidades (como las INCOMP. del AIP).
        // BLOCKS:StandList:Envergadura[:Longitud] (con umbral): incompatibles solo si
        // la aeronave supera el tamaño indicado; se guarda en blocks.
        if (resultado.wingspan === '') {
          stand.incompatibilidades = unirUnicos(stand.incompatibilidades, resultado.stands);
        } else {
          stand.blocks.push(resultado);
        }
        bloque.presentes.add('blocks');
        return;
      }
      case 'LIMITS': {
        const resultado = parsearLimite(valor);
        if (typeof resultado === 'string') {
          err(resultado);
          return;
        }
        stand.limits.push(resultado);
        bloque.presentes.add('limits');
        return;
      }
      default: {
        avi(`Línea no reconocida: ${recortar(contenido)}`);
      }
    }
  };

  const lineas = prepararLineas(texto);
  let actual: BloqueAbierto | null = null;
  let bloqueHuerfano = false;
  let plantillaCopia: PlantillaCopia | null = null;

  for (const linea of lineas) {
    const { numero, contenido } = linea;
    if (linea.vacia) {
      cerrarBloque(actual);
      actual = null;
      continue;
    }

    if (contenido.toUpperCase().startsWith('STAND:')) {
      cerrarBloque(actual);
      bloqueHuerfano = false;
      actual = abrirBloque(numero, contenido, plantillaCopia);
      plantillaCopia = null;
      continue;
    }

    const separador = contenido.indexOf(':');
    const clave = (separador === -1 ? contenido : contenido.slice(0, separador)).trim().toUpperCase();

    if (clave === 'GROUP') {
      cerrarBloque(actual);
      actual = null;
      procesarGrupo(numero, contenido);
      continue;
    }
    if (clave === 'STANDLIST') {
      cerrarBloque(actual);
      actual = null;
      procesarStandlist(numero, contenido);
      continue;
    }

    if (actual === null) {
      // Campos sueltos sin STAND: se avisa una vez por bloque huérfano.
      if (!bloqueHuerfano) {
        aviso(numero, `Bloque sin línea STAND inicial; se ignora: ${recortar(contenido)}`);
        bloqueHuerfano = true;
      }
      continue;
    }

    if (clave === 'COPY' && actual.valido) {
      if (separador !== -1) {
        aviso(numero, `Línea no reconocida: ${recortar(contenido)}`, actual.icao);
        continue;
      }
      plantillaCopia = crearPlantilla(actual);
      cerrarBloque(actual);
      actual = null;
      continue;
    }

    if (actual.valido) procesarCampo(actual, numero, contenido);
    // Si el bloque no tiene STAND válido, sus campos se ignoran sin más errores.
  }
  cerrarBloque(actual);

  // Los guiones separan stands incompatibles ("50-52" = 50 y 52). Se conservan
  // los designadores del aeropuerto que ya llevan guion (p. ej. "PE-15").
  const conocidosPorIcao = new Map<string, Set<string>>();
  for (const stand of ctx.stands) {
    let conocidos = conocidosPorIcao.get(stand.icao);
    if (conocidos === undefined) {
      conocidos = new Set<string>();
      conocidosPorIcao.set(stand.icao, conocidos);
    }
    conocidos.add(stand.designador.toUpperCase());
  }
  for (const stand of ctx.stands) {
    const conocidos = conocidosPorIcao.get(stand.icao);
    stand.incompatibilidades = normalizarListaDesignadores(stand.incompatibilidades, conocidos);
    for (const bloqueo of stand.blocks) {
      bloqueo.stands = normalizarListaDesignadores(bloqueo.stands, conocidos);
    }
  }

  const grupos: Record<string, string[]> = {};
  for (const [nombre, items] of ctx.grupos) grupos[nombre] = [...items];

  return {
    stands: ctx.stands,
    errores: ctx.errores,
    avisos: ctx.avisos,
    presentes: ctx.presentes,
    bloques: ctx.bloques,
    grupos,
    standlists: ctx.standlists,
  };
}

// Asigna un campo de una plantilla COPY a un stand (herencia).
function asignarCampo(stand: StandGRPlugin, campo: keyof CamposGrPlugin, origen: CamposGrPlugin): void {
  switch (campo) {
    case 'use':
      stand.use = origen.use;
      return;
    case 'wtc':
      stand.wtc = origen.wtc;
      return;
    case 'notWtc':
      stand.notWtc = origen.notWtc;
      return;
    case 'callsign':
      stand.callsign = [...origen.callsign];
      return;
    case 'notCallsign':
      stand.notCallsign = [...origen.notCallsign];
      return;
    case 'schengen':
      stand.schengen = origen.schengen;
      return;
    case 'atyp':
      stand.atyp = [...origen.atyp];
      return;
    case 'notAtyp':
      stand.notAtyp = [...origen.notAtyp];
      return;
    case 'engineType':
      stand.engineType = origen.engineType;
      return;
    case 'notEngineType':
      stand.notEngineType = origen.notEngineType;
      return;
    case 'priority':
      stand.priority = origen.priority;
      return;
    case 'wingspanMin':
      stand.wingspanMin = origen.wingspanMin;
      return;
    case 'wingspanMax':
      stand.wingspanMax = origen.wingspanMax;
      return;
    case 'lengthMin':
      stand.lengthMin = origen.lengthMin;
      return;
    case 'lengthMax':
      stand.lengthMax = origen.lengthMax;
      return;
    case 'heightMin':
      stand.heightMin = origen.heightMin;
      return;
    case 'heightMax':
      stand.heightMax = origen.heightMax;
      return;
    case 'mtowMin':
      stand.mtowMin = origen.mtowMin;
      return;
    case 'mtowMax':
      stand.mtowMax = origen.mtowMax;
      return;
    case 'codeMin':
      stand.codeMin = origen.codeMin;
      return;
    case 'codeMax':
      stand.codeMax = origen.codeMax;
      return;
    case 'adep':
      stand.adep = [...origen.adep];
      return;
    case 'notAdep':
      stand.notAdep = [...origen.notAdep];
      return;
    case 'via':
      stand.via = [...origen.via];
      return;
    case 'notVia':
      stand.notVia = [...origen.notVia];
      return;
    case 'remarks':
      stand.remarks = origen.remarks.map((linea) => [...linea]);
      return;
    case 'notRemarks':
      stand.notRemarks = origen.notRemarks.map((linea) => [...linea]);
      return;
    case 'manual':
      stand.manual = origen.manual;
      return;
    case 'area':
      stand.area = origen.area;
      return;
    case 'heading':
      stand.heading = origen.heading === null ? null : { ...origen.heading };
      return;
    case 'coord':
      stand.coord = origen.coord.map((punto) => ({ lat: punto.lat, lon: punto.lon }));
      return;
    case 'blocks':
      stand.blocks = origen.blocks.map((bloqueo) => ({
        stands: [...bloqueo.stands],
        wingspan: bloqueo.wingspan,
        length: bloqueo.length,
      }));
      return;
    case 'limits':
      stand.limits = origen.limits.map((limite) => ({
        stands: [...limite.stands],
        wingspan: limite.wingspan,
        limitado: limite.limitado,
        length: limite.length,
        longitudLimitada: limite.longitudLimitada,
      }));
  }
}
