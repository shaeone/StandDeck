// Revisión de cambios al recargar el AIP (Fase 3.5): reglas puras.
// - calcularRevisionAip: compara el AIP recién cargado con el estado actual y con
//   el último AIP guardado (aip-original.json).
// - aplicarSeleccionRevisionAip: aplica solo los campos, altas y bajas marcados.
import type {
  AjusteMaxAcft,
  CampoAip,
  IncompatibilidadNoDescifrable,
  IncongruenciaImportacion,
  ResumenCambiosAip,
  RevisionAip,
  SeleccionRevisionAip,
  Stand,
  StandAIP,
  StandModificadoAip,
} from './types';
import type { AircraftDatabase } from './aircraft-db';
import { ETIQUETA_SALIDA, valoresAipPorDefecto } from './defaults';
import { claveDesignador, copiarStandAIP, crearStandDesdeAip } from './fusion';

export const CAMPOS_AIP: readonly CampoAip[] = [
  'rampa',
  'maxAcft',
  'salida',
  'incompatibilidades',
  'posicion',
];

export const ETIQUETA_CAMPO_AIP: Record<CampoAip, string> = {
  rampa: 'Rampa',
  maxAcft: 'Máx. aeronave',
  salida: 'Salida',
  incompatibilidades: 'Incompatibilidades',
  posicion: 'Posición',
};

// Diferencia de coordenadas por debajo de la cual se considera el mismo punto (~0,1 m).
const TOLERANCIA_POSICION = 1e-6;

type DatosAip = Pick<StandAIP, 'rampa' | 'maxAcft' | 'salida' | 'incompatibilidades' | 'lat' | 'lon'>;

function valorComparacion(origen: DatosAip, campo: Exclude<CampoAip, 'posicion'>): string {
  switch (campo) {
    case 'rampa':
      return origen.rampa.trim();
    case 'maxAcft':
      return origen.maxAcft.trim();
    case 'salida':
      return origen.salida;
    case 'incompatibilidades':
      return origen.incompatibilidades.join(', ');
  }
}

// Valor tal como se muestra en la revisión (lat/lon con 6 decimales, salida con etiqueta).
export function valorCampoAip(origen: DatosAip, campo: CampoAip): string {
  if (campo === 'posicion') return `${origen.lat.toFixed(6)}, ${origen.lon.toFixed(6)}`;
  if (campo === 'salida') return ETIQUETA_SALIDA[origen.salida];
  return valorComparacion(origen, campo);
}

function iguales(a: DatosAip, b: DatosAip, campo: CampoAip): boolean {
  if (campo === 'posicion') {
    return (
      Math.abs(a.lat - b.lat) <= TOLERANCIA_POSICION && Math.abs(a.lon - b.lon) <= TOLERANCIA_POSICION
    );
  }
  return valorComparacion(a, campo) === valorComparacion(b, campo);
}

// Valores AIP por defecto con la posición del propio stand (la posición no tiene valor neutro).
function aipPorDefecto(stand: DatosAip): DatosAip {
  return { ...valoresAipPorDefecto(), lat: stand.lat, lon: stand.lon };
}

