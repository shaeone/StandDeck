// Validación de la edición individual de un stand (reglas de la guía de GRPlugin).
import type { Stand } from './types';
import {
  CATEGORIAS_WTC,
  CODIGOS_OACI,
  PRIORIDAD_MAXIMA,
  PRIORIDAD_MINIMA,
  RESTRICCIONES_SCHENGEN,
  TIPOS_MOTOR,
  USOS,
} from './defaults';

const RE_DECIMAL = /^\d+(?:\.\d+)?$/;

function letrasInvalidas(valor: string, permitidas: readonly string[]): string[] {
  const raras = new Set<string>();
  for (const letra of valor) {
    if (!permitidas.includes(letra)) raras.add(letra);
  }
  return [...raras];
}

// Comprueba que un texto de lista (callsign, tipo de aeronave, punto...) sea válido.
function revisarLista(nombre: string, valores: readonly string[], errores: string[]): void {
  for (const valor of valores) {
    if (valor.trim() === '') {
      errores.push(`${nombre}: hay un elemento vacío.`);
    } else if (valor.includes(',') || valor.includes(':')) {
      errores.push(`${nombre}: "${valor}" no puede contener "," ni ":".`);
    }
  }
}

// Valida el umbral de tamaño de BLOCKS/LIMITS: número de metros o letra de código.
function revisarUmbral(
  nombre: string,
  valor: string,
  minimo: number,
  errores: string[],
): boolean {
  if ((CODIGOS_OACI as readonly string[]).includes(valor)) return true;
  if (!RE_DECIMAL.test(valor)) {
    errores.push(`${nombre}: "${valor}" debe ser un número de metros o una letra de código A-F.`);
    return false;
  }
  const numero = Number(valor);
  if (!Number.isFinite(numero) || numero < minimo || numero > 999.9) {
    errores.push(`${nombre}: ${valor} está fuera de rango (${minimo} a 999.9).`);
    return false;
  }
  return true;
}

function revisarRango(
  nombre: string,
  minimo: number | null,
  maximo: number | null,
  limite: number,
  errores: string[],
): void {
  if (minimo !== null && (!Number.isFinite(minimo) || minimo < 0 || minimo > limite)) {
    errores.push(`${nombre}: el mínimo debe estar entre 0 y ${limite}.`);
  }
  if (maximo !== null && (!Number.isFinite(maximo) || maximo < 0 || maximo > limite)) {
    errores.push(`${nombre}: el máximo debe estar entre 0 y ${limite}.`);
  }
  if (minimo !== null && maximo === null) {
    errores.push(`${nombre}: si indicas un mínimo, indica también el máximo.`);
  }
  if (minimo !== null && maximo !== null && minimo > maximo) {
    errores.push(`${nombre}: el mínimo (${minimo}) no puede ser mayor que el máximo (${maximo}).`);
  }
}

