// Corrección de bloqueos no recíprocos: si un stand bloquea a otro y el otro no
// lo bloquea a él, se añade en el otro sentido el bloqueo que falta. Funciones
// puras y reutilizables.
import type { Bloqueo, Stand } from './types';
import { designadoresIncompatibles } from './grplugin';

export type TipoBloqueoReciproco = 'incompatibilidad' | 'bloqueo';

export interface CorreccionBloqueoReciproco {
  standId: string; // stand que recibe el bloqueo que falta (B)
  designador: string; // designador de B
  bloqueaA: string; // designador del stand al que B pasa a bloquear (A)
  tipo: TipoBloqueoReciproco;
}

export interface ResultadoCorreccionBloqueos {
  // Copia con las correcciones; los stands sin cambios se reutilizan.
  stands: Stand[];
  correcciones: CorreccionBloqueoReciproco[];
}

type Referencia =
  | { tipo: 'incompatibilidad' }
  | { tipo: 'bloqueo'; bloqueo: Bloqueo };

function clave(designador: string): string {
  return designador.trim().toUpperCase();
}

// Busca cómo bloquea un stand a otro: por incompatibilidad o por BLOCKS con umbral.
// Un BLOCKS sin envergadura se trata como incompatibilidad para no copiar un
// umbral vacío.
function referenciaQueBloquea(stand: Stand, claveObjetivo: string): Referencia | null {
  if (stand.incompatibilidades.some((designador) => clave(designador) === claveObjetivo)) {
    return { tipo: 'incompatibilidad' };
  }
  for (const bloqueo of stand.blocks) {
    if (bloqueo.stands.some((designador) => clave(designador) === claveObjetivo)) {
      if (bloqueo.wingspan.trim() === '') return { tipo: 'incompatibilidad' };
      return { tipo: 'bloqueo', bloqueo };
    }
  }
  return null;
}

// Añade en el otro sentido el bloqueo que falta en cada pareja no recíproca.
// Si A bloquea a B por incompatibilidad, B recibe a A como incompatibilidad; si
// A bloquea a B con un BLOCKS condicional, B recibe un BLOCKS con el mismo umbral.
export function corregirBloqueosNoReciprocos(
  stands: readonly Stand[],
): ResultadoCorreccionBloqueos {
  const porClave = new Map<string, Stand>();
  for (const stand of stands) {
    const claveStand = clave(stand.designador);
    if (!porClave.has(claveStand)) porClave.set(claveStand, stand);
  }

  // Referencias de bloqueo originales de cada stand, por clave de designador.
  const referencias = new Map<string, Set<string>>();
  for (const stand of stands) {
    const conjunto = new Set<string>();
    for (const designador of designadoresIncompatibles(stand)) {
      const claveReferencia = clave(designador);
      if (claveReferencia !== '') conjunto.add(claveReferencia);
    }
    referencias.set(stand.id, conjunto);
  }

  const copias = new Map<string, Stand>();
  const copiaDe = (stand: Stand): Stand => {
    let copia = copias.get(stand.id);
    if (copia === undefined) {
      copia = {
        ...stand,
        incompatibilidades: [...stand.incompatibilidades],
        blocks: stand.blocks.map((bloqueo) => ({
          ...bloqueo,
          stands: [...bloqueo.stands],
        })),
      };
      copias.set(stand.id, copia);
    }
    return copia;
  };

  const correcciones: CorreccionBloqueoReciproco[] = [];
  const paresCorregidos = new Set<string>();

  for (const stand of stands) {
    const claveA = clave(stand.designador);
    if (claveA === '') continue;
    const referenciasA = referencias.get(stand.id);
    if (referenciasA === undefined) continue;
    for (const claveB of referenciasA) {
      if (claveB === claveA) continue;
      const otro = porClave.get(claveB);
      if (otro === undefined) continue;
      if (referencias.get(otro.id)?.has(claveA) ?? false) continue;
      // Evita añadir dos veces la misma referencia (designadores duplicados).
      const par = `${otro.id}\u0000${claveA}`;
      if (paresCorregidos.has(par)) continue;
      const origen = referenciaQueBloquea(stand, claveB);
      if (origen === null) continue;
      const copia = copiaDe(otro);
      if (origen.tipo === 'incompatibilidad') {
        if (!copia.incompatibilidades.some((designador) => clave(designador) === claveA)) {
          copia.incompatibilidades.push(stand.designador.trim());
        }
        correcciones.push({
          standId: otro.id,
          designador: otro.designador,
          bloqueaA: stand.designador,
          tipo: 'incompatibilidad',
        });
      } else {
        copia.blocks.push({
          stands: [stand.designador.trim()],
          wingspan: origen.bloqueo.wingspan,
          length: origen.bloqueo.length,
        });
        correcciones.push({
          standId: otro.id,
          designador: otro.designador,
          bloqueaA: stand.designador,
          tipo: 'bloqueo',
        });
      }
      paresCorregidos.add(par);
    }
  }

  return {
    stands: stands.map((stand) => copias.get(stand.id) ?? stand),
    correcciones,
  };
}
