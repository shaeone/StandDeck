// Revisión de salud de un aeropuerto: errores que impiden exportar y avisos
// útiles antes de exportar el GRPlugin. Funciones puras y reutilizables.
import type { Stand } from './types';
import {
  CATEGORIAS_WTC,
  CODIGOS_OACI,
  ENVERGADURA_MAXIMA_CODIGO,
  ENVERGADURA_MINIMA_CODIGO,
  ETIQUETA_SALIDA,
  PRIORIDAD_MAXIMA,
  PRIORIDAD_MINIMA,
  TIPOS_MOTOR,
} from './defaults';
import { designadoresIncompatibles } from './grplugin';
import { normalizarMaxAcft, type AircraftDatabase } from './aircraft-db';

export type SeveridadSalud = 'error' | 'aviso';

export type CodigoSalud =
  | 'designador-duplicado'
  | 'ubicacion-duplicada'
  | 'coordenadas'
  | 'radio'
  | 'prioridad'
  | 'rango-min-sin-max'
  | 'rango-min-mayor-max'
  | 'code-min-sin-max'
  | 'code-min-mayor-max'
  | 'aeronave-desconocida'
  | 'coord-pocos-vertices'
  | 'bloqueo-sin-stands'
  | 'bloqueo-sin-umbral'
  | 'bloqueo-inexistente'
  | 'bloqueo-propio'
  | 'bloqueo-no-reciproco'
  | 'limite-sin-stands'
  | 'limite-incompleto'
  | 'limite-inexistente'
  | 'limite-propio'
  | 'limite-contradictorio'
  | 'limite-mutuo'
  | 'incompatibilidad-inexistente'
  | 'incompatibilidad-propia'
  | 'conflicto-callsign'
  | 'conflicto-adep'
  | 'conflicto-atyp'
  | 'conflicto-via'
  | 'conflicto-wtc'
  | 'conflicto-motor'
  | 'salida';

export interface ProblemaSalud {
  severidad: SeveridadSalud;
  codigo: CodigoSalud;
  standId: string;
  designador: string;
  mensaje: string;
}

const ETIQUETA_RANGO: ReadonlyArray<[string, keyof Pick<Stand, 'wingspanMin' | 'wingspanMax' | 'lengthMin' | 'lengthMax' | 'heightMin' | 'heightMax' | 'mtowMin' | 'mtowMax'>, keyof Pick<Stand, 'wingspanMin' | 'wingspanMax' | 'lengthMin' | 'lengthMax' | 'heightMin' | 'heightMax' | 'mtowMin' | 'mtowMax'>]> = [
  ['WINGSPAN', 'wingspanMin', 'wingspanMax'],
  ['LENGTH', 'lengthMin', 'lengthMax'],
  ['HEIGHT', 'heightMin', 'heightMax'],
  ['MTOW', 'mtowMin', 'mtowMax'],
];

function cruzarListas(a: readonly string[], b: readonly string[]): string[] {
  const enB = new Set(b.map((valor) => valor.trim().toUpperCase()));
  const repetidos = new Set<string>();
  for (const valor of a) {
    const clave = valor.trim().toUpperCase();
    if (clave !== '' && enB.has(clave)) repetidos.add(clave);
  }
  return [...repetidos];
}

function cruzarLetras(a: string, b: string): string[] {
  const enB = new Set(b.toUpperCase().split(''));
  return [...new Set(a.toUpperCase().split(''))].filter((letra) => letra !== '' && enB.has(letra));
}

function letrasInvalidas(valor: string, permitidas: readonly string[]): string[] {
  return [...new Set(valor.toUpperCase().split(''))].filter(
    (letra) => letra !== '' && !permitidas.includes(letra),
  );
}

function referenciaDesconocida(designador: string, conocidos: ReadonlySet<string>): boolean {
  const clave = designador.trim().toUpperCase();
  return clave !== '' && !conocidos.has(clave);
}

// Envergadura en metros de un umbral o límite: número o letra de código A-F.
function envergaduraEnMetros(valor: string): number | null {
  const texto = valor.trim().toUpperCase();
  if (texto === '') return null;
  const porCodigo = ENVERGADURA_MAXIMA_CODIGO[texto];
  if (porCodigo !== undefined) return porCodigo;
  const numero = Number(texto.replace(',', '.'));
  return Number.isFinite(numero) ? numero : null;
}

