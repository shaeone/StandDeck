// Reglas puras de creación y fusión de stands (sin acceso a disco ni a Electron).
import type {
  AvisoParseo,
  CambioStandImportacion,
  CampoGRPlugin,
  CamposGrPlugin,
  EstrategiaFusion,
  IncongruenciaImportacion,
  Stand,
  StandAIP,
  StandGRPlugin,
} from './types';
import type { AircraftDatabase } from './aircraft-db';
import {
  CAMPOS_DIMENSION,
  codigoOaciDesdeEnvergadura,
  combinarDimensiones,
  dimensionesAipDeStandAip,
  dimensionesEfectivasDeStand,
  dimensionesVacias,
  radioDesdeDimensiones,
  radioVigenteDeStand,
  type Dimensiones,
} from './aircraft-db';
import { RADIO_POR_DEFECTO, valoresAipPorDefecto, valoresGrPluginPorDefecto } from './defaults';
import { copiarCamposGrPlugin, copiarStandGRPlugin } from './grplugin';
import { cambioStand, camposCambiadosStand, compararAipConGrPlugin } from './importacion';
import { claveDesignador } from './emparejamiento';

export { claveDesignador, claveStand, emparejarStands } from './emparejamiento';

// Un stand GRPlugin recién parseado junto a los campos que estaban presentes en el fichero.
// Los campos ausentes no sobrescriben los valores existentes al fusionar.
export interface EntradaGrPlugin {
  stand: StandGRPlugin;
  presentes: readonly CampoGRPlugin[];
}

export interface ResultadoFusionGrPlugin {
  stands: Stand[];
  nuevos: number;
  actualizados: number;
  ignorados: number;
  eliminados: number;
  // Entradas del fichero que se aplicaron (actualizadas o creadas).
  aplicados: EntradaGrPlugin[];
  // Diferencias de ancho, largo o alto entre GRPlugin y lo existente.
  avisos: AvisoParseo[];
  // Listado de cambios por stand para mostrar antes o después de importar.
  cambios: CambioStandImportacion[];
  // Diferencias entre el GRPlugin y el AIP guardado (prevalece el AIP).
  incongruencias: IncongruenciaImportacion[];
  // Designadores de stands con AIP que se conservan con «reemplazar» porque no
  // están en el fichero.
  conservarOriginales: string[];
}

export function copiarStandAIP(stand: StandAIP): StandAIP {
  return { ...stand, incompatibilidades: [...stand.incompatibilidades] };
}

// Primera carga desde AIP: campos AIP del parser + valores GRPlugin por defecto.
// Ancho, largo y alto del AIP (metros o tabla FAA según MAX ACFT) se escriben en
// los mismos campos que usa GRPlugin.
export function crearStandDesdeAip(
  standAip: StandAIP,
  generarId: () => string,
  db: AircraftDatabase | null = null,
): Stand {
  const dimensiones = dimensionesAipDeStandAip(standAip, db);
  return {
    id: generarId(),
    icao: standAip.icao,
    designador: standAip.designador,
    rampa: standAip.rampa,
    lat: standAip.lat,
    lon: standAip.lon,
    salida: standAip.salida,
    maxAcft: standAip.maxAcft,
    incompatibilidades: [...standAip.incompatibilidades],
    ...valoresGrPluginPorDefecto(),
    // Valores deducidos del AIP: USE de las observaciones, medidas en metros,
    // CODE máximo (A-F) y radio del área circular según la envergadura máxima.
    use: standAip.use ?? '',
    codeMax: codigoOaciDesdeEnvergadura(dimensiones.wingspanMax) ?? '',
    radio: radioDesdeDimensiones(dimensiones) ?? RADIO_POR_DEFECTO,
    wingspanMax: dimensiones.wingspanMax,
    lengthMax: dimensiones.lengthMax,
    heightMax: dimensiones.heightMax,
    origen: 'aip',
    aipOriginal: copiarStandAIP(standAip),
  };
}

// Stand que solo existe en un fichero GRPlugin: sin datos AIP.
export function crearStandDesdeGrPlugin(standGr: StandGRPlugin, generarId: () => string): Stand {
  return {
    id: generarId(),
    icao: standGr.icao,
    designador: standGr.designador,
    lat: standGr.lat,
    lon: standGr.lon,
    // El radio de GRPlugin se descarta: se calcula del MAX ACFT; 32 m por defecto.
    radio: RADIO_POR_DEFECTO,
    ...valoresAipPorDefecto(),
    // Los BLOCKS sin umbral del fichero son los stands incompatibles.
    incompatibilidades: [...standGr.incompatibilidades],
    ...copiarCamposGrPlugin(standGr),
    origen: 'grplugin',
    grpluginOriginal: copiarStandGRPlugin(standGr),
  };
}