// Compara el AIP nuevo con los stands actuales y el último AIP guardado.
// - Modificados: campos AIP de un stand existente que difieren del AIP nuevo.
//   Sin conflicto si el valor actual coincide con el AIP anterior (o con el valor por
//   defecto del AIP cuando no hay AIP anterior). Si el usuario lo editó, es conflicto.
// - Altas: en el AIP nuevo y no existían (tampoco en el AIP anterior).
// - Omitidos: estaban en el AIP anterior y no en el estado (eliminados en la app): no se re-añaden.
// - Bajas: venían del AIP (origen 'aip' o 'mixto') y ya no están en el AIP nuevo.
export function calcularRevisionAip(
  icao: string,
  actuales: readonly Stand[],
  aipNuevo: readonly StandAIP[],
  aipPrevio: readonly StandAIP[] | null,
  noDescifrables: readonly IncompatibilidadNoDescifrable[] = [],
  maxAcftAjustes: readonly AjusteMaxAcft[] = [],
  incongruencias: readonly IncongruenciaImportacion[] = [],
): RevisionAip {
  const actualesPorClave = new Map(actuales.map((stand) => [claveDesignador(stand.designador), stand]));
  const previosPorClave = new Map((aipPrevio ?? []).map((aip) => [claveDesignador(aip.designador), aip]));
  const nuevosPorClave = new Map(aipNuevo.map((aip) => [claveDesignador(aip.designador), aip]));

  const altas: StandAIP[] = [];
  let omitidos = 0;
  for (const [clave, aip] of nuevosPorClave) {
    if (actualesPorClave.has(clave)) continue;
    if (previosPorClave.has(clave)) omitidos += 1;
    else altas.push(aip);
  }

  const bajas = actuales
    .filter((stand) => stand.origen !== 'grplugin' && !nuevosPorClave.has(claveDesignador(stand.designador)))
    .map((stand) => ({ id: stand.id, designador: stand.designador }));

  const modificados: StandModificadoAip[] = [];
  for (const stand of actuales) {
    const nuevo = nuevosPorClave.get(claveDesignador(stand.designador));
    if (nuevo === undefined) continue;
    const previo = previosPorClave.get(claveDesignador(stand.designador)) ?? null;
    const defecto = aipPorDefecto(stand);
    const cambios: StandModificadoAip['cambios'] = [];
    for (const campo of CAMPOS_AIP) {
      // Con AIP anterior solo se listan campos que el AIP ha cambiado: si el AIP
      // mantiene el valor, una diferencia es una edición del usuario y no se toca.
      if (previo !== null && iguales(previo, nuevo, campo)) continue;
      if (iguales(stand, nuevo, campo)) continue;
      // Un stand que solo venía de GRPlugin no tiene ediciones de usuario que
      // proteger: el AIP prevalece y la casilla llega marcada.
      const sinAip = stand.aipOriginal === undefined;
      let conflicto: boolean;
      if (sinAip) {
        conflicto = false;
      } else if (campo === 'posicion') {
        // Sin AIP anterior no hay forma de saber si la posición actual es la del AIP.
        conflicto = previo === null ? true : !iguales(stand, previo, campo);
      } else {
        conflicto = previo === null ? !iguales(stand, defecto, campo) : !iguales(stand, previo, campo);
      }
      cambios.push({
        campo,
        etiqueta: ETIQUETA_CAMPO_AIP[campo],
        actual: valorCampoAip(stand, campo),
        nuevo: valorCampoAip(nuevo, campo),
        conflicto,
      });
    }
    if (cambios.length > 0) modificados.push({ id: stand.id, designador: stand.designador, cambios });
  }

  return {
    icao,
    standsAip: aipNuevo.length,
    standsActuales: actuales.length,
    modificados,
    altas,
    bajas,
    omitidos,
    noDescifrables: noDescifrables.map((entrada) => ({ ...entrada })),
    maxAcftAjustes: maxAcftAjustes.map((entrada) => ({ ...entrada })),
    incongruencias: incongruencias.map((entrada) => ({ ...entrada })),
  };
}

// Número total de cambios detectados (campos + altas + bajas).
export function contarCambios(revision: RevisionAip): number {
  const campos = revision.modificados.reduce((suma, stand) => suma + stand.cambios.length, 0);
  return campos + revision.altas.length + revision.bajas.length;
}

export function hayCambios(revision: RevisionAip): boolean {
  return contarCambios(revision) > 0;
}

// Resumen ligero de una revisión (para la comprobación masiva del AIP).
export function resumirRevisionAip(revision: RevisionAip): ResumenCambiosAip {
  return {
    modificados: revision.modificados.length,
    campos: revision.modificados.reduce((suma, stand) => suma + stand.cambios.length, 0),
    altas: revision.altas.length,
    bajas: revision.bajas.length,
    omitidos: revision.omitidos,
    noDescifrables: revision.noDescifrables.length,
    maxAcftAjustes: revision.maxAcftAjustes.length,
  };
}

