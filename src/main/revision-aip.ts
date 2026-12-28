// Revisión pendiente del AIP (Fase 3.5): guarda en memoria la revisión calculada
// al recargar el AIP y aplica o descarta la selección del usuario.
import { randomUUID } from 'node:crypto';
import type {
  CampoAip,
  ResultadoRevision,
  RevisionAip,
  SeleccionRevisionAip,
  StandAIP,
} from '../shared/types';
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

// Comprueba la selección contra la revisión: solo se aceptan campos, altas y
// bajas que la revisión haya detectado.
function sanearSeleccion(valor: unknown, revision: RevisionAip): SeleccionRevisionAip {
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
    revision.altas.map((aip) => [claveDesignador(aip.designador), aip.designador]),
  );
  const altas: string[] = [];
  if (Array.isArray(objeto['altas'])) {
    for (const valorAlta of objeto['altas']) {
      if (typeof valorAlta !== 'string') continue;
      const canonico = altasPermitidas.get(claveDesignador(valorAlta));
      if (canonico !== undefined && !altas.includes(canonico)) altas.push(canonico);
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

  return { campos, altas, bajas };
}

// Aplica la selección: guarda stands.json y aip-original.json (con rollback si
// falla stands.json), limpia el pendiente y anota el resultado en los logs.
export function aplicarRevisionAip(id: string, seleccion: unknown): ResultadoRevision {
  const pendiente = pendientes.get(id);
  if (pendiente === undefined) throw new Error(mensajeNoDisponible());
  const { icao, revision, aipNuevo } = pendiente;

  const seleccionSaneada = sanearSeleccion(seleccion, revision);
  const existentes = persistencia.cargarStands(icao);
  if (existentes === null) {
    pendientes.delete(id);
    throw new Error(`No hay stands guardados de ${icao}; no se puede aplicar la revisión del AIP.`);
  }
  const aipPrevio = persistencia.cargarAipOriginal(icao);

  const aplicacion = aplicarSeleccionRevisionAip(
    existentes,
    aipNuevo,
    seleccionSaneada,
    randomUUID,
    cargarAircraftDbLocal(),
  );
  const descartados = Math.max(
    0,
    contarCambios(revision) - (aplicacion.aplicados + aplicacion.altas + aplicacion.bajas),
  );

  // Primero aip-original.json (con vuelta atrás si luego falla stands.json).
  persistencia.guardarAipOriginal(icao, aipNuevo);
  try {
    persistencia.guardarStands(icao, aplicacion.stands, 'Aplicar revisión del AIP');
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
  persistencia.registrarLogParseo(icao, [
    `Revisión de AIP aplicada: ${plural(aplicacion.aplicados, 'campo', 'campos')}, ` +
      `${plural(aplicacion.altas, 'alta', 'altas')}, ${plural(aplicacion.bajas, 'baja', 'bajas')}${extra} ` +
      `(AIP con ${aipNuevo.length} stands; estado con ${aplicacion.stands.length} stands).`,
    `aip-original.json actualizado y documento pendiente eliminado de la caché.`,
  ]);
  persistencia.registrarCambio({
    fecha: new Date().toISOString(),
    icao,
    aipStands: aipNuevo.length,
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