// Asigna un campo GRPlugin presente en el fichero (copia profunda de arrays y objetos).
export function asignarCampoGrPlugin(destino: CamposGrPlugin, campo: CampoGRPlugin, origen: CamposGrPlugin): void {
  switch (campo) {
    case 'use':
      destino.use = origen.use;
      return;
    case 'wtc':
      destino.wtc = origen.wtc;
      return;
    case 'notWtc':
      destino.notWtc = origen.notWtc;
      return;
    case 'callsign':
      destino.callsign = [...origen.callsign];
      return;
    case 'notCallsign':
      destino.notCallsign = [...origen.notCallsign];
      return;
    case 'schengen':
      destino.schengen = origen.schengen;
      return;
    case 'atyp':
      destino.atyp = [...origen.atyp];
      return;
    case 'notAtyp':
      destino.notAtyp = [...origen.notAtyp];
      return;
    case 'engineType':
      destino.engineType = origen.engineType;
      return;
    case 'notEngineType':
      destino.notEngineType = origen.notEngineType;
      return;
    case 'priority':
      destino.priority = origen.priority;
      return;
    case 'wingspanMin':
      destino.wingspanMin = origen.wingspanMin;
      return;
    case 'wingspanMax':
      destino.wingspanMax = origen.wingspanMax;
      return;
    case 'lengthMin':
      destino.lengthMin = origen.lengthMin;
      return;
    case 'lengthMax':
      destino.lengthMax = origen.lengthMax;
      return;
    case 'heightMin':
      destino.heightMin = origen.heightMin;
      return;
    case 'heightMax':
      destino.heightMax = origen.heightMax;
      return;
    case 'mtowMin':
      destino.mtowMin = origen.mtowMin;
      return;
    case 'mtowMax':
      destino.mtowMax = origen.mtowMax;
      return;
    case 'codeMin':
      destino.codeMin = origen.codeMin;
      return;
    case 'codeMax':
      destino.codeMax = origen.codeMax;
      return;
    case 'adep':
      destino.adep = [...origen.adep];
      return;
    case 'notAdep':
      destino.notAdep = [...origen.notAdep];
      return;
    case 'via':
      destino.via = [...origen.via];
      return;
    case 'notVia':
      destino.notVia = [...origen.notVia];
      return;
    case 'remarks':
      destino.remarks = origen.remarks.map((linea) => [...linea]);
      return;
    case 'notRemarks':
      destino.notRemarks = origen.notRemarks.map((linea) => [...linea]);
      return;
    case 'manual':
      destino.manual = origen.manual;
      return;
    case 'area':
      destino.area = origen.area;
      return;
    case 'heading':
      destino.heading = origen.heading === null ? null : { ...origen.heading };
      return;
    case 'coord':
      destino.coord = origen.coord.map((punto) => ({ lat: punto.lat, lon: punto.lon }));
      return;
    case 'blocks':
      destino.blocks = origen.blocks.map((bloqueo) => ({
        stands: [...bloqueo.stands],
        wingspan: bloqueo.wingspan,
        length: bloqueo.length,
      }));
      return;
    case 'limits':
      destino.limits = origen.limits.map((limite) => ({
        stands: [...limite.stands],
        wingspan: limite.wingspan,
        limitado: limite.limitado,
        length: limite.length,
        longitudLimitada: limite.longitudLimitada,
      }));
      return;
    case 'radio':
      // El radio vive en Stand, no en CamposGrPlugin; se trata en aplicarCamposGrPlugin.
      return;
  }
}

function esCampoDimension(campo: CampoGRPlugin): boolean {
  return (CAMPOS_DIMENSION as readonly string[]).includes(campo);
}

// Solo las medidas máximas presentes en el bloque GRPlugin (null = no está en el fichero).
function dimensionesGrPluginEntrada(entrada: EntradaGrPlugin): Dimensiones {
  const dimensiones = dimensionesVacias();
  for (const campo of CAMPOS_DIMENSION) {
    if (!entrada.presentes.includes(campo)) continue;
    const valor = entrada.stand[campo];
    if (valor !== null) dimensiones[campo] = valor;
  }
  return dimensiones;
}

// Medidas comunes al fusionar un bloque GRPlugin: parte de lo efectivo del stand
// (campos GRPlugin + AIP) y aplica el valor del AIP si el stand tiene AIP; si no
// lo tiene, el valor mayor. Avisa de cada diferencia.
function fusionarMedidasDeEntrada(
  stand: Stand,
  entrada: EntradaGrPlugin,
  db: AircraftDatabase | null,
  avisos: AvisoParseo[],
): Dimensiones {
  const existentes = dimensionesEfectivasDeStand(stand, db);
  const nuevas = dimensionesGrPluginEntrada(entrada);
  const tieneAip = stand.aipOriginal !== undefined;
  const etiquetaActual = tieneAip ? 'AIP' : 'el valor existente';
  const combinadas = combinarDimensiones(
    existentes,
    nuevas,
    etiquetaActual,
    'GRPlugin',
    stand.designador,
    tieneAip ? 'actual' : 'mayor',
  );
  for (const mensaje of combinadas.avisos) avisos.push({ icao: stand.icao, mensaje });
  return combinadas.dimensiones;
}