// Envergadura mínima que exige un stand por sus propios límites (WINGSPAN mínimo
// y/o CODE mínimo). Devuelve null si no tiene mínimo.
function envergaduraMinimaStand(stand: Stand): number | null {
  const minimos: number[] = [];
  if (stand.wingspanMin !== null) minimos.push(stand.wingspanMin);
  const porCodigo = ENVERGADURA_MINIMA_CODIGO[stand.codeMin];
  if (porCodigo !== undefined) minimos.push(porCodigo);
  return minimos.length > 0 ? Math.max(...minimos) : null;
}

// Clave normalizada de un designador para comparar referencias entre stands.
function claveDesignadorSalud(designador: string): string {
  return designador.trim().toUpperCase();
}

// Devuelve los problemas del aeropuerto ordenados: primero los errores que
// bloquean la exportación y después los avisos, por designador.
export function analizarSalud(
  stands: readonly Stand[],
  db: AircraftDatabase | null = null,
): ProblemaSalud[] {
  const problemas: ProblemaSalud[] = [];
  const conocidos = new Set<string>();
  const cuantosDesignador = new Map<string, number>();
  for (const stand of stands) {
    const clave = stand.designador.trim().toUpperCase();
    conocidos.add(clave);
    cuantosDesignador.set(clave, (cuantosDesignador.get(clave) ?? 0) + 1);
  }

  const agregar = (
    severidad: SeveridadSalud,
    codigo: CodigoSalud,
    stand: Stand,
    mensaje: string,
  ): void => {
    problemas.push({
      severidad,
      codigo,
      standId: stand.id,
      designador: stand.designador,
      mensaje,
    });
  };

  const posiciones = new Map<string, Stand>();
  for (const stand of stands) {
    const claveDesignador = stand.designador.trim().toUpperCase();
    const totalDesignador = cuantosDesignador.get(claveDesignador) ?? 0;
    if (totalDesignador > 1) {
      const rampa = stand.rampa.trim();
      agregar(
        'error',
        'designador-duplicado',
        stand,
        `Stand duplicado: hay ${totalDesignador} stands con el designador "${stand.designador}"` +
          `${rampa === '' ? '' : ` (rampa ${rampa})`}; GRPlugin no admite designadores repetidos.`,
      );
    }

    const sinCoordenadas = !Number.isFinite(stand.lat) && !Number.isFinite(stand.lon);
    if (sinCoordenadas) {
      agregar('aviso', 'coordenadas', stand, 'Sin coordenadas: el stand no se muestra en el mapa.');
    } else if (!Number.isFinite(stand.lat) || stand.lat < -90 || stand.lat > 90 || !Number.isFinite(stand.lon) || stand.lon < -180 || stand.lon > 180) {
      agregar('error', 'coordenadas', stand, 'Latitud o longitud fuera de rango.');
    } else {
      const clavePosicion = `${stand.lat.toFixed(5)},${stand.lon.toFixed(5)}`;
      const anterior = posiciones.get(clavePosicion);
      if (anterior !== undefined) {
        agregar('aviso', 'ubicacion-duplicada', stand, `Misma posición que el stand ${anterior.designador}.`);
      } else {
        posiciones.set(clavePosicion, stand);
      }
    }

    if (stand.coord.length === 0) {
      if (!Number.isFinite(stand.radio) || stand.radio < 0 || stand.radio > 999.9) {
        agregar('error', 'radio', stand, 'El radio debe estar entre 0 y 999.9 metros.');
      }
    } else {
      let coordValida = true;
      stand.coord.forEach((punto) => {
        if (
          !Number.isFinite(punto.lat) || punto.lat < -90 || punto.lat > 90 ||
          !Number.isFinite(punto.lon) || punto.lon < -180 || punto.lon > 180
        ) {
          coordValida = false;
        }
      });
      if (!coordValida) {
        agregar('error', 'coordenadas', stand, 'Hay vértices COORD con coordenadas fuera de rango.');
      }
      if (stand.coord.length < 3) {
        agregar('aviso', 'coord-pocos-vertices', stand, `COORD tiene ${stand.coord.length} vértice(s); un polígono necesita al menos 3.`);
      }
    }

    if (!Number.isInteger(stand.priority) || stand.priority < PRIORIDAD_MINIMA || stand.priority > PRIORIDAD_MAXIMA) {
      agregar('error', 'prioridad', stand, `PRIORITY debe ser un entero entre ${PRIORIDAD_MINIMA} y ${PRIORIDAD_MAXIMA}.`);
    }

    for (const [nombre, claveMin, claveMax] of ETIQUETA_RANGO) {
      const minimo = stand[claveMin];
      const maximo = stand[claveMax];
      if (minimo !== null && maximo === null) {
        agregar('error', 'rango-min-sin-max', stand, `${nombre} tiene mínimo sin máximo; no se puede exportar.`);
      } else if (minimo !== null && maximo !== null && minimo > maximo) {
        agregar('error', 'rango-min-mayor-max', stand, `${nombre}: el mínimo (${minimo}) es mayor que el máximo (${maximo}).`);
      }
    }

    const codigos = CODIGOS_OACI as readonly string[];
    if (stand.codeMin !== '' && stand.codeMax === '') {
      agregar('error', 'code-min-sin-max', stand, 'CODE tiene mínimo sin máximo; no se puede exportar.');
    } else if (
      stand.codeMin !== '' &&
      stand.codeMax !== '' &&
      codigos.includes(stand.codeMin) &&
      codigos.includes(stand.codeMax) &&
      codigos.indexOf(stand.codeMin) > codigos.indexOf(stand.codeMax)
    ) {
      agregar('error', 'code-min-mayor-max', stand, `CODE: el mínimo (${stand.codeMin}) es mayor que el máximo (${stand.codeMax}).`);
    }

    // El código de aeronave de Máx. aeronave debe existir en la base de datos.
    // Sin base de datos cargada no se puede comprobar.
    if (db !== null && stand.maxAcft.trim() !== '') {
      const aeronave = normalizarMaxAcft(stand.maxAcft, db);
      if (aeronave.tipo === 'omitido') {
        agregar(
          'error',
          'aeronave-desconocida',
          stand,
          `Máx. aeronave: el código «${stand.maxAcft.trim()}» no existe en la base de datos de aeronaves.`,
        );
      }
    }

    if (stand.wtc !== '' && letrasInvalidas(stand.wtc, CATEGORIAS_WTC).length > 0) {
      agregar('aviso', 'conflicto-wtc', stand, `WTC contiene letras no válidas: "${stand.wtc}".`);
    }
    if (stand.notWtc !== '' && letrasInvalidas(stand.notWtc, CATEGORIAS_WTC).length > 0) {
      agregar('aviso', 'conflicto-wtc', stand, `NOTWTC contiene letras no válidas: "${stand.notWtc}".`);
    }
    if (stand.engineType !== '' && letrasInvalidas(stand.engineType, TIPOS_MOTOR).length > 0) {
      agregar('aviso', 'conflicto-motor', stand, `ENGINETYPE contiene letras no válidas: "${stand.engineType}".`);
    }
    if (stand.notEngineType !== '' && letrasInvalidas(stand.notEngineType, TIPOS_MOTOR).length > 0) {
      agregar('aviso', 'conflicto-motor', stand, `NOTENGINETYPE contiene letras no válidas: "${stand.notEngineType}".`);
    }

    const conflictosCallsign = cruzarListas(stand.callsign, stand.notCallsign);
    if (conflictosCallsign.length > 0) {
      agregar('aviso', 'conflicto-callsign', stand, `CALLSIGN y NOTCALLSIGN comparten: ${conflictosCallsign.join(', ')}.`);
    }
    const conflictosAdep = cruzarListas(stand.adep, stand.notAdep);
    if (conflictosAdep.length > 0) {
      agregar('aviso', 'conflicto-adep', stand, `ADEP y NOTADEP comparten: ${conflictosAdep.join(', ')}.`);
    }
    const conflictosAtyp = cruzarListas(stand.atyp, stand.notAtyp);
    if (conflictosAtyp.length > 0) {
      agregar('aviso', 'conflicto-atyp', stand, `ATYP y NOTATYP comparten: ${conflictosAtyp.join(', ')}.`);
    }
    const conflictosVia = cruzarListas(stand.via, stand.notVia);
    if (conflictosVia.length > 0) {
      agregar('aviso', 'conflicto-via', stand, `VIA y NOTVIA comparten: ${conflictosVia.join(', ')}.`);
    }
    const conflictosWtc = cruzarLetras(stand.wtc, stand.notWtc);
    if (conflictosWtc.length > 0) {
      agregar('aviso', 'conflicto-wtc', stand, `WTC y NOTWTC comparten: ${conflictosWtc.join(', ')}.`);
    }
    const conflictosMotor = cruzarLetras(stand.engineType, stand.notEngineType);
    if (conflictosMotor.length > 0) {
      agregar('aviso', 'conflicto-motor', stand, `ENGINETYPE y NOTENGINETYPE comparten: ${conflictosMotor.join(', ')}.`);
    }

    for (const designador of stand.incompatibilidades) {
      const clave = designador.trim().toUpperCase();
      if (clave === '') continue;
      if (clave === claveDesignador) {
        agregar('aviso', 'incompatibilidad-propia', stand, 'El stand se incluye en su propia lista de incompatibilidades.');
      } else if (referenciaDesconocida(designador, conocidos)) {
        agregar('aviso', 'incompatibilidad-inexistente', stand, `Incompatibilidad con stand inexistente: ${designador}.`);
      }
    }

    stand.blocks.forEach((bloqueo, indice) => {
      const numero = indice + 1;
      if (bloqueo.stands.length === 0) {
        agregar('error', 'bloqueo-sin-stands', stand, `BLOCKS ${numero} sin stands; no se puede exportar.`);
      }
      if (bloqueo.wingspan === '') {
        agregar(
          'error',
          'bloqueo-sin-umbral',
          stand,
          `BLOCKS ${numero} sin envergadura o código; no se puede exportar.`,
        );
      } else if (!codigos.includes(bloqueo.wingspan) && !/^\d+(?:\.\d+)?$/.test(bloqueo.wingspan)) {
        agregar('aviso', 'bloqueo-sin-umbral', stand, `BLOCKS ${numero}: umbral de envergadura no válido: "${bloqueo.wingspan}".`);
      }
      for (const designador of bloqueo.stands) {
        const clave = designador.trim().toUpperCase();
        if (clave === '') continue;
        if (clave === claveDesignador) {
          agregar('aviso', 'bloqueo-propio', stand, `BLOCKS ${numero}: el stand se incluye a sí mismo.`);
        } else if (referenciaDesconocida(designador, conocidos)) {
          agregar('aviso', 'bloqueo-inexistente', stand, `BLOCKS ${numero}: stand inexistente: ${designador}.`);
        }
      }
    });

    stand.limits.forEach((limite, indice) => {
      const numero = indice + 1;
      if (limite.stands.length === 0) {
        agregar('error', 'limite-sin-stands', stand, `LIMITS ${numero} sin stands; no se puede exportar.`);
      }
      if (limite.length !== null && limite.longitudLimitada === null) {
        agregar('error', 'limite-incompleto', stand, `LIMITS ${numero} tiene longitud sin longitud limitada; no se puede exportar.`);
      }
      if (limite.wingspan === '' || limite.limitado === '') {
        agregar('aviso', 'limite-incompleto', stand, `LIMITS ${numero}: falta la envergadura o el valor limitado.`);
      }
      for (const designador of limite.stands) {
        const clave = designador.trim().toUpperCase();
        if (clave === '') continue;
        if (clave === claveDesignador) {
          agregar('aviso', 'limite-propio', stand, `LIMITS ${numero}: el stand se incluye a sí mismo.`);
        } else if (referenciaDesconocida(designador, conocidos)) {
          agregar('aviso', 'limite-inexistente', stand, `LIMITS ${numero}: stand inexistente: ${designador}.`);
        }
      }
    });

    // La salida se muestra en la lista; si falta o es inválida no bloquea la exportación.
    if (!(stand.salida in ETIQUETA_SALIDA)) {
      agregar('aviso', 'salida', stand, 'La salida del stand no es válida.');
    }
  }

  // --- BLOCKS no recíprocos ---
  // Un stand A que bloquea a B (incompatibilidad o BLOCKS con umbral) debería estar
  // bloqueado también por B. Solo se avisa si B existe y no referencia a A de ninguna forma.
  const porClave = new Map<string, Stand>();
  const porId = new Map<string, Stand>();
  for (const stand of stands) {
    porId.set(stand.id, stand);
    const clave = claveDesignadorSalud(stand.designador);
    if (!porClave.has(clave)) porClave.set(clave, stand);
  }
  const referenciasBloqueo = new Map<string, Set<string>>();
  for (const stand of stands) {
    const referencias = new Set<string>();
    for (const designador of designadoresIncompatibles(stand)) {
      const clave = claveDesignadorSalud(designador);
      if (clave !== '') referencias.add(clave);
    }
    referenciasBloqueo.set(stand.id, referencias);
  }
  for (const stand of stands) {
    const claveA = claveDesignadorSalud(stand.designador);
    const referenciasA = referenciasBloqueo.get(stand.id);
    if (referenciasA === undefined) continue;
    for (const claveB of referenciasA) {
      if (claveB === claveA) continue;
      const otro = porClave.get(claveB);
      if (otro === undefined) continue; // ya avisado como referencia inexistente
      const referenciasB = referenciasBloqueo.get(otro.id);
      if (referenciasB === undefined || referenciasB.has(claveA)) continue;
      agregar(
        'aviso',
        'bloqueo-no-reciproco',
        stand,
        `BLOCKS no recíproco: ${stand.designador} bloquea a ${otro.designador}, pero ${otro.designador} no bloquea a ${stand.designador}.`,
      );
    }
  }

  // --- LIMITS contradictorios y mutuos ---
  // Un LIMITS es contradictorio si limita a otro stand por debajo del mínimo que
  // ese stand exige (envergadura o longitud), de modo que nunca podría usarse con
  // ese límite activo. Los LIMITS mutuos (A limita a B y B limita a A) se avisan una vez.
  const limitadosPorStand = new Map<string, Set<string>>();
  for (const stand of stands) {
    const claveA = claveDesignadorSalud(stand.designador);
    const limitados = new Set<string>();
    stand.limits.forEach((limite, indice) => {
      const numero = indice + 1;
      const vistos = new Set<string>();
      for (const designador of limite.stands) {
        const clave = claveDesignadorSalud(designador);
        if (clave === '' || clave === claveA || vistos.has(clave)) continue;
        vistos.add(clave);
        const objetivo = porClave.get(clave);
        if (objetivo === undefined) continue; // ya avisado como referencia inexistente
        limitados.add(objetivo.id);
        const limiteMetros = envergaduraEnMetros(limite.limitado);
        const minimoEnvergadura = envergaduraMinimaStand(objetivo);
        if (limiteMetros !== null && minimoEnvergadura !== null && limiteMetros < minimoEnvergadura) {
          agregar(
            'aviso',
            'limite-contradictorio',
            stand,
            `LIMITS ${numero}: limita la envergadura de ${objetivo.designador} a ${limite.limitado}, por debajo del mínimo permitido (${minimoEnvergadura} m).`,
          );
        }
        if (
          limite.longitudLimitada !== null &&
          objetivo.lengthMin !== null &&
          limite.longitudLimitada < objetivo.lengthMin
        ) {
          agregar(
            'aviso',
            'limite-contradictorio',
            stand,
            `LIMITS ${numero}: limita la longitud de ${objetivo.designador} a ${limite.longitudLimitada} m, por debajo del mínimo permitido (${objetivo.lengthMin} m).`,
          );
        }
      }
    });
    limitadosPorStand.set(stand.id, limitados);
  }
  for (const stand of stands) {
    const claveA = claveDesignadorSalud(stand.designador);
    const limitadosA = limitadosPorStand.get(stand.id);
    if (limitadosA === undefined) continue;
    for (const objetivoId of limitadosA) {
      const objetivo = porId.get(objetivoId);
      if (objetivo === undefined) continue;
      const claveObjetivo = claveDesignadorSalud(objetivo.designador);
      // Se avisa una sola vez por pareja: en el stand con el designador menor.
      if (claveA.localeCompare(claveObjetivo) >= 0) continue;
      if (!(limitadosPorStand.get(objetivoId)?.has(stand.id) ?? false)) continue;
      agregar(
        'aviso',
        'limite-mutuo',
        stand,
        `LIMITS mutuos: ${stand.designador} limita a ${objetivo.designador} y ${objetivo.designador} limita a ${stand.designador}.`,
      );
    }
  }

  return problemas.sort((a, b) => {
    if (a.severidad !== b.severidad) return a.severidad === 'error' ? -1 : 1;
    const porDesignador = a.designador.localeCompare(b.designador, 'es', { numeric: true, sensitivity: 'base' });
    if (porDesignador !== 0) return porDesignador;
    const porCodigo = a.codigo.localeCompare(b.codigo);
    return porCodigo !== 0 ? porCodigo : a.mensaje.localeCompare(b.mensaje, 'es');
  });
}
