// Reglas del formato GRpluginStands.txt que no dependen de Electron ni del disco:
// normalización/migración de datos guardados y exportación a texto GRPlugin.
import type {
  Bloqueo,
  CamposGrPlugin,
  Coordenada,
  DatosGlobalesGrPlugin,
  Heading,
  Limite,
  RestriccionSchengen,
  Salida,
  Stand,
  StandAIP,
  StandGRPlugin,
} from './types';
import { formatearCoordenadaGRPlugin } from './coords';
import {
  PRIORIDAD_NEUTRAL,
  RESTRICCIONES_SCHENGEN,
  SALIDAS,
  TOLERANCIA_HEADING_POR_DEFECTO,
} from './defaults';

const ORIGENES = ['aip', 'grplugin', 'mixto'] as const;

function esObjeto(valor: unknown): valor is Record<string, unknown> {
  return typeof valor === 'object' && valor !== null && !Array.isArray(valor);
}

function texto(valor: unknown, porDefecto = ''): string {
  return typeof valor === 'string' ? valor : porDefecto;
}

function numeroONull(valor: unknown): number | null {
  return typeof valor === 'number' && Number.isFinite(valor) ? valor : null;
}

function listaTextos(valor: unknown): string[] {
  if (!Array.isArray(valor)) return [];
  return valor.filter((elemento): elemento is string => typeof elemento === 'string');
}

// Copia profunda de los campos GRPlugin (listas, bloques, límites, coordenadas...).
export function copiarCamposGrPlugin(campos: CamposGrPlugin): CamposGrPlugin {
  return {
    use: campos.use,
    wtc: campos.wtc,
    notWtc: campos.notWtc,
    callsign: [...campos.callsign],
    notCallsign: [...campos.notCallsign],
    schengen: campos.schengen,
    atyp: [...campos.atyp],
    notAtyp: [...campos.notAtyp],
    engineType: campos.engineType,
    notEngineType: campos.notEngineType,
    priority: campos.priority,
    wingspanMin: campos.wingspanMin,
    wingspanMax: campos.wingspanMax,
    lengthMin: campos.lengthMin,
    lengthMax: campos.lengthMax,
    heightMin: campos.heightMin,
    heightMax: campos.heightMax,
    mtowMin: campos.mtowMin,
    mtowMax: campos.mtowMax,
    codeMin: campos.codeMin,
    codeMax: campos.codeMax,
    adep: [...campos.adep],
    notAdep: [...campos.notAdep],
    via: [...campos.via],
    notVia: [...campos.notVia],
    remarks: campos.remarks.map((linea) => [...linea]),
    notRemarks: campos.notRemarks.map((linea) => [...linea]),
    manual: campos.manual,
    area: campos.area,
    heading: campos.heading === null ? null : { ...campos.heading },
    coord: campos.coord.map((punto) => ({ lat: punto.lat, lon: punto.lon })),
    blocks: campos.blocks.map((bloqueo) => ({
      stands: [...bloqueo.stands],
      wingspan: bloqueo.wingspan,
      length: bloqueo.length,
    })),
    limits: campos.limits.map((limite) => ({
      stands: [...limite.stands],
      wingspan: limite.wingspan,
      limitado: limite.limitado,
      length: limite.length,
      longitudLimitada: limite.longitudLimitada,
    })),
  };
}

// Añade los campos GRPlugin a un objeto base (copia profunda).
export function copiarStandGRPlugin(stand: StandGRPlugin): StandGRPlugin {
  return {
    icao: stand.icao,
    designador: stand.designador,
    lat: stand.lat,
    lon: stand.lon,
    radio: stand.radio,
    ...copiarCamposGrPlugin(stand),
    incompatibilidades: [...stand.incompatibilidades],
  };
}

// Separa los BLOCKS sin umbral (stands siempre incompatibles) de los condicionales.
// Se usa al normalizar datos guardados antes de este cambio de interpretación (los
// BLOCKS sin umbral estaban en blocks) y al leer grplugin-original.json.
function separarBloqueos(
  blocks: readonly Bloqueo[],
  incompatibilidades: readonly string[],
): { blocks: Bloqueo[]; incompatibilidades: string[] } {
  const condicionales: Bloqueo[] = [];
  const incompat = [...incompatibilidades];
  for (const bloqueo of blocks) {
    if (bloqueo.wingspan === '' && bloqueo.length === null) {
      for (const designador of bloqueo.stands) {
        if (!incompat.includes(designador)) incompat.push(designador);
      }
    } else {
      condicionales.push(bloqueo);
    }
  }
  return { blocks: condicionales, incompatibilidades: incompat };
}

