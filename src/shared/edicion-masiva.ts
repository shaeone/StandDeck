// Edición masiva (Fase 4): aplica cambios de campos comunes a varios stands a la vez.
// Módulo puro: no toca disco ni interfaz; la app lo usa antes de guardar.
import type { RestriccionSchengen, Salida, Stand } from './types';
import {
  CATEGORIAS_WTC,
  PRIORIDAD_MAXIMA,
  PRIORIDAD_MINIMA,
  RESTRICCIONES_SCHENGEN,
  SALIDAS,
  USOS,
} from './defaults';

// Campos que se pueden cambiar en modo masivo. Los nombres son los del modelo
// actual (schengen, notAdep, wingspanMax, lengthMax).
export const CAMPOS_EDICION_MASIVA = [
  'use',
  'wtc',
  'callsign',
  'schengen',
  'notAdep',
  'priority',
  'wingspanMax',
  'lengthMax',
  'radio',
  'salida',
  'maxAcft',
] as const;

export type CampoEdicionMasiva = (typeof CAMPOS_EDICION_MASIVA)[number];

// Cambios a aplicar. Solo se modifican los campos presentes (distintos de undefined).
// En wingspanMax y lengthMax, null quita el límite.
export interface CambiosMasivos {
  use?: string;
  wtc?: string;
  callsign?: string[];
  schengen?: RestriccionSchengen;
  notAdep?: string[];
  priority?: number;
  wingspanMax?: number | null;
  lengthMax?: number | null;
  radio?: number;
  salida?: Salida;
  maxAcft?: string;
}

export interface ResultadoEdicionMasiva {
  stands: Stand[];
  modificados: number;
  errores: string[];
}

type CambiosNormalizados = Omit<CambiosMasivos, 'wingspanMax' | 'lengthMax'> & {
  wingspanMax?: number | null;
  lengthMax?: number | null;
};

const LIMITE_MAXIMO_METROS = 999.9;

function normalizarLetras(texto: string): string {
  return texto.replace(/[,\s]+/g, '').toUpperCase();
}

function letrasNoPermitidas(valor: string, permitidas: readonly string[]): string[] {
  const raras = new Set<string>();
  for (const letra of valor) {
    if (!permitidas.includes(letra)) raras.add(letra);
  }
  return [...raras];
}

function revisarLista(
  nombre: string,
  valores: readonly string[],
  errores: string[],
): string[] {
  const limpios: string[] = [];
  for (const valor of valores) {
    const texto = valor.trim();
    if (texto === '') {
      errores.push(`${nombre}: no puede haber elementos vacíos.`);
      continue;
    }
    if (texto.includes(',') || texto.includes(':')) {
      errores.push(`${nombre}: "${texto}" no puede contener "," ni ":".`);
      continue;
    }
    limpios.push(texto);
  }
  return limpios;
}

function numeroEnRango(valor: number | null | undefined, maximo: number): boolean {
  return typeof valor === 'number' && Number.isFinite(valor) && valor >= 0 && valor <= maximo;
}

function normalizarCambios(cambios: CambiosMasivos, errores: string[]): CambiosNormalizados {
  const normalizado: CambiosNormalizados = {};
  let hayAlgunCampo = false;

  if (cambios.use !== undefined) {
    hayAlgunCampo = true;
    const use = normalizarLetras(cambios.use);
    const raras = letrasNoPermitidas(use, USOS);
    if (raras.length > 0) {
      errores.push(`USE solo admite las letras ${USOS.join(', ')} (encontrado "${use}").`);
    } else {
      normalizado.use = use;
    }
  }

  if (cambios.wtc !== undefined) {
    hayAlgunCampo = true;
    const wtc = normalizarLetras(cambios.wtc);
    const raras = letrasNoPermitidas(wtc, CATEGORIAS_WTC);
    if (raras.length > 0) {
      errores.push(`WTC solo admite las letras ${CATEGORIAS_WTC.join(', ')} (encontrado "${wtc}").`);
    } else {
      normalizado.wtc = wtc;
    }
  }

  if (cambios.callsign !== undefined) {
    hayAlgunCampo = true;
    normalizado.callsign = revisarLista('CALLSIGN', cambios.callsign, errores);
  }

  if (cambios.schengen !== undefined) {
    hayAlgunCampo = true;
    if (!(RESTRICCIONES_SCHENGEN as readonly string[]).includes(cambios.schengen)) {
      errores.push('La restricción Schengen no es válida.');
    } else {
      normalizado.schengen = cambios.schengen;
    }
  }

  if (cambios.notAdep !== undefined) {
    hayAlgunCampo = true;
    normalizado.notAdep = revisarLista('NOTADEP', cambios.notAdep, errores);
  }

  if (cambios.priority !== undefined) {
    hayAlgunCampo = true;
    if (
      !Number.isInteger(cambios.priority) ||
      cambios.priority < PRIORIDAD_MINIMA ||
      cambios.priority > PRIORIDAD_MAXIMA
    ) {
      errores.push(`PRIORITY debe ser un entero entre ${PRIORIDAD_MINIMA} y ${PRIORIDAD_MAXIMA}.`);
    } else {
      normalizado.priority = cambios.priority;
    }
  }

  if (cambios.wingspanMax !== undefined) {
    hayAlgunCampo = true;
    if (cambios.wingspanMax !== null && !numeroEnRango(cambios.wingspanMax, LIMITE_MAXIMO_METROS)) {
      errores.push(`WINGSPAN máximo debe estar entre 0 y ${LIMITE_MAXIMO_METROS} metros.`);
    } else {
      normalizado.wingspanMax = cambios.wingspanMax;
    }
  }

  if (cambios.lengthMax !== undefined) {
    hayAlgunCampo = true;
    if (cambios.lengthMax !== null && !numeroEnRango(cambios.lengthMax, LIMITE_MAXIMO_METROS)) {
      errores.push(`LENGTH máximo debe estar entre 0 y ${LIMITE_MAXIMO_METROS} metros.`);
    } else {
      normalizado.lengthMax = cambios.lengthMax;
    }
  }

  if (cambios.radio !== undefined) {
    hayAlgunCampo = true;
    if (!numeroEnRango(cambios.radio, LIMITE_MAXIMO_METROS)) {
      errores.push(`El radio debe estar entre 0 y ${LIMITE_MAXIMO_METROS} metros.`);
    } else {
      normalizado.radio = cambios.radio;
    }
  }

  if (cambios.salida !== undefined) {
    hayAlgunCampo = true;
    if (!(SALIDAS as readonly string[]).includes(cambios.salida)) {
      errores.push('La salida no es válida.');
    } else {
      normalizado.salida = cambios.salida;
    }
  }

  if (cambios.maxAcft !== undefined) {
    hayAlgunCampo = true;
    normalizado.maxAcft = cambios.maxAcft.trim();
  }

  if (!hayAlgunCampo) errores.push('Marca al menos un campo para aplicar.');
  return normalizado;
}