// Devuelve la lista de errores de un stand editado. Lista vacía = se puede guardar.
// `otrosDesignadores` son los designadores del resto de stands del aeropuerto.
export function validarStand(stand: Stand, otrosDesignadores: readonly string[]): string[] {
  const errores: string[] = [];

  const designador = stand.designador.trim();
  if (designador === '') {
    errores.push('El designador no puede estar vacío.');
  } else if (designador.includes(':')) {
    errores.push('El designador no puede contener ":".');
  } else if (designador !== stand.designador) {
    errores.push('El designador no puede empezar ni terminar con espacios.');
  } else if (
    otrosDesignadores.some((otro) => otro.trim().toUpperCase() === designador.toUpperCase())
  ) {
    errores.push(`Ya existe otro stand con el designador ${designador} en ${stand.icao}.`);
  }

  // Latitud y longitud NaN a la vez = stand sin coordenadas (solo aviso al guardar).
  const sinCoordenadas = Number.isNaN(stand.lat) && Number.isNaN(stand.lon);
  if (!sinCoordenadas) {
    if (!Number.isFinite(stand.lat) || stand.lat < -90 || stand.lat > 90) {
      errores.push('La latitud debe estar entre -90 y 90.');
    }
    if (!Number.isFinite(stand.lon) || stand.lon < -180 || stand.lon > 180) {
      errores.push('La longitud debe estar entre -180 y 180.');
    }
  }
  if (!Number.isFinite(stand.radio) || stand.radio < 0 || stand.radio > 999.9) {
    errores.push('El radio debe estar entre 0 y 999.9 metros.');
  }

  // USE / WTC / ENGINETYPE: cadenas de letras sin repeticiones.
  if (letrasInvalidas(stand.use, USOS).length > 0) {
    errores.push(`USE solo admite las letras ${USOS.join(', ')} (encontrado "${stand.use}").`);
  }
  const wtcPermitidas = [...CATEGORIAS_WTC];
  if (letrasInvalidas(stand.wtc, wtcPermitidas).length > 0) {
    errores.push(`WTC solo admite las letras ${CATEGORIAS_WTC.join(', ')} (encontrado "${stand.wtc}").`);
  }
  if (letrasInvalidas(stand.notWtc, wtcPermitidas).length > 0) {
    errores.push(
      `NOTWTC solo admite las letras ${CATEGORIAS_WTC.join(', ')} (encontrado "${stand.notWtc}").`,
    );
  }
  if (letrasInvalidas(stand.engineType, TIPOS_MOTOR).length > 0) {
    errores.push(
      `ENGINETYPE solo admite las letras ${TIPOS_MOTOR.join(', ')} (encontrado "${stand.engineType}").`,
    );
  }
  if (letrasInvalidas(stand.notEngineType, TIPOS_MOTOR).length > 0) {
    errores.push(
      `NOTENGINETYPE solo admite las letras ${TIPOS_MOTOR.join(', ')} (encontrado "${stand.notEngineType}").`,
    );
  }

  if (!(RESTRICCIONES_SCHENGEN as readonly string[]).includes(stand.schengen)) {
    errores.push('La restricción Schengen no es válida.');
  }
  if (!Number.isInteger(stand.priority) || stand.priority < PRIORIDAD_MINIMA || stand.priority > PRIORIDAD_MAXIMA) {
    errores.push(`PRIORITY debe ser un entero entre ${PRIORIDAD_MINIMA} y ${PRIORIDAD_MAXIMA}.`);
  }

  revisarLista('Incompatibilidades', stand.incompatibilidades, errores);
  revisarLista('ATYP', stand.atyp, errores);
  revisarLista('NOTATYP', stand.notAtyp, errores);
  revisarLista('CALLSIGN', stand.callsign, errores);
  revisarLista('NOTCALLSIGN', stand.notCallsign, errores);
  revisarLista('ADEP', stand.adep, errores);
  revisarLista('NOTADEP', stand.notAdep, errores);
  revisarLista('VIA', stand.via, errores);
  revisarLista('NOTVIA', stand.notVia, errores);
  for (const [nombre, lineas] of [
    ['REMARKS', stand.remarks],
    ['NOTREMARKS', stand.notRemarks],
  ] as const) {
    if (lineas.length === 0) continue;
    for (const linea of lineas) {
      if (linea.length === 0) errores.push(`${nombre}: hay una línea sin textos.`);
      for (const texto of linea) {
        if (texto.trim() === '' || texto.includes(':')) {
          errores.push(`${nombre}: "${texto}" no es un texto válido (vacío o con ":").`);
        }
      }
    }
  }

  revisarRango('WINGSPAN', stand.wingspanMin, stand.wingspanMax, 999.9, errores);
  revisarRango('LENGTH', stand.lengthMin, stand.lengthMax, 999.9, errores);
  revisarRango('HEIGHT', stand.heightMin, stand.heightMax, 999.9, errores);
  revisarRango('MTOW', stand.mtowMin, stand.mtowMax, 10_000_000, errores);

  const codigos = CODIGOS_OACI as readonly string[];
  if (stand.codeMin !== '' && !codigos.includes(stand.codeMin)) {
    errores.push(`CODE: el código mínimo "${stand.codeMin}" no es válido (A-F).`);
  }
  if (stand.codeMax !== '' && !codigos.includes(stand.codeMax)) {
    errores.push(`CODE: el código máximo "${stand.codeMax}" no es válido (A-F).`);
  }
  if (stand.codeMin !== '' && stand.codeMax === '') {
    errores.push('CODE: si indicas un código mínimo, indica también el máximo.');
  }
  if (
    stand.codeMin !== '' &&
    stand.codeMax !== '' &&
    codigos.includes(stand.codeMin) &&
    codigos.includes(stand.codeMax) &&
    codigos.indexOf(stand.codeMin) > codigos.indexOf(stand.codeMax)
  ) {
    errores.push(`CODE: el código mínimo (${stand.codeMin}) no puede ser mayor que el máximo (${stand.codeMax}).`);
  }

  if (stand.heading !== null) {
    const { grados, tolerancia } = stand.heading;
    if (!Number.isFinite(grados) || grados < 0 || grados > 360) {
      errores.push('HEADING: el rumbo debe estar entre 0 y 360 grados.');
    }
    if (!Number.isFinite(tolerancia) || tolerancia < 0 || tolerancia > 180) {
      errores.push('HEADING: la tolerancia debe estar entre 0 y 180 grados.');
    }
  }

  stand.coord.forEach((punto, indice) => {
    if (
      !Number.isFinite(punto.lat) || punto.lat < -90 || punto.lat > 90 ||
      !Number.isFinite(punto.lon) || punto.lon < -180 || punto.lon > 180
    ) {
      errores.push(`COORD: el vértice ${indice + 1} tiene coordenadas fuera de rango.`);
    }
  });

  stand.blocks.forEach((bloqueo, indice) => {
    if (bloqueo.stands.length === 0) {
      errores.push(`BLOCKS ${indice + 1}: indica al menos un stand a bloquear.`);
    }
    revisarLista(`BLOCKS ${indice + 1} (stands)`, bloqueo.stands, errores);
    // Los BLOCKS sin umbral (stands siempre incompatibles) van en Incompatibilidades.
    if (bloqueo.wingspan === '') {
      errores.push(
        bloqueo.length !== null
          ? `BLOCKS ${indice + 1}: indica la envergadura o código antes de la longitud.`
          : `BLOCKS ${indice + 1}: indica la envergadura o código (los BLOCKS sin umbral van en Incompatibilidades).`,
      );
    } else {
      revisarUmbral(`BLOCKS ${indice + 1} (envergadura o código)`, bloqueo.wingspan, 0, errores);
    }
    if (
      bloqueo.length !== null &&
      (!Number.isFinite(bloqueo.length) || bloqueo.length < 0 || bloqueo.length > 999.9)
    ) {
      errores.push(`BLOCKS ${indice + 1}: la longitud debe estar entre 0 y 999.9 metros.`);
    }
  });

  stand.limits.forEach((limite, indice) => {
    if (limite.stands.length === 0) {
      errores.push(`LIMITS ${indice + 1}: indica al menos un stand a limitar.`);
    }
    revisarLista(`LIMITS ${indice + 1} (stands)`, limite.stands, errores);
    if (!revisarUmbral(`LIMITS ${indice + 1} (envergadura o código)`, limite.wingspan, 0, errores)) {
      // El error ya se ha añadido.
    }
    if (limite.limitado === '') {
      errores.push(`LIMITS ${indice + 1}: indica la envergadura o código limitado.`);
    } else {
      revisarUmbral(`LIMITS ${indice + 1} (valor limitado)`, limite.limitado, 0.1, errores);
    }
    if (limite.length !== null) {
      if (limite.longitudLimitada === null) {
        errores.push(`LIMITS ${indice + 1}: indica la longitud limitada junto con la longitud.`);
      }
      if (!Number.isFinite(limite.length) || limite.length < 0 || limite.length > 999.9) {
        errores.push(`LIMITS ${indice + 1}: la longitud debe estar entre 0 y 999.9 metros.`);
      }
    }
    if (limite.longitudLimitada !== null) {
      if (limite.length === null) {
        errores.push(`LIMITS ${indice + 1}: indica la longitud junto con la longitud limitada.`);
      } else if (
        !Number.isFinite(limite.longitudLimitada) ||
        limite.longitudLimitada < 0.1 ||
        limite.longitudLimitada > 999
      ) {
        errores.push(`LIMITS ${indice + 1}: la longitud limitada debe estar entre 0.1 y 999 metros.`);
      }
    }
  });

  return errores;
}