// Todos los stands incompatibles de un stand: incompatibilidades (AIP o BLOCKS sin
// umbral) y los de BLOCKS con umbral (incompatibles solo si la aeronave supera el umbral).
export function designadoresIncompatibles(stand: Pick<Stand, 'incompatibilidades' | 'blocks'>): string[] {
  const resultado = [...stand.incompatibilidades];
  for (const bloqueo of stand.blocks) {
    for (const designador of bloqueo.stands) {
      if (!resultado.includes(designador)) resultado.push(designador);
    }
  }
  return resultado;
}

function normalizarRemarks(valor: unknown): string[][] {
  if (!Array.isArray(valor)) return [];
  const lineas: string[][] = [];
  for (const elemento of valor) {
    if (Array.isArray(elemento)) {
      const textos = listaTextos(elemento)
        .map((t) => t.trim())
        .filter((t) => t !== '');
      if (textos.length > 0) lineas.push(textos);
    } else if (typeof elemento === 'string' && elemento.trim() !== '') {
      lineas.push([elemento.trim()]);
    }
  }
  return lineas;
}

function normalizarBloqueos(valor: unknown): Bloqueo[] {
  if (!Array.isArray(valor)) return [];
  const bloques: Bloqueo[] = [];
  for (const elemento of valor) {
    if (!esObjeto(elemento)) continue;
    bloques.push({
      stands: listaTextos(elemento['stands']),
      wingspan: texto(elemento['wingspan']),
      length: numeroONull(elemento['length']),
    });
  }
  return bloques;
}

function normalizarLimites(valor: unknown): Limite[] {
  if (!Array.isArray(valor)) return [];
  const limites: Limite[] = [];
  for (const elemento of valor) {
    if (!esObjeto(elemento)) continue;
    limites.push({
      stands: listaTextos(elemento['stands']),
      wingspan: texto(elemento['wingspan']),
      limitado: texto(elemento['limitado']),
      length: numeroONull(elemento['length']),
      longitudLimitada: numeroONull(elemento['longitudLimitada']),
    });
  }
  return limites;
}

function normalizarCoord(valor: unknown): Coordenada[] {
  if (!Array.isArray(valor)) return [];
  const puntos: Coordenada[] = [];
  for (const elemento of valor) {
    if (!esObjeto(elemento)) continue;
    const lat = numeroONull(elemento['lat']);
    const lon = numeroONull(elemento['lon']);
    if (lat !== null && lon !== null) puntos.push({ lat, lon });
  }
  return puntos;
}

function normalizarHeading(valor: unknown): Heading | null {
  if (!esObjeto(valor)) return null;
  const grados = numeroONull(valor['grados']);
  if (grados === null) return null;
  return {
    grados,
    tolerancia: numeroONull(valor['tolerancia']) ?? TOLERANCIA_HEADING_POR_DEFECTO,
  };
}

// Rango min/max de un campo de tamaño. Admite los nombres antiguos de la Fase 2
// (wingspan y length como número único = máximo; 0 significaba "sin límite").
function normalizarRango(
  datos: Record<string, unknown>,
  claveMin: string,
  claveMax: string,
  claveAntigua: string | null,
): { min: number | null; max: number | null } {
  if (claveMax in datos) {
    return { min: numeroONull(datos[claveMin]), max: numeroONull(datos[claveMax]) };
  }
  if (claveAntigua !== null) {
    const antiguo = numeroONull(datos[claveAntigua]);
    return { min: null, max: antiguo !== null && antiguo > 0 ? antiguo : null };
  }
  return { min: null, max: null };
}