function aplicarCampoAip(destino: Stand, origen: StandAIP, campo: CampoAip): void {
  switch (campo) {
    case 'rampa':
      destino.rampa = origen.rampa;
      return;
    case 'maxAcft':
      destino.maxAcft = origen.maxAcft;
      return;
    case 'salida':
      destino.salida = origen.salida;
      return;
    case 'incompatibilidades':
      destino.incompatibilidades = [...origen.incompatibilidades];
      return;
    case 'posicion':
      destino.lat = origen.lat;
      destino.lon = origen.lon;
      return;
  }
}

export interface ResultadoAplicacionRevision {
  stands: Stand[];
  aplicados: number;
  altas: number;
  bajas: number;
  detalle: Array<{ designador: string; campo: CampoAip; anterior: string; nuevo: string }>;
  designadoresAltas: string[];
  designadoresBajas: string[];
}

// Aplica los cambios marcados. Los campos no marcados conservan su valor actual.
// aipOriginal de cada stand presente en el AIP pasa a ser el AIP nuevo.
export function aplicarSeleccionRevisionAip(
  actuales: readonly Stand[],
  aipNuevo: readonly StandAIP[],
  seleccion: SeleccionRevisionAip,
  generarId: () => string,
  db: AircraftDatabase | null = null,
): ResultadoAplicacionRevision {
  const nuevosPorClave = new Map(aipNuevo.map((aip) => [claveDesignador(aip.designador), aip]));
  const camposPorId = new Map(seleccion.campos.map((entrada) => [entrada.id, entrada.campos]));
  const bajasIds = new Set(seleccion.bajas);
  const altasClaves = new Set(seleccion.altas.map((designador) => claveDesignador(designador)));

  const resultado: Stand[] = [];
  const presentes = new Set<string>();
  const detalle: ResultadoAplicacionRevision['detalle'] = [];
  const designadoresBajas: string[] = [];
  let aplicados = 0;

  for (const stand of actuales) {
    const clave = claveDesignador(stand.designador);
    presentes.add(clave);
    const aip = nuevosPorClave.get(clave);

    if (aip === undefined) {
      // Solo se borran bajas marcadas que de verdad no estén en el AIP; los stands
      // que solo vienen de GRPlugin nunca son bajas.
      if (bajasIds.has(stand.id) && stand.origen !== 'grplugin') {
        designadoresBajas.push(stand.designador);
      } else {
        resultado.push(stand);
      }
      continue;
    }

    const actualizado: Stand = {
      ...stand,
      incompatibilidades: [...stand.incompatibilidades],
      aipOriginal: copiarStandAIP(aip),
    };
    let tocado = false;
    for (const campo of CAMPOS_AIP) {
      if (!(camposPorId.get(stand.id) ?? []).includes(campo)) continue;
      if (iguales(stand, aip, campo)) continue;
      aplicarCampoAip(actualizado, aip, campo);
      detalle.push({
        designador: stand.designador,
        campo,
        anterior: valorCampoAip(stand, campo),
        nuevo: valorCampoAip(aip, campo),
      });
      aplicados += 1;
      tocado = true;
    }
    if (tocado && actualizado.origen === 'grplugin') actualizado.origen = 'mixto';
    resultado.push(actualizado);
  }

  const designadoresAltas: string[] = [];
  for (const aip of aipNuevo) {
    const clave = claveDesignador(aip.designador);
    if (!altasClaves.has(clave) || presentes.has(clave)) continue;
    presentes.add(clave);
    resultado.push(crearStandDesdeAip(aip, generarId, db));
    designadoresAltas.push(aip.designador);
  }

  return {
    stands: resultado,
    aplicados,
    altas: designadoresAltas.length,
    bajas: designadoresBajas.length,
    detalle,
    designadoresAltas,
    designadoresBajas,
  };
}
