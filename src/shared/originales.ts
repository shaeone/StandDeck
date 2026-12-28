// Comparación y restauración de los valores originales del AIP y del GRPlugin
// frente al estado editado de un stand.
import type { CamposGrPlugin, Stand } from './types';
import { ETIQUETA_SALIDA, ETIQUETA_SCHENGEN } from './defaults';

export type FuenteOriginal = 'aip' | 'grplugin';

export type CampoOriginal =
  | 'designador'
  | 'rampa'
  | 'maxAcft'
  | 'salida'
  | 'lat'
  | 'lon'
  | 'incompatibilidades'
  | keyof CamposGrPlugin
  | 'radio';

export interface DiferenciaOriginal {
  fuente: FuenteOriginal;
  campo: CampoOriginal;
  etiqueta: string;
  original: string;
  actual: string;
}

interface DefinicionCampo {
  campo: CampoOriginal;
  etiqueta: string;
  fuentes: readonly FuenteOriginal[];
}

const CAMPOS_GRPLUGIN: ReadonlyArray<[keyof CamposGrPlugin, string]> = [
  ['use', 'USE'],
  ['wtc', 'WTC'],
  ['notWtc', 'NOTWTC'],
  ['callsign', 'CALLSIGN'],
  ['notCallsign', 'NOTCALLSIGN'],
  ['schengen', 'Schengen'],
  ['atyp', 'ATYP'],
  ['notAtyp', 'NOTATYP'],
  ['engineType', 'ENGINETYPE'],
  ['notEngineType', 'NOTENGINETYPE'],
  ['priority', 'PRIORITY'],
  ['wingspanMin', 'WINGSPAN mínimo'],
  ['wingspanMax', 'WINGSPAN máximo'],
  ['lengthMin', 'LENGTH mínimo'],
  ['lengthMax', 'LENGTH máximo'],
  ['heightMin', 'HEIGHT mínimo'],
  ['heightMax', 'HEIGHT máximo'],
  ['mtowMin', 'MTOW mínimo'],
  ['mtowMax', 'MTOW máximo'],
  ['codeMin', 'CODE mínimo'],
  ['codeMax', 'CODE máximo'],
  ['adep', 'ADEP'],
  ['notAdep', 'NOTADEP'],
  ['via', 'VIA'],
  ['notVia', 'NOTVIA'],
  ['remarks', 'REMARKS'],
  ['notRemarks', 'NOTREMARKS'],
  ['manual', 'MANUAL'],
  ['area', 'AREA'],
  ['heading', 'HEADING'],
  ['coord', 'COORD'],
  ['blocks', 'BLOCKS con umbral'],
  ['limits', 'LIMITS'],
];

const DEFINICIONES: readonly DefinicionCampo[] = [
  { campo: 'designador', etiqueta: 'Designador', fuentes: ['aip'] },
  { campo: 'rampa', etiqueta: 'Rampa', fuentes: ['aip'] },
  { campo: 'maxAcft', etiqueta: 'Máx. aeronave', fuentes: ['aip'] },
  { campo: 'salida', etiqueta: 'Salida', fuentes: ['aip'] },
  { campo: 'lat', etiqueta: 'Latitud', fuentes: ['aip', 'grplugin'] },
  { campo: 'lon', etiqueta: 'Longitud', fuentes: ['aip', 'grplugin'] },
  {
    campo: 'incompatibilidades',
    etiqueta: 'Incompatibilidades',
    fuentes: ['aip', 'grplugin'],
  },
  { campo: 'radio', etiqueta: 'Radio', fuentes: ['grplugin'] },
  ...CAMPOS_GRPLUGIN.map(([campo, etiqueta]): DefinicionCampo => ({
    campo,
    etiqueta,
    fuentes: ['grplugin'],
  })),
];

export function tieneOriginal(stand: Stand, fuente: FuenteOriginal): boolean {
  return fuente === 'aip' ? stand.aipOriginal !== undefined : stand.grpluginOriginal !== undefined;
}