// Normaliza un objeto de campos GRPlugin venga del formato que venga (Fase 2 o actual).
export function normalizarCamposGrPlugin(datos: Record<string, unknown>): CamposGrPlugin {
  const schengenCrudo = datos['schengen'];
  let schengen: RestriccionSchengen = 'cualquiera';
  if (
    typeof schengenCrudo === 'string' &&
    (RESTRICCIONES_SCHENGEN as readonly string[]).includes(schengenCrudo)
  ) {
    schengen = schengenCrudo as RestriccionSchengen;
  } else if (datos['nonSchengen'] === true) {
    schengen = 'non-schengen';
  }

  const notAdep = Array.isArray(datos['notAdep'])
    ? listaTextos(datos['notAdep'])
    : typeof datos['notadep'] === 'string' && datos['notadep'].trim() !== ''
      ? [datos['notadep'].trim()]
      : [];

  const wingspan = normalizarRango(datos, 'wingspanMin', 'wingspanMax', 'wingspan');
  const length = normalizarRango(datos, 'lengthMin', 'lengthMax', 'length');
  const height = normalizarRango(datos, 'heightMin', 'heightMax', null);
  const mtow = normalizarRango(datos, 'mtowMin', 'mtowMax', null);

  // Los valores por defecto de la guía (use/wtc '', priority 0) solo se aplican
  // a campos que no existan: los guardados se respetan.
  const prioridad = numeroONull(datos['priority']);

  return {
    use: texto(datos['use']),
    wtc: texto(datos['wtc']),
    notWtc: texto(datos['notWtc']),
    callsign: listaTextos(datos['callsign']),
    notCallsign: listaTextos(datos['notCallsign']),
    schengen,
    atyp: listaTextos(datos['atyp']),
    notAtyp: listaTextos(datos['notAtyp']),
    engineType: texto(datos['engineType']),
    notEngineType: texto(datos['notEngineType']),
    priority: prioridad === null ? PRIORIDAD_NEUTRAL : Math.trunc(prioridad),
    wingspanMin: wingspan.min,
    wingspanMax: wingspan.max,
    lengthMin: length.min,
    lengthMax: length.max,
    heightMin: height.min,
    heightMax: height.max,
    mtowMin: mtow.min,
    mtowMax: mtow.max,
    codeMin: texto(datos['codeMin']).toUpperCase(),
    codeMax: texto(datos['codeMax']).toUpperCase(),
    adep: listaTextos(datos['adep']),
    notAdep,
    via: listaTextos(datos['via']),
    notVia: listaTextos(datos['notVia']),
    remarks: normalizarRemarks(datos['remarks']),
    notRemarks: normalizarRemarks(datos['notRemarks']),
    manual: datos['manual'] === true,
    area: datos['area'] === true,
    heading: normalizarHeading(datos['heading']),
    coord: normalizarCoord(datos['coord']),
    blocks: normalizarBloqueos(datos['blocks']),
    limits: normalizarLimites(datos['limits']),
  };
}

// Normaliza un stand GRPlugin original (grplugin-original.json), también si viene de la Fase 2.
export function normalizarStandGRPlugin(datos: unknown): StandGRPlugin | null {
  if (!esObjeto(datos)) return null;
  const icao = texto(datos['icao']).toUpperCase();
  const designador = texto(datos['designador']);
  const lat = numeroONull(datos['lat']);
  const lon = numeroONull(datos['lon']);
  if (!/^[A-Z]{4}$/.test(icao) || designador === '' || lat === null || lon === null) return null;
  const campos = normalizarCamposGrPlugin(datos);
  const separado = separarBloqueos(campos.blocks, listaTextos(datos['incompatibilidades']));
  return {
    icao,
    designador,
    lat,
    lon,
    radio: numeroONull(datos['radio']) ?? 32,
    ...campos,
    blocks: separado.blocks,
    incompatibilidades: separado.incompatibilidades,
  };
}

function errorStand(campo: string, detalle: string): never {
  throw new Error(`El stand guardado no es válido (${campo}: ${detalle})`);
}

