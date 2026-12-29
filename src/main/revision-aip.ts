// Revisión pendiente del AIP (Fase 3.5): guarda en memoria la revisión calculada
// al cargar o recargar el AIP y aplica o descarta la selección del usuario.
import { randomUUID } from 'node:crypto';
import type {
  CampoAip,
  ResultadoRevision,
  RevisionAip,
  SeleccionRevisionAip,
  StandAIP,
} from '../shared/types';
import {
  interpretarDimensionesAip,
  normalizarMaxAcft,
  type AircraftDatabase,
} from '../shared/aircraft-db';
import { SALIDAS } from '../shared/defaults';
import { normalizarListaDesignadores } from '../shared/designadores';
import { aplicarSeleccionRevisionAip, contarCambios } from '../shared/diff-aip';
import { claveDesignador, copiarStandAIP } from '../shared/fusion';
import { cargarAircraftDbLocal } from './aircraft-db';
import * as persistencia from './persistencia';

const MAX_REVISIONES_PENDIENTES = 4;

interface RevisionPendiente {
  icao: string;
  revision: RevisionAip;
  aipNuevo: StandAIP[];
}

const pendientes = new Map<string, RevisionPendiente>();

// Guarda una revisión y devuelve su identificador para aplicarla o descartarla.
export function registrarRevisionAip(revision: RevisionAip, aipNuevo: readonly StandAIP[]): string {
  const id = randomUUID();
  pendientes.set(id, {
    icao: revision.icao,
    revision,
    aipNuevo: aipNuevo.map(copiarStandAIP),
  });
  while (pendientes.size > MAX_REVISIONES_PENDIENTES) {
    const masAntiguo = pendientes.keys().next().value;
    if (masAntiguo === undefined) break;
    pendientes.delete(masAntiguo);
  }
  return id;
}

function mensajeNoDisponible(): string {
  return 'La revisión del AIP ya no está disponible. Vuelve a cargar el AIP.';
}

// Descarta una revisión: no toca stands.json ni aip-original.json y borra el
// documento pendiente de la caché.
export function descartarRevisionAip(id: string): void {
  const pendiente = pendientes.get(id);
  if (pendiente === undefined) throw new Error(mensajeNoDisponible());
  pendientes.delete(id);
  persistencia.eliminarAipPendiente(pendiente.icao);
  persistencia.registrarLogParseo(pendiente.icao, [
    `Revisión de AIP descartada: no se modifica stands.json (${contarCambios(pendiente.revision)} cambios sin aplicar).`,
  ]);
}

function numeroDeEdicion(registro: Record<string, unknown>, campo: string): number | null {
  const valor = registro[campo];
  const numero = typeof valor === 'number' ? valor : Number.NaN;
  return Number.isFinite(numero) ? numero : null;
}

// Construye el stand editado a partir del alta del AIP y los datos del resumen.
// Solo se admiten valores válidos: MAX ACFT como código ICAO o medida en metros.
function aplicarEdicionAlta(
  original: StandAIP,
  registro: Record<string, unknown>,
  db: AircraftDatabase | null,
  conocidos: ReadonlySet<string>,
): StandAIP {
  const designador = original.designador;

  const rampa = typeof registro['rampa'] === 'string' ? registro['rampa'].trim() : original.rampa;
  const salidaBruta = registro['salida'];
  const salida =
    typeof salidaBruta === 'string'
      ? (SALIDAS.find((valor) => valor === salidaBruta) ?? null)
      : original.salida;
  if (salida === null) {
    throw new Error(`Salida no válida para el stand ${designador}`);
  }

  let maxAcft = original.maxAcft;
  if (typeof registro['maxAcft'] === 'string') {
    const texto = registro['maxAcft'].trim();
    if (texto === '') {
      maxAcft = '';
    } else {
      const normalizado = normalizarMaxAcft(texto, db);
      if (normalizado.valor === '') {
        throw new Error(
          `Máx. aeronave del stand ${designador} no válido: «${texto}». Escribe un código ICAO o una medida en metros.`,
        );
      }
      maxAcft = normalizado.valor;
    }
  }

  let incompatibilidades = original.incompatibilidades;
  if (Array.isArray(registro['incompatibilidades'])) {
    const brutas = registro['incompatibilidades'].filter((valor): valor is string => typeof valor === 'string');
    incompatibilidades = normalizarListaDesignadores(brutas, conocidos);
  }

  const latBruta = numeroDeEdicion(registro, 'lat');
  const lonBruta = numeroDeEdicion(registro, 'lon');
  if (latBruta !== null && (latBruta < -90 || latBruta > 90)) {
    throw new Error(`Latitud no válida para el stand ${designador}: debe estar entre -90 y 90`);
  }
  if (lonBruta !== null && (lonBruta < -180 || lonBruta > 180)) {
    throw new Error(`Longitud no válida para el stand ${designador}: debe estar entre -180 y 180`);
  }
  const lat = latBruta ?? original.lat;
  const lon = lonBruta ?? original.lon;

  const editado: StandAIP = {
    ...copiarStandAIP(original),
    rampa,
    maxAcft,
    salida,
    incompatibilidades: [...incompatibilidades],
    lat,
    lon,
  };

  // Si las medidas explícitas venían del MAX ACFT anterior, se recalculan con el nuevo.
  if (editado.maxAcft !== original.maxAcft) {
    const dimsOriginal = interpretarDimensionesAip(original.maxAcft, '');
    const dimsNuevo = interpretarDimensionesAip(editado.maxAcft, '');
    if (original.wingspanM === dimsOriginal.wingspanM) {
      if (dimsNuevo.wingspanM === null) delete editado.wingspanM;
      else editado.wingspanM = dimsNuevo.wingspanM;
    }
    if (original.lengthM === dimsOriginal.lengthM) {
      if (dimsNuevo.lengthM === null) delete editado.lengthM;
      else editado.lengthM = dimsNuevo.lengthM;
    }
    if (original.heightM === dimsOriginal.heightM) {
      if (dimsNuevo.heightM === null) delete editado.heightM;
      else editado.heightM = dimsNuevo.heightM;
    }
  }

  return editado;
}