// Aplica solo los campos GRPlugin presentes en el fichero. Nunca toca los campos AIP.
// Las medidas máximas (WINGSPAN/LENGTH/HEIGHT) se combinan por el valor mayor.
function aplicarCamposGrPlugin(
  stand: Stand,
  entrada: EntradaGrPlugin,
  db: AircraftDatabase | null,
  avisos: AvisoParseo[],
): Stand {
  const actualizado: Stand = {
    ...stand,
    ...copiarCamposGrPlugin(stand),
    incompatibilidades: [...stand.incompatibilidades],
  };
  const { stand: gr, presentes } = entrada;
  for (const campo of presentes) {
    // El radio de GRPlugin se descarta: se calcula del MAX ACFT (AIP).
    if (campo === 'radio') continue;
    if (!esCampoDimension(campo)) {
      asignarCampoGrPlugin(actualizado, campo, gr);
    }
  }
  const dimensiones = fusionarMedidasDeEntrada(stand, entrada, db, avisos);
  actualizado.wingspanMax = dimensiones.wingspanMax;
  actualizado.lengthMax = dimensiones.lengthMax;
  actualizado.heightMax = dimensiones.heightMax;
  // Los BLOCKS sin umbral del fichero son los stands incompatibles del stand: si el
  // fichero los trae y el AIP no tiene incompatibilidades, se aplican. Si el AIP
  // tiene incompatibilidades, prevalecen las del AIP (se listan como incongruencia).
  if (presentes.includes('blocks') && gr.incompatibilidades.length > 0) {
    const incompatAip = stand.aipOriginal?.incompatibilidades ?? [];
    if (incompatAip.length === 0) actualizado.incompatibilidades = [...gr.incompatibilidades];
  }
  actualizado.radio = radioVigenteDeStand(actualizado, db);
  return actualizado;
}

// Si hay varias entradas con el mismo designador en un fichero, gana la última.
function deduplicarImportados(importados: readonly EntradaGrPlugin[]): EntradaGrPlugin[] {
  const mapa = new Map<string, EntradaGrPlugin>();
  for (const entrada of importados) {
    mapa.set(claveDesignador(entrada.stand.designador), entrada);
  }
  return [...mapa.values()];
}