// Valida y migra al modelo actual un stand leído de stands.json.
// Lanza un error explícito si faltan datos imprescindibles.
export function normalizarStandGuardado(datos: unknown, icaoEsperado: string): Stand {
  if (!esObjeto(datos)) errorStand('stand', 'no es un objeto');
  const id = texto(datos['id']);
  if (id === '') errorStand('id', 'falta el identificador');
  const icao = texto(datos['icao']).toUpperCase();
  if (icao !== icaoEsperado) errorStand('icao', `es "${icao}" y se esperaba "${icaoEsperado}"`);
  const designador = texto(datos['designador']).trim();
  if (designador === '') errorStand('designador', 'está vacío');
  // Sin latitud ni longitud (null, ausentes o NaN en memoria) = stand sin coordenadas.
  const latCruda = datos['lat'];
  const lonCruda = datos['lon'];
  const coordenadaAusente = (valor: unknown): boolean =>
    valor === null || valor === undefined || (typeof valor === 'number' && Number.isNaN(valor));
  const sinCoordenadas = coordenadaAusente(latCruda) && coordenadaAusente(lonCruda);
  let lat: number;
  let lon: number;
  if (sinCoordenadas) {
    lat = Number.NaN;
    lon = Number.NaN;
  } else {
    const latLeida = numeroONull(latCruda);
    const lonLeida = numeroONull(lonCruda);
    if (latLeida === null || lonLeida === null) errorStand('lat/lon', 'no son números válidos');
    if (latLeida < -90 || latLeida > 90 || lonLeida < -180 || lonLeida > 180) {
      errorStand('lat/lon', 'están fuera de rango');
    }
    lat = latLeida;
    lon = lonLeida;
  }

  const salidaCruda = datos['salida'];
  const salida: Salida = (SALIDAS as readonly string[]).includes(salidaCruda as string)
    ? (salidaCruda as Salida)
    : 'desconocida';
  const origenCrudo = datos['origen'];
  const origen = (ORIGENES as readonly string[]).includes(origenCrudo as string)
    ? (origenCrudo as (typeof ORIGENES)[number])
    : 'aip';
  const radio = numeroONull(datos['radio']);
  const campos = normalizarCamposGrPlugin(datos);
  const separado = separarBloqueos(campos.blocks, listaTextos(datos['incompatibilidades']));

  const stand: Stand = {
    id,
    icao,
    designador,
    rampa: texto(datos['rampa']),
    lat,
    lon,
    radio: radio !== null && radio >= 0 ? radio : 32,
    salida,
    maxAcft: texto(datos['maxAcft']),
    incompatibilidades: separado.incompatibilidades,
    ...campos,
    blocks: separado.blocks,
    origen,
  };
  if (typeof datos['activo'] === 'boolean') stand.activo = datos['activo'];
  if (esObjeto(datos['aipOriginal'])) {
    stand.aipOriginal = { ...(datos['aipOriginal'] as unknown as StandAIP) };
  }
  if (esObjeto(datos['grpluginOriginal'])) {
    const original = normalizarStandGRPlugin(datos['grpluginOriginal']);
    if (original !== null) stand.grpluginOriginal = original;
  }
  return stand;
}

// --- Exportación -------------------------------------------------------------

export function formatearNumero(valor: number): string {
  if (!Number.isFinite(valor)) throw new Error(`Número no válido para exportar: ${String(valor)}`);
  const redondeado = Math.round(valor * 100) / 100;
  return String(Object.is(redondeado, -0) ? 0 : redondeado);
}

function lineaRango(
  nombre: string,
  minimo: number | null,
  maximo: number | null,
  designador: string,
): string | null {
  if (minimo === null && maximo === null) return null;
  if (minimo !== null && maximo === null) {
    throw new Error(`No se puede exportar el stand ${designador}: ${nombre} tiene mínimo sin máximo`);
  }
  if (minimo !== null) {
    return `${nombre}:${formatearNumero(minimo)}:${formatearNumero(maximo as number)}`;
  }
  return `${nombre}:${formatearNumero(maximo as number)}`;
}

function lineaCode(stand: Stand | StandGRPlugin): string | null {
  if (stand.codeMin === '' && stand.codeMax === '') return null;
  if (stand.codeMin !== '' && stand.codeMax === '') {
    throw new Error(
      `No se puede exportar el stand ${stand.designador}: CODE tiene mínimo sin máximo`,
    );
  }
  return stand.codeMin !== ''
    ? `CODE:${stand.codeMin}:${stand.codeMax}`
    : `CODE:${stand.codeMax}`;
}