interface SeleccionSaneada {
  seleccion: SeleccionRevisionAip;
  ediciones: Map<string, StandAIP>;
}

// Comprueba la selección contra la revisión: solo se aceptan campos, altas,
// bajas y ediciones de altas que la revisión haya detectado.
function sanearSeleccion(
  valor: unknown,
  revision: RevisionAip,
  db: AircraftDatabase | null,
): SeleccionSaneada {
  if (typeof valor !== 'object' || valor === null || Array.isArray(valor)) {
    throw new Error('Selección de cambios no válida');
  }
  const objeto = valor as Record<string, unknown>;

  const camposPermitidos = new Map(
    revision.modificados.map((modificado) => [
      modificado.id,
      new Set(modificado.cambios.map((cambio) => cambio.campo)),
    ]),
  );
  const campos: SeleccionRevisionAip['campos'] = [];
  if (Array.isArray(objeto['campos'])) {
    for (const entrada of objeto['campos']) {
      if (typeof entrada !== 'object' || entrada === null) continue;
      const registro = entrada as Record<string, unknown>;
      const id = typeof registro['id'] === 'string' ? registro['id'] : '';
      const permitidos = camposPermitidos.get(id);
      if (permitidos === undefined || !Array.isArray(registro['campos'])) continue;
      const lista = registro['campos'].filter(
        (campo): campo is CampoAip => typeof campo === 'string' && permitidos.has(campo as CampoAip),
      );
      const unicos = [...new Set(lista)];
      if (unicos.length > 0) campos.push({ id, campos: unicos });
    }
  }

  // Designador canónico (el del AIP) para cada alta marcada.
  const altasPermitidas = new Map(
    revision.altas.map((aip) => [claveDesignador(aip.designador), aip]),
  );
  const altas: string[] = [];
  if (Array.isArray(objeto['altas'])) {
    for (const valorAlta of objeto['altas']) {
      if (typeof valorAlta !== 'string') continue;
      const canonico = altasPermitidas.get(claveDesignador(valorAlta));
      if (canonico !== undefined && !altas.includes(canonico.designador)) {
        altas.push(canonico.designador);
      }
    }
  }

  const conocidos = new Set<string>();
  for (const aip of revision.altas) conocidos.add(aip.designador.toUpperCase());
  for (const modificado of revision.modificados) conocidos.add(modificado.designador.toUpperCase());

  const ediciones = new Map<string, StandAIP>();
  if (Array.isArray(objeto['ediciones'])) {
    for (const entrada of objeto['ediciones']) {
      if (typeof entrada !== 'object' || entrada === null) continue;
      const registro = entrada as Record<string, unknown>;
      const designador = typeof registro['designador'] === 'string' ? registro['designador'] : '';
      const clave = claveDesignador(designador);
      const alta = altasPermitidas.get(clave);
      if (alta === undefined || ediciones.has(clave)) continue;
      const datos = registro['datos'];
      if (typeof datos !== 'object' || datos === null || Array.isArray(datos)) continue;
      ediciones.set(clave, aplicarEdicionAlta(alta, datos as Record<string, unknown>, db, conocidos));
    }
  }

  const bajasPermitidas = new Set(revision.bajas.map((baja) => baja.id));
  const bajas: string[] = [];
  if (Array.isArray(objeto['bajas'])) {
    for (const valorBaja of objeto['bajas']) {
      if (typeof valorBaja === 'string' && bajasPermitidas.has(valorBaja) && !bajas.includes(valorBaja)) {
        bajas.push(valorBaja);
      }
    }
  }

  return { seleccion: { campos, altas, bajas }, ediciones };
}