export function fusionarGrPlugin(
  actuales: readonly Stand[],
  importados: readonly EntradaGrPlugin[],
  estrategia: EstrategiaFusion,
  generarId: () => string,
  db: AircraftDatabase | null = null,
  eliminadosPreviamente: ReadonlySet<string> = new Set(),
): ResultadoFusionGrPlugin {
  const entradas = deduplicarImportados(importados);
  const avisos: AvisoParseo[] = [];
  const cambios: CambioStandImportacion[] = [];
  const incongruencias: IncongruenciaImportacion[] = [];
  const conservarOriginales: string[] = [];
  const cambioNuevo = (designador: string): CambioStandImportacion => {
    const cambio = cambioStand(designador, 'nuevo');
    if (eliminadosPreviamente.has(claveDesignador(designador))) cambio.previamenteEliminado = true;
    return cambio;
  };

  if (estrategia === 'reemplazar') {
    const actualesPorClave = new Map(actuales.map((stand) => [claveDesignador(stand.designador), stand]));
    const clavesFichero = new Set(entradas.map((entrada) => claveDesignador(entrada.stand.designador)));
    const conservados = new Set<string>();
    const stands: Stand[] = [];
    for (const entrada of entradas) {
      const clave = claveDesignador(entrada.stand.designador);
      const existente = actualesPorClave.get(clave);
      const nuevo = crearStandDesdeGrPlugin(entrada.stand, generarId);
      if (existente === undefined) {
        stands.push(nuevo);
        cambios.push(cambioNuevo(entrada.stand.designador));
        continue;
      }
      conservados.add(clave);
      // Las medidas comunes del AIP prevalecen; sin AIP se conserva el valor mayor.
      const dimensiones = fusionarMedidasDeEntrada(existente, entrada, db, avisos);
      let resultado: Stand;
      if (existente.aipOriginal !== undefined) {
        // El AIP prevalece en sus campos, su posición y sus incompatibilidades.
        incongruencias.push(...compararAipConGrPlugin(existente.aipOriginal, entrada.stand, db));
        const aip = existente.aipOriginal;
        resultado = {
          ...nuevo,
          id: existente.id,
          ...(existente.activo !== undefined ? { activo: existente.activo } : {}),
          rampa: existente.rampa,
          maxAcft: existente.maxAcft,
          salida: existente.salida,
          lat: existente.lat,
          lon: existente.lon,
          incompatibilidades:
            aip.incompatibilidades.length > 0
              ? [...existente.incompatibilidades]
              : [...nuevo.incompatibilidades],
          aipOriginal: copiarStandAIP(aip),
          origen: 'mixto',
          ...dimensiones,
          radio: radioVigenteDeStand(existente, db),
        };
      } else {
        resultado = {
          ...nuevo,
          id: existente.id,
          ...(existente.activo !== undefined ? { activo: existente.activo } : {}),
          ...dimensiones,
          radio: radioVigenteDeStand(existente, db),
        };
      }
      stands.push(resultado);
      const campos = camposCambiadosStand(existente, resultado);
      if (campos.length > 0) cambios.push(cambioStand(existente.designador, 'actualizado', campos));
    }
    // Los stands fuera del fichero: los que tienen AIP se conservan (prevalece el
    // AIP); los que solo venían del GRPlugin desaparecen.
    let eliminados = 0;
    for (const stand of actuales) {
      if (clavesFichero.has(claveDesignador(stand.designador))) continue;
      if (stand.aipOriginal !== undefined) {
        stands.push(stand);
        conservarOriginales.push(stand.designador);
      } else {
        eliminados += 1;
        cambios.push(cambioStand(stand.designador, 'eliminado'));
      }
    }
    return {
      stands,
      nuevos: stands.length - conservados.size - conservarOriginales.length,
      actualizados: conservados.size,
      ignorados: 0,
      eliminados,
      aplicados: entradas,
      avisos,
      cambios,
      incongruencias,
      conservarOriginales,
    };
  }

  const porClave = new Map(actuales.map((stand) => [claveDesignador(stand.designador), stand]));
  const aplicados: EntradaGrPlugin[] = [];
  let nuevos = 0;
  let actualizados = 0;
  let ignorados = 0;

  for (const entrada of entradas) {
    const clave = claveDesignador(entrada.stand.designador);
    const existente = porClave.get(clave);

    if (existente === undefined) {
      porClave.set(clave, crearStandDesdeGrPlugin(entrada.stand, generarId));
      nuevos += 1;
      aplicados.push(entrada);
      cambios.push(cambioNuevo(entrada.stand.designador));
      continue;
    }

    if (estrategia === 'solo-nuevos') {
      ignorados += 1;
      cambios.push(cambioStand(existente.designador, 'ignorado'));
      continue;
    }

    // Fusionar: conserva los campos AIP y actualiza solo los GRPlugin presentes.
    if (existente.aipOriginal !== undefined) {
      incongruencias.push(...compararAipConGrPlugin(existente.aipOriginal, entrada.stand, db));
    }
    const actualizado = aplicarCamposGrPlugin(existente, entrada, db, avisos);
    actualizado.grpluginOriginal = copiarStandGRPlugin(entrada.stand);
    actualizado.origen = existente.origen === 'grplugin' ? 'grplugin' : 'mixto';
    porClave.set(clave, actualizado);
    actualizados += 1;
    aplicados.push(entrada);
    const campos = camposCambiadosStand(existente, actualizado);
    if (campos.length > 0) cambios.push(cambioStand(existente.designador, 'actualizado', campos));
  }

  return {
    stands: [...porClave.values()],
    nuevos,
    actualizados,
    ignorados,
    eliminados: 0,
    aplicados,
    avisos,
    cambios,
    incongruencias,
    conservarOriginales,
  };
}

// Construye el grplugin-original.json resultante de una importación:
// - reemplazar: los importados en esta operación y los de los stands con AIP que
//   se conservan (indicados en `conservar`).
// - fusionar / solo-nuevos: los importados se añaden o sustituyen por designador,
//   conservando los originales anteriores que no se han reimportado.
export function fusionarOriginalesGrPlugin(
  previos: readonly StandGRPlugin[],
  aplicados: readonly EntradaGrPlugin[],
  reemplazar: boolean,
  conservar: readonly string[] = [],
): StandGRPlugin[] {
  if (reemplazar) {
    const claves = new Set(conservar.map(claveDesignador));
    return [
      ...aplicados.map((entrada) => copiarStandGRPlugin(entrada.stand)),
      ...previos
        .filter((stand) => claves.has(claveDesignador(stand.designador)))
        .map((stand) => copiarStandGRPlugin(stand)),
    ];
  }
  const porClave = new Map(previos.map((stand) => [claveDesignador(stand.designador), copiarStandGRPlugin(stand)]));
  for (const entrada of aplicados) {
    porClave.set(claveDesignador(entrada.stand.designador), copiarStandGRPlugin(entrada.stand));
  }
  return [...porClave.values()];
}