// Líneas de un bloque STAND en el orden fijo de la guía (3.6).
export function lineasDeStandGRPlugin(stand: Stand | StandGRPlugin): string[] {
  // Un stand desactivado nunca se extrae a los datos de GRPlugin.
  if ('activo' in stand && stand.activo === false) return [];
  const lineas: string[] = [];
  if (stand.coord.length > 0) {
    lineas.push(`STAND:${stand.icao}:${stand.designador}`);
    for (const punto of stand.coord) {
      const formateada = formatearCoordenadaGRPlugin(punto.lat, punto.lon);
      lineas.push(`COORD:${formateada.lat}:${formateada.lon}`);
    }
  } else if (Number.isFinite(stand.lat) && Number.isFinite(stand.lon)) {
    const formateada = formatearCoordenadaGRPlugin(stand.lat, stand.lon);
    lineas.push(
      `STAND:${stand.icao}:${stand.designador}:${formateada.lat}:${formateada.lon}:${Math.round(stand.radio)}`,
    );
  } else {
    // Stand sin coordenadas ni COORD: se exporta el bloque sin posición.
    lineas.push(`STAND:${stand.icao}:${stand.designador}`);
  }

  if (stand.heading !== null) {
    lineas.push(
      `HEADING:${formatearNumero(stand.heading.grados)}:${formatearNumero(stand.heading.tolerancia)}`,
    );
  }
  if (stand.manual) lineas.push('MANUAL');
  if (stand.area) lineas.push('AREA');
  if (stand.use !== '') lineas.push(`USE:${stand.use}`);
  if (stand.wtc !== '') lineas.push(`WTC:${stand.wtc}`);
  if (stand.notWtc !== '') lineas.push(`NOTWTC:${stand.notWtc}`);
  if (stand.schengen === 'schengen') lineas.push('SCHENGEN');
  else if (stand.schengen === 'non-schengen') lineas.push('NON-SCHENGEN');
  if (stand.atyp.length > 0) lineas.push(`ATYP:${stand.atyp.join(',')}`);
  if (stand.notAtyp.length > 0) lineas.push(`NOTATYP:${stand.notAtyp.join(',')}`);
  if (stand.engineType !== '') lineas.push(`ENGINETYPE:${stand.engineType}`);
  if (stand.notEngineType !== '') lineas.push(`NOTENGINETYPE:${stand.notEngineType}`);

  for (const [nombre, minimo, maximo] of [
    ['WINGSPAN', stand.wingspanMin, stand.wingspanMax],
    ['LENGTH', stand.lengthMin, stand.lengthMax],
    ['HEIGHT', stand.heightMin, stand.heightMax],
    ['MTOW', stand.mtowMin, stand.mtowMax],
  ] as const) {
    const linea = lineaRango(nombre, minimo, maximo, stand.designador);
    if (linea !== null) lineas.push(linea);
  }
  const code = lineaCode(stand);
  if (code !== null) lineas.push(code);
  if (stand.priority !== PRIORIDAD_NEUTRAL) lineas.push(`PRIORITY:${stand.priority}`);

  if (stand.callsign.length > 0) lineas.push(`CALLSIGN:${stand.callsign.join(',')}`);
  if (stand.notCallsign.length > 0) lineas.push(`NOTCALLSIGN:${stand.notCallsign.join(',')}`);
  if (stand.adep.length > 0) lineas.push(`ADEP:${stand.adep.join(',')}`);
  if (stand.notAdep.length > 0) lineas.push(`NOTADEP:${stand.notAdep.join(',')}`);
  if (stand.via.length > 0) lineas.push(`VIA:${stand.via.join(',')}`);
  if (stand.notVia.length > 0) lineas.push(`NOTVIA:${stand.notVia.join(',')}`);
  for (const linea of stand.remarks) lineas.push(`REMARKS:${linea.join(':')}`);
  for (const linea of stand.notRemarks) lineas.push(`NOTREMARKS:${linea.join(':')}`);

  // Los stands incompatibles (AIP o BLOCKS sin umbral) se exportan como BLOCKS:StandList.
  if (stand.incompatibilidades.length > 0) {
    for (const designador of stand.incompatibilidades) {
      if (designador.trim() === '' || designador.includes(',') || designador.includes(':')) {
        throw new Error(
          `No se puede exportar el stand ${stand.designador}: designador de incompatibilidad no válido: "${designador}"`,
        );
      }
    }
    lineas.push(`BLOCKS:${stand.incompatibilidades.join(',')}`);
  }
  // BLOCKS con umbral: incompatibles solo si la aeronave supera envergadura/longitud.
  for (const bloqueo of stand.blocks) {
    if (bloqueo.stands.length === 0) {
      throw new Error(`No se puede exportar el stand ${stand.designador}: BLOCKS sin stands`);
    }
    if (bloqueo.wingspan === '') {
      throw new Error(
        bloqueo.length !== null
          ? `No se puede exportar el stand ${stand.designador}: BLOCKS con longitud pero sin envergadura`
          : `No se puede exportar el stand ${stand.designador}: BLOCKS con umbral sin envergadura o código (los BLOCKS sin umbral van en Incompatibilidades)`,
      );
    }
    let linea = `BLOCKS:${bloqueo.stands.join(',')}:${bloqueo.wingspan}`;
    if (bloqueo.length !== null) linea += `:${formatearNumero(bloqueo.length)}`;
    lineas.push(linea);
  }
  for (const limite of stand.limits) {
    if (limite.stands.length === 0) {
      throw new Error(`No se puede exportar el stand ${stand.designador}: LIMITS sin stands`);
    }
    let linea = `LIMITS:${limite.stands.join(',')}:${limite.wingspan}:${limite.limitado}`;
    if (limite.length !== null) {
      if (limite.longitudLimitada === null) {
        throw new Error(
          `No se puede exportar el stand ${stand.designador}: LIMITS con longitud pero sin longitud limitada`,
        );
      }
      linea += `:${formatearNumero(limite.length)}:${formatearNumero(limite.longitudLimitada)}`;
    }
    lineas.push(linea);
  }
  return lineas;
}