// Aplica la selección: guarda stands.json y aip-original.json (con rollback si
// falla stands.json), limpia el pendiente y anota el resultado en los logs.
export function aplicarRevisionAip(id: string, seleccion: unknown): ResultadoRevision {
  const pendiente = pendientes.get(id);
  if (pendiente === undefined) throw new Error(mensajeNoDisponible());
  const { icao, revision, aipNuevo } = pendiente;
  const db = cargarAircraftDbLocal();

  const { seleccion: seleccionSaneada, ediciones } = sanearSeleccion(seleccion, revision, db);
  const existentesGuardados = persistencia.cargarStands(icao);
  const existentes = existentesGuardados ?? [];
  const importacionInicial = existentesGuardados === null || existentesGuardados.length === 0;
  const aipPrevio = persistencia.cargarAipOriginal(icao);

  // Las ediciones del resumen sustituyen a los datos del alta en todo el AIP nuevo.
  const aipAplicado = aipNuevo.map((aip) => {
    const editado = ediciones.get(claveDesignador(aip.designador));
    return editado === undefined ? aip : editado;
  });

  const aplicacion = aplicarSeleccionRevisionAip(
    existentes,
    aipAplicado,
    seleccionSaneada,
    randomUUID,
    db,
  );
  const descartados = Math.max(
    0,
    contarCambios(revision) - (aplicacion.aplicados + aplicacion.altas + aplicacion.bajas),
  );

  // Primero aip-original.json (con vuelta atrás si luego falla stands.json).
  persistencia.guardarAipOriginal(icao, aipAplicado);
  try {
    persistencia.guardarStands(icao, aplicacion.stands, importacionInicial ? 'Importación inicial del AIP' : 'Aplicar revisión del AIP');
  } catch (error) {
    try {
      if (aipPrevio === null) persistencia.eliminarAipOriginal(icao);
      else persistencia.guardarAipOriginal(icao, aipPrevio);
    } catch {
      // Limpieza de mejor esfuerzo: se propaga el error original.
    }
    throw error;
  }

  pendientes.delete(id);
  persistencia.eliminarAipPendiente(icao);

  const plural = (cantidad: number, singular: string, pluralForma: string): string =>
    `${cantidad} ${cantidad === 1 ? singular : pluralForma}`;
  const extra = descartados > 0 ? `, ${descartados} sin aplicar` : '';
  const tipoAplicacion = importacionInicial ? 'Importación inicial del AIP aplicada' : 'Revisión de AIP aplicada';
  persistencia.registrarLogParseo(icao, [
    `${tipoAplicacion}: ${plural(aplicacion.aplicados, 'campo', 'campos')}, ` +
      `${plural(aplicacion.altas, 'alta', 'altas')}, ${plural(aplicacion.bajas, 'baja', 'bajas')}${extra} ` +
      `(AIP con ${aipAplicado.length} stands; estado con ${aplicacion.stands.length} stands).` +
      (ediciones.size === 1
        ? ` 1 stand editado en el resumen de la importación.`
        : ediciones.size > 1
          ? ` ${ediciones.size} stands editados en el resumen de la importación.`
          : ''),
    'aip-original.json actualizado y documento pendiente eliminado de la caché.',
  ]);
  persistencia.registrarCambio({
    fecha: new Date().toISOString(),
    icao,
    aipStands: aipAplicado.length,
    estadoPrevio: existentes.length,
    estadoNuevo: aplicacion.stands.length,
    aplicados: aplicacion.detalle,
    altas: aplicacion.designadoresAltas,
    bajas: aplicacion.designadoresBajas,
    descartados,
  });

  return {
    icao,
    aplicados: aplicacion.aplicados,
    altas: aplicacion.altas,
    bajas: aplicacion.bajas,
    descartados,
    stands: aplicacion.stands,
  };
}
