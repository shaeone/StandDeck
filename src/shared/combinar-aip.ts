// Unión de los resultados del parser de varios documentos del AIP (p. ej. las
// dos cartas PDC de LEMD) en un único conjunto de stands para compararlo con
// lo que ya hay cargado en la aplicación.
import type { AjusteMaxAcft, AvisoParseo, IncompatibilidadNoDescifrable, StandAIP } from './types';
import { copiarStandAIP } from './fusion';
import { claveStand } from './emparejamiento';

export interface EntradaAipParseada {
  nombre: string;
  stands: readonly StandAIP[];
  avisos: readonly AvisoParseo[];
  noDescifrables?: readonly IncompatibilidadNoDescifrable[];
  maxAcftAjustes?: readonly AjusteMaxAcft[];
}

export interface ResultadoCombinacionAip {
  stands: StandAIP[];
  avisos: AvisoParseo[];
  noDescifrables: IncompatibilidadNoDescifrable[];
  maxAcftAjustes: AjusteMaxAcft[];
}

// Une los stands de todos los documentos en orden. Si un designador aparece en
// más de un documento con la misma rampa (o sin rampa), se conserva el primero
// y se añade un aviso; la misma designación en rampas distintas son stands
// distintos. Cuando hay varios documentos, los avisos de cada uno se marcan con
// su nombre.
export function combinarResultadosAip(entradas: readonly EntradaAipParseada[]): ResultadoCombinacionAip {
  const stands: StandAIP[] = [];
  const avisos: AvisoParseo[] = [];
  const noDescifrables: IncompatibilidadNoDescifrable[] = [];
  const maxAcftAjustes: AjusteMaxAcft[] = [];
  const variosDocumentos = entradas.length > 1;
  const origenPorClave = new Map<string, string>();

  for (const entrada of entradas) {
    for (const entradaNoDescifrable of entrada.noDescifrables ?? []) {
      noDescifrables.push({ ...entradaNoDescifrable });
    }
    for (const ajuste of entrada.maxAcftAjustes ?? []) {
      maxAcftAjustes.push({ ...ajuste });
    }
    for (const aviso of entrada.avisos) {
      avisos.push(
        variosDocumentos ? { ...aviso, mensaje: `[${entrada.nombre}] ${aviso.mensaje}` } : { ...aviso },
      );
    }
    for (const stand of entrada.stands) {
      const clave = claveStand(stand.designador, stand.rampa);
      const origenPrevio = origenPorClave.get(clave);
      if (origenPrevio !== undefined) {
        const rampa = stand.rampa.trim();
        avisos.push({
          mensaje:
            `Designador duplicado "${stand.designador}"${rampa === '' ? '' : ` (rampa ${rampa})`} en ${entrada.nombre} ` +
            `(ya estaba en ${origenPrevio}); se conserva el primero`,
        });
        continue;
      }
      origenPorClave.set(clave, entrada.nombre);
      stands.push(copiarStandAIP(stand));
    }
  }

  return { stands, avisos, noDescifrables, maxAcftAjustes };
}