// En stands mixtos (AIP + GRPlugin), las incompatibilidades originales se
// restauran solo desde el AIP: las del GRPlugin son el mismo campo y borrarían
// las del AIP cuando el fichero no traía BLOCKS sin umbral.
function campoDisponible(
  stand: Stand,
  fuente: FuenteOriginal,
  campo: CampoOriginal,
): boolean {
  if (!tieneOriginal(stand, fuente)) return false;
  if (
    fuente === 'grplugin' &&
    stand.aipOriginal !== undefined &&
    (campo === 'incompatibilidades' || campo === 'lat' || campo === 'lon')
  ) {
    return false;
  }
  return true;
}

function valorActual(stand: Stand, campo: CampoOriginal): unknown {
  return stand[campo];
}

function valorOriginal(stand: Stand, fuente: FuenteOriginal, campo: CampoOriginal): unknown {
  if (fuente === 'aip') {
    const original = stand.aipOriginal;
    if (original === undefined) return undefined;
    return (original as unknown as Record<string, unknown>)[campo];
  }
  const original = stand.grpluginOriginal;
  if (original === undefined) return undefined;
  return (original as unknown as Record<string, unknown>)[campo];
}

function iguales(a: unknown, b: unknown): boolean {
  return JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
}

function formatearCoordenadas(valor: unknown): string {
  if (!Array.isArray(valor)) return '—';
  const puntos = valor as Array<{ lat: number; lon: number }>;
  if (puntos.length === 0) return '—';
  return puntos.map((punto) => `${punto.lat.toFixed(5)}, ${punto.lon.toFixed(5)}`).join(' · ');
}

export function formatearValorOriginal(campo: CampoOriginal, valor: unknown): string {
  if (valor === null || valor === undefined) return '—';
  if (campo === 'salida' && typeof valor === 'string') {
    return ETIQUETA_SALIDA[valor as keyof typeof ETIQUETA_SALIDA] ?? valor;
  }
  if (campo === 'schengen' && typeof valor === 'string') {
    return ETIQUETA_SCHENGEN[valor as keyof typeof ETIQUETA_SCHENGEN] ?? valor;
  }
  if (campo === 'heading' && typeof valor === 'object') {
    const heading = valor as { grados: number; tolerancia: number };
    return `${heading.grados}° ± ${heading.tolerancia}°`;
  }
  if (campo === 'coord') return formatearCoordenadas(valor);
  if (campo === 'blocks' || campo === 'limits') {
    if (!Array.isArray(valor) || valor.length === 0) return '—';
    return valor
      .map((entrada) => {
        const registro = entrada as { stands?: string[]; wingspan?: string; length?: number | null };
        const partes = [`${(registro.stands ?? []).join(',')}`, registro.wingspan ?? ''];
        if (registro.length !== null && registro.length !== undefined) partes.push(String(registro.length));
        return partes.join(' · ');
      })
      .join(' | ');
  }
  if (campo === 'remarks' || campo === 'notRemarks') {
    if (!Array.isArray(valor) || valor.length === 0) return '—';
    return (valor as string[][]).map((linea) => linea.join(':')).join(' | ');
  }
  if (Array.isArray(valor)) return valor.length === 0 ? '—' : valor.join(', ');
  if (typeof valor === 'boolean') return valor ? 'Sí' : 'No';
  if (typeof valor === 'string') return valor === '' ? '—' : valor;
  return String(valor);
}

// Lista de campos en los que el estado actual difiere del original de una fuente.
// Si el stand no guarda esa fuente, no devuelve diferencias de esa fuente.
export function diferenciasOriginales(stand: Stand): DiferenciaOriginal[] {
  const diferencias: DiferenciaOriginal[] = [];
  for (const fuente of ['aip', 'grplugin'] as const) {
    const original = fuente === 'aip' ? stand.aipOriginal : stand.grpluginOriginal;
    if (original === undefined) continue;
    for (const definicion of DEFINICIONES) {
      if (!definicion.fuentes.includes(fuente)) continue;
      if (!campoDisponible(stand, fuente, definicion.campo)) continue;
      const valorViejo = valorOriginal(stand, fuente, definicion.campo);
      const valorNuevo = valorActual(stand, definicion.campo);
      if (iguales(valorViejo, valorNuevo)) continue;
      diferencias.push({
        fuente,
        campo: definicion.campo,
        etiqueta: definicion.etiqueta,
        original: formatearValorOriginal(definicion.campo, valorViejo),
        actual: formatearValorOriginal(definicion.campo, valorNuevo),
      });
    }
  }
  return diferencias;
}