// GRPlugin identifica los parking por su designador: nunca se exportan dos
// stand con el mismo designador en un aeropuerto.
function comprobarDesignadoresUnicos(stands: readonly Stand[], codigo: string): void {
  const vistos = new Map<string, Stand>();
  for (const stand of stands) {
    const clave = stand.designador.trim().toUpperCase();
    const previo = vistos.get(clave);
    if (previo !== undefined) {
      const rampaPrevia = previo.rampa.trim();
      const rampaActual = stand.rampa.trim();
      const rampas =
        rampaPrevia === '' && rampaActual === ''
          ? ''
          : ` (rampas ${rampaPrevia === '' ? '—' : rampaPrevia} y ${rampaActual === '' ? '—' : rampaActual})`;
      throw new Error(
        `No se puede exportar ${codigo}: el designador ${stand.designador} está repetido${rampas}; ` +
          'GRPlugin no admite dos parking con el mismo designador',
      );
    }
    vistos.set(clave, stand);
  }
}

// Genera el contenido completo de un fichero GRpluginStands.txt para un aeropuerto:
// cabecera, GROUP, bloques STAND y STANDLIST del aeropuerto.
export function exportarStandsGRPlugin(
  icao: string,
  stands: readonly Stand[],
  globales?: DatosGlobalesGrPlugin,
  fecha: Date = new Date(),
): string {
  const codigo = icao.trim().toUpperCase();
  const exportables = stands.filter((stand) => stand.activo !== false);
  for (const stand of exportables) {
    if (stand.icao !== codigo) {
      throw new Error(`No se puede exportar: el stand ${stand.designador} no pertenece a ${codigo}`);
    }
  }
  comprobarDesignadoresUnicos(exportables, codigo);
  const lineas: string[] = [
    '// Generado por StandDeck',
    `// Aeropuerto: ${codigo} · ${exportables.length} stands · ${fecha.toISOString()}`,
    '',
  ];
  if (globales !== undefined) {
    const grupos = Object.entries(globales.grupos);
    if (grupos.length > 0) {
      for (const [nombre, items] of grupos) {
        lineas.push(`GROUP:${nombre}:${items.join(':')}`);
      }
      lineas.push('');
    }
  }
  for (const stand of exportables) {
    lineas.push(...lineasDeStandGRPlugin(stand));
    lineas.push('');
  }
  if (globales !== undefined) {
    const standlists = globales.standlists.filter((linea) => linea.icao === codigo);
    if (standlists.length > 0) {
      for (const linea of standlists) {
        lineas.push(
          `STANDLIST:${linea.icao}:${linea.callsigns.join(',')}:${linea.puntos}:${linea.stands.join(',')}`,
        );
      }
      lineas.push('');
    }
  }
  return `${lineas.join('\n').trimEnd()}\n`;
}

