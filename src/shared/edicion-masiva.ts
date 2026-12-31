// Edición masiva (Fase 4): aplica cambios de campos comunes a varios stands a la vez.
// Módulo puro: no toca disco ni interfaz; la app lo usa antes de guardar.
import type { Heading, RestriccionSchengen, Salida, Stand } from './types';
import {
  normalizarMaxAcft,
  recalcularCodigoMaximoAlCambiarMaxAcft,
  type AircraftDatabase,
} from './aircraft-db';
import {
  CATEGORIAS_WTC,
  CODIGOS_OACI,
  PRIORIDAD_MAXIMA,
  PRIORIDAD_MINIMA,
  RESTRICCIONES_SCHENGEN,
  SALIDAS,
  TIPOS_MOTOR,
  USOS,
} from './defaults';
import { normalizarListaDesignadores } from './designadores';

// Campos que se pueden cambiar en modo masivo. Los nombres son los del modelo
// actual (schengen, notAdep, wingspanMax, lengthMax, codeMin, codeMax...).
export const CAMPOS_EDICION_MASIVA = [
  'use',
  'wtc',
  'notWtc',
  'engineType',
  'notEngineType',
  'callsign',
  'notCallsign',
  'schengen',
  'atyp',
  'notAtyp',
  'priority',
  'wingspanMin',
  'wingspanMax',
  'lengthMin',
  'lengthMax',
  'heightMin',
  'heightMax',
  'mtowMin',
  'mtowMax',
  'codeMin',
  'codeMax',
  'adep',
  'notAdep',
  'via',
  'notVia',
  'remarks',
  'notRemarks',
  'manual',
  'area',
  'heading',
  'radio',
  'salida',
  'maxAcft',
  'rampa',
  'incompatibilidades',
] as const;

export type CampoEdicionMasiva = (typeof CAMPOS_EDICION_MASIVA)[number];

// Cambios a aplicar. Solo se modifican los campos presentes (distintos de undefined).
// En los límites numéricos (min/max), null quita ese límite.
export interface CambiosMasivos {
  use?: string;
  wtc?: string;
  notWtc?: string;
  callsign?: string[];
  notCallsign?: string[];
  schengen?: RestriccionSchengen;
  atyp?: string[];
  notAtyp?: string[];
  engineType?: string;
  notEngineType?: string;
  priority?: number;
  wingspanMin?: number | null;
  wingspanMax?: number | null;
  lengthMin?: number | null;
  lengthMax?: number | null;
  heightMin?: number | null;
  heightMax?: number | null;
  mtowMin?: number | null;
  mtowMax?: number | null;
  codeMin?: string;
  codeMax?: string;
  adep?: string[];
  notAdep?: string[];
  via?: string[];
  notVia?: string[];
  remarks?: string[][];
  notRemarks?: string[][];
  manual?: boolean;
  area?: boolean;
  heading?: Heading | null;
  radio?: number;
  salida?: Salida;
  maxAcft?: string;
  rampa?: string;
  incompatibilidades?: string[];
}

export interface ResultadoEdicionMasiva {
  stands: Stand[];
  modificados: number;
  errores: string[];
}

type CambiosNormalizados = CambiosMasivos;

const LIMITE_MAXIMO_METROS = 999.9;
const LIMITE_MAXIMO_MTOW = 10_000_000;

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

function revisarLineas(
  nombre: string,
  lineas: readonly string[][],
  errores: string[],
): string[][] {
  const limpias: string[][] = [];
  for (const linea of lineas) {
    if (linea.length === 0) {
      errores.push(`${nombre}: hay una línea sin textos.`);
      continue;
    }
    const textos: string[] = [];
    let valida = true;
    for (const valor of linea) {
      const texto = valor.trim();
      if (texto === '' || texto.includes(':')) {
        errores.push(`${nombre}: "${valor}" no es un texto válido (vacío o con ":").`);
        valida = false;
      } else {
        textos.push(texto);
      }
    }
    if (valida) limpias.push(textos);
  }
  return limpias;
}

function numeroEnRango(valor: number | null | undefined, maximo: number): boolean {
  return typeof valor === 'number' && Number.isFinite(valor) && valor >= 0 && valor <= maximo;
}

type CampoNumerico =
  | 'wingspanMin'
  | 'wingspanMax'
  | 'lengthMin'
  | 'lengthMax'
  | 'heightMin'
  | 'heightMax'
  | 'mtowMin'
  | 'mtowMax';

