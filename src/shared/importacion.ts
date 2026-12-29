// Cambios e incongruencias al importar AIP o GRPlugin. Cuando el AIP y el
// GRPlugin no coinciden en un dato del mismo stand, prevalece el AIP.
import type { AircraftDatabase } from './aircraft-db';
import { dimensionesAipDeStandAip, ETIQUETA_DIMENSION, type CampoDimension } from './aircraft-db';
import type {
  CambioStandImportacion,
  IncongruenciaImportacion,
  Stand,
  StandAIP,
  StandGRPlugin,
} from './types';

const TOLERANCIA_POSICION = 1e-5;
const TOLERANCIA_MEDIDA = 1e-6;

function claveDesignador(designador: string): string {
  return designador.trim().toUpperCase();
}

function formatearMedida(valor: number): string {
  const redondeado = Math.round(valor * 100) / 100;
  return `${String(Object.is(redondeado, -0) ? 0 : redondeado)} m`;
}

function formatearPosicion(lat: number, lon: number): string {
  return `${lat.toFixed(6)}, ${lon.toFixed(6)}`;
}

function formatearLista(valores: readonly string[]): string {
  return valores.length === 0 ? '—' : valores.join(', ');
}

// Campos de un stand que se comparan para el listado de cambios, con su etiqueta.
const CAMPOS_IMPORTACION: ReadonlyArray<readonly [keyof Stand, string]> = [
  ['designador', 'Designador'],
  ['rampa', 'Rampa'],
  ['maxAcft', 'Máx. aeronave'],
  ['salida', 'Salida'],
  ['lat', 'Latitud'],
  ['lon', 'Longitud'],
  ['radio', 'Radio'],
  ['incompatibilidades', 'Incompatibilidades'],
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

// Etiquetas de los campos cuyo valor cambia entre dos estados de un stand.
export function camposCambiadosStand(anterior: Stand, nuevo: Stand): string[] {
  const cambios: string[] = [];
  for (const [campo, etiqueta] of CAMPOS_IMPORTACION) {
    if (JSON.stringify(anterior[campo] ?? null) !== JSON.stringify(nuevo[campo] ?? null)) {
      cambios.push(etiqueta);
    }
  }
  return cambios;
}

// Diferencias entre el AIP y el GRPlugin para el mismo stand. El AIP prevalece.
export function compararAipConGrPlugin(
  aip: StandAIP,
  gr: StandGRPlugin,
  db: AircraftDatabase | null,
): IncongruenciaImportacion[] {
  const resultado: IncongruenciaImportacion[] = [];
  if (
    Math.abs(aip.lat - gr.lat) > TOLERANCIA_POSICION ||
    Math.abs(aip.lon - gr.lon) > TOLERANCIA_POSICION
  ) {
    resultado.push({
      designador: aip.designador,
      campo: 'Posición',
      aip: formatearPosicion(aip.lat, aip.lon),
      grplugin: formatearPosicion(gr.lat, gr.lon),
      nota: 'Prevalece el AIP.',
    });
  }

  const incompatAip = aip.incompatibilidades.map((valor) => valor.trim().toUpperCase());
  const incompatGr = gr.incompatibilidades.map((valor) => valor.trim().toUpperCase());
  if (
    incompatAip.length > 0 &&
    incompatGr.length > 0 &&
    JSON.stringify([...incompatAip].sort()) !== JSON.stringify([...incompatGr].sort())
  ) {
    resultado.push({
      designador: aip.designador,
      campo: 'Incompatibilidades',
      aip: formatearLista(aip.incompatibilidades),
      grplugin: formatearLista(gr.incompatibilidades),
      nota: 'Prevalece el AIP.',
    });
  }

  const dimensionesAip = dimensionesAipDeStandAip(aip, db);
  const camposDimension: readonly CampoDimension[] = ['wingspanMax', 'lengthMax', 'heightMax'];
  for (const campo of camposDimension) {
    const valorAip = dimensionesAip[campo];
    const valorGr = gr[campo];
    if (valorAip === null || valorGr === null) continue;
    if (Math.abs(valorAip - valorGr) <= TOLERANCIA_MEDIDA) continue;
    resultado.push({
      designador: aip.designador,
      campo: ETIQUETA_DIMENSION[campo],
      aip: formatearMedida(valorAip),
      grplugin: formatearMedida(valorGr),
      nota: 'Prevalece el AIP.',
    });
  }
  return resultado;
}

// Incongruencias al importar un AIP en un aeropuerto con datos guardados que
// ya tienen GRPlugin: diferencias de posición, incompatibilidades o medidas y
// stands que solo existen en el GRPlugin (se conservan).
export function incongruenciasAlImportarAip(
  actuales: readonly Stand[],
  aipNuevo: readonly StandAIP[],
  db: AircraftDatabase | null,
): IncongruenciaImportacion[] {
  const aipPorClave = new Map(aipNuevo.map((aip) => [claveDesignador(aip.designador), aip]));
  const resultado: IncongruenciaImportacion[] = [];
  for (const stand of actuales) {
    const gr = stand.grpluginOriginal;
    if (gr === undefined) continue;
    const aip = aipPorClave.get(claveDesignador(stand.designador));
    if (aip === undefined) {
      resultado.push({
        designador: stand.designador,
        campo: 'Solo GRPlugin',
        aip: '—',
        grplugin: stand.designador,
        nota: 'No está en el AIP; se conserva.',
      });
      continue;
    }
    resultado.push(...compararAipConGrPlugin(aip, gr, db));
  }
  return resultado;
}

// Cambio de un stand en el listado de importación de GRPlugin.
export function cambioStand(
  designador: string,
  tipo: CambioStandImportacion['tipo'],
  campos: string[] = [],
): CambioStandImportacion {
  return { designador, tipo, campos };
}