// Datos de un aeropuerto para la exportación conjunta en un único fichero.
export interface AeropuertoExportacion {
  icao: string;
  stands: readonly Stand[];
  globales?: DatosGlobalesGrPlugin;
}

// Une los GROUP de todos los aeropuertos: un mismo nombre se escribe una vez con
// la unión de sus ítems (sin duplicados) y en el orden en que aparecen.
function lineasGruposConjuntos(aeropuertos: readonly AeropuertoExportacion[]): string[] {
  const grupos = new Map<string, string[]>();
  for (const aeropuerto of aeropuertos) {
    if (aeropuerto.globales === undefined) continue;
    for (const [nombre, items] of Object.entries(aeropuerto.globales.grupos)) {
      const acumulado = grupos.get(nombre) ?? [];
      for (const item of items) {
        if (!acumulado.includes(item)) acumulado.push(item);
      }
      grupos.set(nombre, acumulado);
    }
  }
  return [...grupos.entries()].map(([nombre, items]) => `GROUP:${nombre}:${items.join(':')}`);
}

// Genera un único GRpluginStands.txt con varios aeropuertos: una cabecera, los
// GROUP unidos, los stands de cada aeropuerto en el orden indicado (con sus
// STANDLIST justo después) y las líneas en blanco de separación de la guía.
export function exportarVariosAeropuertosGRPlugin(
  aeropuertos: readonly AeropuertoExportacion[],
  fecha: Date = new Date(),
): string {
  if (aeropuertos.length === 0) throw new Error('No hay aeropuertos que exportar');
  // Los stands desactivados no se incluyen nunca en el fichero.
  const exportables = aeropuertos.map((aeropuerto) => ({
    ...aeropuerto,
    stands: aeropuerto.stands.filter((stand) => stand.activo !== false),
  }));
  const codigos: string[] = [];
  for (const aeropuerto of exportables) {
    const codigo = aeropuerto.icao.trim().toUpperCase();
    if (codigos.includes(codigo)) {
      throw new Error(`No se puede exportar: el aeropuerto ${codigo} está repetido`);
    }
    codigos.push(codigo);
    for (const stand of aeropuerto.stands) {
      if (stand.icao !== codigo) {
        throw new Error(`No se puede exportar: el stand ${stand.designador} no pertenece a ${codigo}`);
      }
    }
    comprobarDesignadoresUnicos(aeropuerto.stands, codigo);
  }
  const total = exportables.reduce((suma, aeropuerto) => suma + aeropuerto.stands.length, 0);
  const detalle = exportables
    .map((aeropuerto) => `${aeropuerto.icao.trim().toUpperCase()} (${aeropuerto.stands.length})`)
    .join(', ');
  const lineas: string[] = [
    '// Generado por StandDeck',
    `// Aeropuertos: ${detalle} · ${exportables.length} aeropuerto${exportables.length === 1 ? '' : 's'} · ${total} stands · ${fecha.toISOString()}`,
    '',
  ];
  const grupos = lineasGruposConjuntos(exportables);
  if (grupos.length > 0) {
    lineas.push(...grupos, '');
  }
  for (const aeropuerto of exportables) {
    const codigo = aeropuerto.icao.trim().toUpperCase();
    for (const stand of aeropuerto.stands) {
      lineas.push(...lineasDeStandGRPlugin(stand), '');
    }
    if (aeropuerto.globales !== undefined) {
      const standlists = aeropuerto.globales.standlists.filter((linea) => linea.icao === codigo);
      for (const linea of standlists) {
        lineas.push(
          `STANDLIST:${linea.icao}:${linea.callsigns.join(',')}:${linea.puntos}:${linea.stands.join(',')}`,
        );
      }
      if (standlists.length > 0) lineas.push('');
    }
  }
  return `${lineas.join('\n').trimEnd()}\n`;
}