// Devuelve una copia del stand con los campos indicados restaurados desde su
// original (AIP o GRPlugin). Sin campos, restaura todos los de esa fuente.
export function restaurarCamposOriginales(
  stand: Stand,
  fuente: FuenteOriginal,
  campos?: readonly CampoOriginal[],
): Stand {
  const resultado = structuredClone(stand);
  const original =
    fuente === 'aip' ? (stand.aipOriginal as unknown as Record<string, unknown> | undefined) : (stand.grpluginOriginal as unknown as Record<string, unknown> | undefined);
  if (original === undefined) return resultado;
  const definiciones = DEFINICIONES.filter(
    (definicion) =>
      definicion.fuentes.includes(fuente) &&
      campoDisponible(stand, fuente, definicion.campo) &&
      (campos === undefined || campos.includes(definicion.campo)) &&
      Object.prototype.hasOwnProperty.call(original, definicion.campo),
  );
  for (const definicion of definiciones) {
    (resultado as unknown as Record<string, unknown>)[definicion.campo] = structuredClone(
      original[definicion.campo],
    );
  }
  return resultado;
}

export interface ResultadoRestauracionOriginales {
  stands: Stand[];
  modificados: number;
  cambios: number;
  errores: string[];
}

// Restaura los campos originales (de las fuentes indicadas) en los stands
// seleccionados. Si la restauración deja designadores duplicados, no cambia nada
// y devuelve los errores.
export function restaurarOriginalesEnStands(
  stands: readonly Stand[],
  ids: ReadonlySet<string>,
  fuentes: readonly FuenteOriginal[],
): ResultadoRestauracionOriginales {
  if (fuentes.length === 0) return { stands: stands.map((stand) => structuredClone(stand)), modificados: 0, cambios: 0, errores: [] };
  const resultado: Stand[] = [];
  const modificadosIds = new Set<string>();
  let modificados = 0;
  let cambios = 0;
  for (const stand of stands) {
    if (!ids.has(stand.id)) {
      resultado.push(structuredClone(stand));
      continue;
    }
    let restaurado = structuredClone(stand);
    let cambiosStand = 0;
    for (const fuente of fuentes) {
      if (!tieneOriginal(stand, fuente)) continue;
      for (const definicion of DEFINICIONES) {
        if (!definicion.fuentes.includes(fuente)) continue;
        if (!campoDisponible(stand, fuente, definicion.campo)) continue;
        if (!Object.prototype.hasOwnProperty.call(
          fuente === 'aip' ? (stand.aipOriginal ?? {}) : (stand.grpluginOriginal ?? {}),
          definicion.campo,
        )) {
          continue;
        }
        const antes = valorActual(restaurado, definicion.campo);
        const original = valorOriginal(stand, fuente, definicion.campo);
        if (iguales(antes, original)) continue;
        (restaurado as unknown as Record<string, unknown>)[definicion.campo] = structuredClone(original);
        cambiosStand += 1;
      }
    }
    if (cambiosStand > 0) {
      modificados += 1;
      cambios += cambiosStand;
      modificadosIds.add(stand.id);
    }
    resultado.push(restaurado);
  }

  // Si la restauración deja designadores duplicados, no se aplica nada.
  const porDesignador = new Map<string, Stand[]>();
  for (const stand of resultado) {
    const clave = stand.designador.trim().toUpperCase();
    const lista = porDesignador.get(clave);
    if (lista === undefined) porDesignador.set(clave, [stand]);
    else lista.push(stand);
  }
  const errores: string[] = [];
  for (const [clave, lista] of porDesignador) {
    if (lista.length > 1 && lista.some((stand) => modificadosIds.has(stand.id))) {
      errores.push(`El designador ${clave} quedaría duplicado; no se restaura nada.`);
    }
  }
  if (errores.length > 0) {
    return { stands: stands.map((stand) => structuredClone(stand)), modificados: 0, cambios: 0, errores };
  }
  return { stands: resultado, modificados, cambios, errores: [] };
}
