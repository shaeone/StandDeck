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
import { recalcularDerivadosAlCambiarMaxAcft, type AircraftDatabase } from './aircraft-db';
import { tieneCoordenadas } from './coords';
import { ETIQUETA_SALIDA, valoresAipPorDefecto } from './defaults';
import { claveDesignador, copiarStandAIP, crearStandDesdeAip } from './fusion';
import { claveStand, distanciaMetros, emparejarStands } from './emparejamiento';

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
// Distancia a partir de la cual un cambio de posición es un aviso desmarcado.
export const UMBRAL_AVISO_POSICION_M = 25;
const AVISO_POSICION_LEJANA = 'Posición a más de 25 m: verificar';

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
  if (campo === 'posicion') {
    if (!Number.isFinite(origen.lat) || !Number.isFinite(origen.lon)) return 'Sin coordenadas';
    return `${origen.lat.toFixed(6)}, ${origen.lon.toFixed(6)}`;
  }
  if (campo === 'salida') return ETIQUETA_SALIDA[origen.salida];
  return valorComparacion(origen, campo);
}

function iguales(a: DatosAip, b: DatosAip, campo: CampoAip): boolean {
  if (campo === 'posicion') {
    const aSin = !Number.isFinite(a.lat) || !Number.isFinite(a.lon);
    const bSin = !Number.isFinite(b.lat) || !Number.isFinite(b.lon);
    if (aSin || bSin) return aSin && bSin;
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
// - Modificados: todos los campos AIP de un stand existente que difieren del AIP
//   nuevo, aunque el AIP no los haya cambiado (ediciones manuales o automáticas
//   anteriores). Sin conflicto si el valor actual coincide con el AIP anterior (o
//   con el valor por defecto del AIP cuando no hay AIP anterior). Si no coincide,
//   es conflicto y la casilla llega desmarcada para poder aceptar o rechazar.
// - Altas: están en el AIP nuevo y no en el estado. Si ya existieron antes
//   (eliminados en la app), se marcan en altasPreviamenteEliminadas para
//   ofrecerlos de nuevo sin marcar por defecto.
// - Bajas: venían del AIP (origen 'aip' o 'mixto') y ya no están en el AIP nuevo.
export function calcularRevisionAip(
  icao: string,
  actuales: readonly Stand[],
  aipNuevo: readonly StandAIP[],
  aipPrevio: readonly StandAIP[] | null,
  noDescifrables: readonly IncompatibilidadNoDescifrable[] = [],
  maxAcftAjustes: readonly AjusteMaxAcft[] = [],
  incongruencias: readonly IncongruenciaImportacion[] = [],
  eliminadosPreviamente: ReadonlySet<string> = new Set(),
): RevisionAip {
  // Emparejamiento por designador y rampa: la rampa especificada distingue
  // parking con el mismo designador. Si falta la rampa (p. ej. GRPlugin), se
  // elige la posición más cercana para no tocar el parking equivocado.
  const paresActualNuevo = emparejarStands(actuales, aipNuevo);
  const previos = aipPrevio ?? [];
  const paresPrevioNuevo = emparejarStands(previos, aipNuevo);
  const previoPorNuevo = new Map<number, StandAIP>();
  paresPrevioNuevo.forEach((indiceNuevo, indicePrevio) => {
    if (indiceNuevo === -1) return;
    const previo = previos[indicePrevio];
    if (previo !== undefined) previoPorNuevo.set(indiceNuevo, previo);
  });
  const nuevosEmparejados = new Set<number>();
  paresActualNuevo.forEach((indiceNuevo) => {
    if (indiceNuevo !== -1) nuevosEmparejados.add(indiceNuevo);
  });

  const altas: StandAIP[] = [];
  const altasPreviamenteEliminadas: string[] = [];
  for (let indice = 0; indice < aipNuevo.length; indice += 1) {
    if (nuevosEmparejados.has(indice)) continue;
    const aip = aipNuevo[indice] as StandAIP;
    altas.push(aip);
    const clave = claveStand(aip.designador, aip.rampa);
    if (
      previoPorNuevo.has(indice) ||
      eliminadosPreviamente.has(claveDesignador(aip.designador)) ||
      eliminadosPreviamente.has(clave)
    ) {
      altasPreviamenteEliminadas.push(aip.designador);
    }
  }

  const bajas: Array<{ id: string; designador: string }> = [];
  actuales.forEach((stand, indice) => {
    if (paresActualNuevo[indice] === -1 && stand.origen !== 'grplugin') {
      bajas.push({ id: stand.id, designador: stand.designador });
    }
  });

  const modificados: StandModificadoAip[] = [];
  actuales.forEach((stand, indice) => {
    const indiceNuevo = paresActualNuevo[indice] ?? -1;
    if (indiceNuevo === -1) return;
    const nuevo = aipNuevo[indiceNuevo] as StandAIP;
    const previo = previoPorNuevo.get(indiceNuevo) ?? null;
    const defecto = aipPorDefecto(stand);
    const cambios: StandModificadoAip['cambios'] = [];
    for (const campo of CAMPOS_AIP) {
      // Un parking sin coordenadas en el AIP se lista siempre para poder
      // introducir su posición en la revisión. Si ya tenía coordenadas en la
      // app, se protege como conflicto y no se sobrescribe por defecto.
      if (campo === 'posicion' && !tieneCoordenadas(nuevo)) {
        cambios.push({
          campo,
          etiqueta: ETIQUETA_CAMPO_AIP[campo],
          actual: valorCampoAip(stand, campo),
          nuevo: valorCampoAip(nuevo, campo),
          conflicto: tieneCoordenadas(stand),
        });
        continue;
      }
      // Se listan todas las diferencias entre el valor actual y el AIP nuevo,
      // aunque el AIP no haya cambiado el campo respecto al AIP anterior.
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
      let aviso: string | undefined;
      if (
        campo === 'posicion' &&
        tieneCoordenadas(stand) &&
        tieneCoordenadas(nuevo) &&
        distanciaMetros(stand.lat, stand.lon, nuevo.lat, nuevo.lon) > UMBRAL_AVISO_POSICION_M
      ) {
        // Un cambio de posición grande puede ser otro parking con el mismo
        // designador: se avisa y la casilla llega desmarcada para verificarlo.
        conflicto = true;
        aviso = AVISO_POSICION_LEJANA;
      }
      const cambio: StandModificadoAip['cambios'][number] = {
        campo,
        etiqueta: ETIQUETA_CAMPO_AIP[campo],
        actual: valorCampoAip(stand, campo),
        nuevo: valorCampoAip(nuevo, campo),
        conflicto,
      };
      if (aviso !== undefined) cambio.aviso = aviso;
      cambios.push(cambio);
    }
    if (cambios.length > 0) {
      modificados.push({
        id: stand.id,
        designador: stand.designador,
        claveAip: claveStand(nuevo.designador, nuevo.rampa),
        cambios,
      });
    }
  });

  return {
    icao,
    standsAip: aipNuevo.length,
    standsActuales: actuales.length,
    modificados,
    altas,
    altasPreviamenteEliminadas,
    bajas,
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
    altasPreviamenteEliminadas: revision.altasPreviamenteEliminadas.length,
    bajas: revision.bajas.length,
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
  const pares = emparejarStands(actuales, aipNuevo);
  const aipEmparejados = new Set<number>();
  pares.forEach((indiceNuevo) => {
    if (indiceNuevo !== -1) aipEmparejados.add(indiceNuevo);
  });
  const camposPorId = new Map(seleccion.campos.map((entrada) => [entrada.id, entrada.campos]));
  const bajasIds = new Set(seleccion.bajas);
  const altasTokens = new Set(seleccion.altas.map((valor) => valor.trim().toUpperCase()));
  const clavesAltas = new Set(
    aipNuevo.map((aip) => claveStand(aip.designador, aip.rampa)),
  );
  const cuantasAltasPorDesignador = new Map<string, number>();
  aipNuevo.forEach((aip, indice) => {
    if (aipEmparejados.has(indice)) return;
    const clave = claveDesignador(aip.designador);
    cuantasAltasPorDesignador.set(clave, (cuantasAltasPorDesignador.get(clave) ?? 0) + 1);
  });
  // Acepta claves de alta (designador|rampa) y, por compatibilidad, un
  // designador suelto cuando identifica un único alta del AIP.
  const altaSeleccionada = (aip: StandAIP): boolean => {
    const clave = claveStand(aip.designador, aip.rampa);
    if (altasTokens.has(clave)) return true;
    const designador = claveDesignador(aip.designador);
    if (!altasTokens.has(designador)) return false;
    if (clavesAltas.has(designador)) return false;
    return (cuantasAltasPorDesignador.get(designador) ?? 0) === 1;
  };

  const resultado: Stand[] = [];
  const detalle: ResultadoAplicacionRevision['detalle'] = [];
  const designadoresBajas: string[] = [];
  let aplicados = 0;

  actuales.forEach((stand, indice) => {
    const indiceAip = pares[indice] ?? -1;
    const aip = indiceAip === -1 ? undefined : aipNuevo[indiceAip];

    if (aip === undefined) {
      // Solo se borran bajas marcadas que de verdad no estén en el AIP; los stands
      // que solo vienen de GRPlugin nunca son bajas.
      if (bajasIds.has(stand.id) && stand.origen !== 'grplugin') {
        designadoresBajas.push(stand.designador);
      } else {
        resultado.push(stand);
      }
      return;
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
    // Si el MAX ACFT cambia (valor del AIP o editado en la revisión), se
    // recalculan el CODE máximo y el radio con el nuevo valor.
    const conDerivados = recalcularDerivadosAlCambiarMaxAcft(stand, actualizado, db);
    if (tocado && conDerivados.origen === 'grplugin') conDerivados.origen = 'mixto';
    resultado.push(conDerivados);
  });

  const designadoresAltas: string[] = [];
  for (let indice = 0; indice < aipNuevo.length; indice += 1) {
    if (aipEmparejados.has(indice)) continue;
    const aip = aipNuevo[indice] as StandAIP;
    if (!altaSeleccionada(aip)) continue;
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