// Comprueba que los límites máximos no entren en conflicto con los mínimos
// existentes de cada stand seleccionado.
function revisarRangos(
  stands: readonly Stand[],
  ids: ReadonlySet<string>,
  cambios: CambiosNormalizados,
  errores: string[],
): void {
  for (const stand of stands) {
    if (!ids.has(stand.id)) continue;
    if (cambios.wingspanMax !== undefined) {
      if (cambios.wingspanMax === null && stand.wingspanMin !== null) {
        errores.push(
          `Stand ${stand.designador}: no se puede quitar WINGSPAN máximo porque tiene un mínimo de ${stand.wingspanMin}.`,
        );
      } else if (
        cambios.wingspanMax !== null &&
        stand.wingspanMin !== null &&
        stand.wingspanMin > cambios.wingspanMax
      ) {
        errores.push(
          `Stand ${stand.designador}: WINGSPAN máximo (${cambios.wingspanMax}) no puede ser menor que su mínimo (${stand.wingspanMin}).`,
        );
      }
    }
    if (cambios.lengthMax !== undefined) {
      if (cambios.lengthMax === null && stand.lengthMin !== null) {
        errores.push(
          `Stand ${stand.designador}: no se puede quitar LENGTH máximo porque tiene un mínimo de ${stand.lengthMin}.`,
        );
      } else if (
        cambios.lengthMax !== null &&
        stand.lengthMin !== null &&
        stand.lengthMin > cambios.lengthMax
      ) {
        errores.push(
          `Stand ${stand.designador}: LENGTH máximo (${cambios.lengthMax}) no puede ser menor que su mínimo (${stand.lengthMin}).`,
        );
      }
    }
  }
}

function aplicarCampos(stand: Stand, cambios: CambiosNormalizados): Stand {
  const actualizado: Stand = { ...stand };
  if (cambios.use !== undefined) actualizado.use = cambios.use;
  if (cambios.wtc !== undefined) actualizado.wtc = cambios.wtc;
  if (cambios.callsign !== undefined) actualizado.callsign = [...cambios.callsign];
  if (cambios.schengen !== undefined) actualizado.schengen = cambios.schengen;
  if (cambios.notAdep !== undefined) actualizado.notAdep = [...cambios.notAdep];
  if (cambios.priority !== undefined) actualizado.priority = cambios.priority;
  if (cambios.wingspanMax !== undefined) actualizado.wingspanMax = cambios.wingspanMax;
  if (cambios.lengthMax !== undefined) actualizado.lengthMax = cambios.lengthMax;
  if (cambios.radio !== undefined) actualizado.radio = cambios.radio;
  if (cambios.salida !== undefined) actualizado.salida = cambios.salida;
  if (cambios.maxAcft !== undefined) actualizado.maxAcft = cambios.maxAcft;
  return actualizado;
}

export function aplicarEdicionMasiva(
  stands: readonly Stand[],
  ids: ReadonlySet<string>,
  cambios: CambiosMasivos,
): ResultadoEdicionMasiva {
  const errores: string[] = [];
  const normalizados = normalizarCambios(cambios, errores);
  if (ids.size === 0) errores.push('No hay stands seleccionados.');
  if (errores.length === 0) revisarRangos(stands, ids, normalizados, errores);
  if (errores.length > 0) return { stands: [...stands], modificados: 0, errores };

  let modificados = 0;
  const resultado = stands.map((stand) => {
    if (!ids.has(stand.id)) return stand;
    const actualizado = aplicarCampos(stand, normalizados);
    const cambio = CAMPOS_EDICION_MASIVA.some(
      (campo) => JSON.stringify(stand[campo]) !== JSON.stringify(actualizado[campo]),
    );
    if (!cambio) return stand;
    modificados += 1;
    return actualizado;
  });

  return { stands: resultado, modificados, errores: [] };
}