function normalizarNumero(
  cambios: CambiosMasivos,
  campo: CampoNumerico,
  etiqueta: string,
  maximo: number,
  unidad: string,
  normalizado: CambiosNormalizados,
  errores: string[],
): boolean {
  const valor = cambios[campo];
  if (valor === undefined) return false;
  if (valor !== null && !numeroEnRango(valor, maximo)) {
    errores.push(`${etiqueta} debe estar entre 0 y ${maximo} ${unidad}.`);
  } else {
    (normalizado as unknown as Record<string, unknown>)[campo] = valor;
  }
  return true;
}

function normalizarCambios(
  cambios: CambiosMasivos,
  errores: string[],
  conocidos: ReadonlySet<string>,
  db: AircraftDatabase | null,
): CambiosNormalizados {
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

  if (cambios.notWtc !== undefined) {
    hayAlgunCampo = true;
    const notWtc = normalizarLetras(cambios.notWtc);
    const raras = letrasNoPermitidas(notWtc, CATEGORIAS_WTC);
    if (raras.length > 0) {
      errores.push(
        `NOTWTC solo admite las letras ${CATEGORIAS_WTC.join(', ')} (encontrado "${notWtc}").`,
      );
    } else {
      normalizado.notWtc = notWtc;
    }
  }

  if (cambios.engineType !== undefined) {
    hayAlgunCampo = true;
    const engineType = normalizarLetras(cambios.engineType);
    const raras = letrasNoPermitidas(engineType, TIPOS_MOTOR);
    if (raras.length > 0) {
      errores.push(
        `ENGINETYPE solo admite las letras ${TIPOS_MOTOR.join(', ')} (encontrado "${engineType}").`,
      );
    } else {
      normalizado.engineType = engineType;
    }
  }

  if (cambios.notEngineType !== undefined) {
    hayAlgunCampo = true;
    const notEngineType = normalizarLetras(cambios.notEngineType);
    const raras = letrasNoPermitidas(notEngineType, TIPOS_MOTOR);
    if (raras.length > 0) {
      errores.push(
        `NOTENGINETYPE solo admite las letras ${TIPOS_MOTOR.join(', ')} (encontrado "${notEngineType}").`,
      );
    } else {
      normalizado.notEngineType = notEngineType;
    }
  }

  if (cambios.callsign !== undefined) {
    hayAlgunCampo = true;
    normalizado.callsign = revisarLista('CALLSIGN', cambios.callsign, errores);
  }

  if (cambios.notCallsign !== undefined) {
    hayAlgunCampo = true;
    normalizado.notCallsign = revisarLista('NOTCALLSIGN', cambios.notCallsign, errores);
  }

  if (cambios.schengen !== undefined) {
    hayAlgunCampo = true;
    if (!(RESTRICCIONES_SCHENGEN as readonly string[]).includes(cambios.schengen)) {
      errores.push('La restricción Schengen no es válida.');
    } else {
      normalizado.schengen = cambios.schengen;
    }
  }

  if (cambios.atyp !== undefined) {
    hayAlgunCampo = true;
    normalizado.atyp = revisarLista('ATYP', cambios.atyp, errores);
  }

  if (cambios.notAtyp !== undefined) {
    hayAlgunCampo = true;
    normalizado.notAtyp = revisarLista('NOTATYP', cambios.notAtyp, errores);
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

  if (normalizarNumero(cambios, 'wingspanMin', 'WINGSPAN mínimo', LIMITE_MAXIMO_METROS, 'metros', normalizado, errores)) {
    hayAlgunCampo = true;
  }
  if (normalizarNumero(cambios, 'wingspanMax', 'WINGSPAN máximo', LIMITE_MAXIMO_METROS, 'metros', normalizado, errores)) {
    hayAlgunCampo = true;
  }
  if (normalizarNumero(cambios, 'lengthMin', 'LENGTH mínimo', LIMITE_MAXIMO_METROS, 'metros', normalizado, errores)) {
    hayAlgunCampo = true;
  }
  if (normalizarNumero(cambios, 'lengthMax', 'LENGTH máximo', LIMITE_MAXIMO_METROS, 'metros', normalizado, errores)) {
    hayAlgunCampo = true;
  }
  if (normalizarNumero(cambios, 'heightMin', 'HEIGHT mínimo', LIMITE_MAXIMO_METROS, 'metros', normalizado, errores)) {
    hayAlgunCampo = true;
  }
  if (normalizarNumero(cambios, 'heightMax', 'HEIGHT máximo', LIMITE_MAXIMO_METROS, 'metros', normalizado, errores)) {
    hayAlgunCampo = true;
  }
  if (normalizarNumero(cambios, 'mtowMin', 'MTOW mínimo', LIMITE_MAXIMO_MTOW, 'kg', normalizado, errores)) {
    hayAlgunCampo = true;
  }
  if (normalizarNumero(cambios, 'mtowMax', 'MTOW máximo', LIMITE_MAXIMO_MTOW, 'kg', normalizado, errores)) {
    hayAlgunCampo = true;
  }

  if (cambios.codeMin !== undefined) {
    hayAlgunCampo = true;
    const codeMin = cambios.codeMin.trim().toUpperCase();
    if (codeMin !== '' && !(CODIGOS_OACI as readonly string[]).includes(codeMin)) {
      errores.push(`CODE mínimo: "${codeMin}" no es válido (A-F).`);
    } else {
      normalizado.codeMin = codeMin;
    }
  }

  if (cambios.codeMax !== undefined) {
    hayAlgunCampo = true;
    const codeMax = cambios.codeMax.trim().toUpperCase();
    if (codeMax !== '' && !(CODIGOS_OACI as readonly string[]).includes(codeMax)) {
      errores.push(`CODE máximo: "${codeMax}" no es válido (A-F).`);
    } else {
      normalizado.codeMax = codeMax;
    }
  }

  if (cambios.adep !== undefined) {
    hayAlgunCampo = true;
    normalizado.adep = revisarLista('ADEP', cambios.adep, errores);
  }

  if (cambios.notAdep !== undefined) {
    hayAlgunCampo = true;
    normalizado.notAdep = revisarLista('NOTADEP', cambios.notAdep, errores);
  }

  if (cambios.via !== undefined) {
    hayAlgunCampo = true;
    normalizado.via = revisarLista('VIA', cambios.via, errores);
  }

  if (cambios.notVia !== undefined) {
    hayAlgunCampo = true;
    normalizado.notVia = revisarLista('NOTVIA', cambios.notVia, errores);
  }

  if (cambios.remarks !== undefined) {
    hayAlgunCampo = true;
    normalizado.remarks = revisarLineas('REMARKS', cambios.remarks, errores);
  }

  if (cambios.notRemarks !== undefined) {
    hayAlgunCampo = true;
    normalizado.notRemarks = revisarLineas('NOTREMARKS', cambios.notRemarks, errores);
  }

  if (cambios.manual !== undefined) {
    hayAlgunCampo = true;
    normalizado.manual = cambios.manual;
  }

  if (cambios.area !== undefined) {
    hayAlgunCampo = true;
    normalizado.area = cambios.area;
  }

  if (cambios.heading !== undefined) {
    hayAlgunCampo = true;
    if (cambios.heading === null) {
      normalizado.heading = null;
    } else {
      const { grados, tolerancia } = cambios.heading;
      let valido = true;
      if (!Number.isFinite(grados) || grados < 0 || grados > 360) {
        errores.push('HEADING: el rumbo debe estar entre 0 y 360 grados.');
        valido = false;
      }
      if (!Number.isFinite(tolerancia) || tolerancia < 0 || tolerancia > 180) {
        errores.push('HEADING: la tolerancia debe estar entre 0 y 180 grados.');
        valido = false;
      }
      if (valido) normalizado.heading = { grados, tolerancia };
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
    const normalizadoMaxAcft = normalizarMaxAcft(cambios.maxAcft, db);
    if (cambios.maxAcft.trim() !== '' && normalizadoMaxAcft.valor === '') {
      errores.push(
        `Máx. aeronave: «${cambios.maxAcft.trim()}» no válido. Escribe un código ICAO de la base de aeronaves o una medida en metros.`,
      );
    } else {
      normalizado.maxAcft = normalizadoMaxAcft.valor;
    }
  }

  if (cambios.rampa !== undefined) {
    hayAlgunCampo = true;
    normalizado.rampa = cambios.rampa.trim();
  }

  if (cambios.incompatibilidades !== undefined) {
    hayAlgunCampo = true;
    const normalizada = normalizarListaDesignadores(cambios.incompatibilidades, conocidos);
    normalizado.incompatibilidades = revisarLista('Incompatibilidades', normalizada, errores);
  }

  if (!hayAlgunCampo) errores.push('Marca al menos un campo para aplicar.');
  return normalizado;
}

const PARES_RANGO: ReadonlyArray<
  [string, 'wingspanMin' | 'lengthMin' | 'heightMin' | 'mtowMin', 'wingspanMax' | 'lengthMax' | 'heightMax' | 'mtowMax']
> = [
  ['WINGSPAN', 'wingspanMin', 'wingspanMax'],
  ['LENGTH', 'lengthMin', 'lengthMax'],
  ['HEIGHT', 'heightMin', 'heightMax'],
  ['MTOW', 'mtowMin', 'mtowMax'],
];

// CODE máximo que tendrá el stand tras aplicar los cambios masivos: el elegido
// a mano o el deducido del nuevo MAX ACFT según su envergadura.
function codeMaximoTrasCambios(
  stand: Stand,
  cambios: CambiosNormalizados,
  db: AircraftDatabase | null,
): string {
  if (cambios.codeMax !== undefined) return cambios.codeMax;
  if (cambios.maxAcft === undefined) return stand.codeMax;
  const conMax = { ...stand, maxAcft: cambios.maxAcft };
  return recalcularCodigoMaximoAlCambiarMaxAcft(stand, conMax, db).codeMax;
}

// Comprueba la coherencia de mínimos, máximos y CODE con los valores existentes
// de cada stand seleccionado y con los cambios aplicados a la vez.
function revisarRangos(
  stands: readonly Stand[],
  ids: ReadonlySet<string>,
  cambios: CambiosNormalizados,
  errores: string[],
  db: AircraftDatabase | null,
): void {
  if (cambios.codeMin !== undefined || cambios.codeMax !== undefined || cambios.maxAcft !== undefined) {
    const codigos = CODIGOS_OACI as readonly string[];
    for (const stand of stands) {
      if (!ids.has(stand.id)) continue;
      const codeMin = cambios.codeMin !== undefined ? cambios.codeMin : stand.codeMin;
      const codeMax = codeMaximoTrasCambios(stand, cambios, db);
      if (codeMin !== '' && codeMax === '') {
        errores.push(
          `Stand ${stand.designador}: CODE: si indicas un código mínimo, indica también el máximo.`,
        );
      } else if (
        codeMin !== '' &&
        codeMax !== '' &&
        codigos.includes(codeMin) &&
        codigos.includes(codeMax) &&
        codigos.indexOf(codeMin) > codigos.indexOf(codeMax)
      ) {
        errores.push(
          `Stand ${stand.designador}: CODE: el código mínimo (${codeMin}) no puede ser mayor que el máximo (${codeMax}).`,
        );
      }
    }
  }

  for (const [etiqueta, campoMin, campoMax] of PARES_RANGO) {
    const minCambio = cambios[campoMin];
    const maxCambio = cambios[campoMax];
    if (minCambio === undefined && maxCambio === undefined) continue;
    for (const stand of stands) {
      if (!ids.has(stand.id)) continue;
      const minimo = minCambio !== undefined ? minCambio : stand[campoMin];
      const maximo = maxCambio !== undefined ? maxCambio : stand[campoMax];
      if (minimo !== null && maximo === null) {
        if (maxCambio === null && minCambio === undefined) {
          errores.push(
            `Stand ${stand.designador}: no se puede quitar ${etiqueta} máximo porque tiene un mínimo de ${minimo}.`,
          );
        } else {
          errores.push(
            `Stand ${stand.designador}: ${etiqueta} mínimo (${minimo}) requiere un máximo.`,
          );
        }
      } else if (minimo !== null && maximo !== null && minimo > maximo) {
        if (minCambio !== undefined) {
          errores.push(
            `Stand ${stand.designador}: ${etiqueta} mínimo (${minimo}) no puede ser mayor que su máximo (${maximo}).`,
          );
        } else {
          errores.push(
            `Stand ${stand.designador}: ${etiqueta} máximo (${maximo}) no puede ser menor que su mínimo (${minimo}).`,
          );
        }
      }
    }
  }
}

function aplicarCampos(stand: Stand, cambios: CambiosNormalizados): Stand {
  const actualizado: Stand = { ...stand };
  if (cambios.use !== undefined) actualizado.use = cambios.use;
  if (cambios.wtc !== undefined) actualizado.wtc = cambios.wtc;
  if (cambios.notWtc !== undefined) actualizado.notWtc = cambios.notWtc;
  if (cambios.engineType !== undefined) actualizado.engineType = cambios.engineType;
  if (cambios.notEngineType !== undefined) actualizado.notEngineType = cambios.notEngineType;
  if (cambios.callsign !== undefined) actualizado.callsign = [...cambios.callsign];
  if (cambios.notCallsign !== undefined) actualizado.notCallsign = [...cambios.notCallsign];
  if (cambios.schengen !== undefined) actualizado.schengen = cambios.schengen;
  if (cambios.atyp !== undefined) actualizado.atyp = [...cambios.atyp];
  if (cambios.notAtyp !== undefined) actualizado.notAtyp = [...cambios.notAtyp];
  if (cambios.priority !== undefined) actualizado.priority = cambios.priority;
  if (cambios.wingspanMin !== undefined) actualizado.wingspanMin = cambios.wingspanMin;
  if (cambios.wingspanMax !== undefined) actualizado.wingspanMax = cambios.wingspanMax;
  if (cambios.lengthMin !== undefined) actualizado.lengthMin = cambios.lengthMin;
  if (cambios.lengthMax !== undefined) actualizado.lengthMax = cambios.lengthMax;
  if (cambios.heightMin !== undefined) actualizado.heightMin = cambios.heightMin;
  if (cambios.heightMax !== undefined) actualizado.heightMax = cambios.heightMax;
  if (cambios.mtowMin !== undefined) actualizado.mtowMin = cambios.mtowMin;
  if (cambios.mtowMax !== undefined) actualizado.mtowMax = cambios.mtowMax;
  if (cambios.codeMin !== undefined) actualizado.codeMin = cambios.codeMin;
  if (cambios.codeMax !== undefined) actualizado.codeMax = cambios.codeMax;
  if (cambios.adep !== undefined) actualizado.adep = [...cambios.adep];
  if (cambios.notAdep !== undefined) actualizado.notAdep = [...cambios.notAdep];
  if (cambios.via !== undefined) actualizado.via = [...cambios.via];
  if (cambios.notVia !== undefined) actualizado.notVia = [...cambios.notVia];
  if (cambios.remarks !== undefined) {
    actualizado.remarks = cambios.remarks.map((linea) => [...linea]);
  }
  if (cambios.notRemarks !== undefined) {
    actualizado.notRemarks = cambios.notRemarks.map((linea) => [...linea]);
  }
  if (cambios.manual !== undefined) actualizado.manual = cambios.manual;
  if (cambios.area !== undefined) actualizado.area = cambios.area;
  if (cambios.heading !== undefined) {
    actualizado.heading = cambios.heading === null ? null : { ...cambios.heading };
  }
  if (cambios.radio !== undefined) actualizado.radio = cambios.radio;
  if (cambios.salida !== undefined) actualizado.salida = cambios.salida;
  if (cambios.maxAcft !== undefined) actualizado.maxAcft = cambios.maxAcft;
  if (cambios.rampa !== undefined) actualizado.rampa = cambios.rampa;
  if (cambios.incompatibilidades !== undefined) {
    actualizado.incompatibilidades = [...cambios.incompatibilidades];
  }
  return actualizado;
}

export function aplicarEdicionMasiva(
  stands: readonly Stand[],
  ids: ReadonlySet<string>,
  cambios: CambiosMasivos,
  db: AircraftDatabase | null = null,
): ResultadoEdicionMasiva {
  const errores: string[] = [];
  const conocidos = new Set(stands.map((stand) => stand.designador.trim().toUpperCase()));
  const normalizados = normalizarCambios(cambios, errores, conocidos, db);
  if (ids.size === 0) errores.push('No hay stands seleccionados.');
  if (errores.length === 0) revisarRangos(stands, ids, normalizados, errores, db);
  if (errores.length > 0) return { stands: [...stands], modificados: 0, errores };

  let modificados = 0;
  const resultado = stands.map((stand) => {
    if (!ids.has(stand.id)) return stand;
    let actualizado = aplicarCampos(stand, normalizados);
    if (normalizados.maxAcft !== undefined && normalizados.codeMax === undefined) {
      actualizado = recalcularCodigoMaximoAlCambiarMaxAcft(stand, actualizado, db);
    }
    const cambio = CAMPOS_EDICION_MASIVA.some(
      (campo) => JSON.stringify(stand[campo]) !== JSON.stringify(actualizado[campo]),
    );
    if (!cambio) return stand;
    modificados += 1;
    return actualizado;
  });

  return { stands: resultado, modificados, errores: [] };
}
