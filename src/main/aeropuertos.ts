// Listado y alta de aeropuertos. Solo aparecen los aeropuertos que existen:
// los añadidos a mano, los que tienen datos guardados y los del catálogo que
// ya se han cargado alguna vez (tienen datos). Se ordenan por nombre.
import {
  AEROPUERTOS,
  NOMBRE_AEROPUERTO_IMPORTADO,
  buscarAeropuerto,
  ordenarPorNombre,
} from '../shared/aeropuertos';
import type { Aeropuerto, DatosAeropuerto } from '../shared/types';
import * as persistencia from './persistencia';

function textoDatos(valor: unknown): string {
  if (typeof valor === 'string') return valor;
  throw new Error('Datos del aeropuerto no válidos');
}

function normalizarDatos(datos: unknown): DatosAeropuerto {
  if (typeof datos !== 'object' || datos === null) throw new Error('Datos del aeropuerto no válidos');
  const crudo = datos as { nombre?: unknown; fir?: unknown };
  return {
    nombre: crudo.nombre === undefined ? '' : textoDatos(crudo.nombre),
    fir: crudo.fir === undefined ? '' : textoDatos(crudo.fir),
  };
}

// Aeropuertos existentes: catálogo con datos o añadidos, y aeropuertos
// importados con datos o añadidos.
export function listarAeropuertos(): Aeropuerto[] {
  const registro = persistencia.cargarRegistroAeropuertos();
  const conDatos = new Set(persistencia.listarIcaosConCarpetaDatos());
  const icaos = new Set<string>();
  for (const aeropuerto of AEROPUERTOS) {
    if (registro[aeropuerto.icao]?.anadido === true || conDatos.has(aeropuerto.icao)) {
      icaos.add(aeropuerto.icao);
    }
  }
  for (const [icao, entrada] of Object.entries(registro)) {
    if (entrada.anadido === true || conDatos.has(icao)) icaos.add(icao);
  }
  for (const icao of conDatos) icaos.add(icao);

  const lista: Aeropuerto[] = [...icaos].map((icao) => {
    const catalogo = buscarAeropuerto(icao);
    const entrada = registro[icao];
    return {
      icao,
      nombre: entrada?.nombre ?? catalogo?.nombre ?? NOMBRE_AEROPUERTO_IMPORTADO,
      lat: catalogo?.lat ?? 0,
      lon: catalogo?.lon ?? 0,
      fir: entrada?.fir ?? catalogo?.fir ?? null,
    };
  });
  return ordenarPorNombre(lista);
}

// Crea un aeropuerto a mano (con datos opcionales de nombre y FIR).
export function crearAeropuerto(icao: string, datos: unknown): Aeropuerto[] {
  const codigo = persistencia.normalizarIcao(icao);
  const normalizados = normalizarDatos(datos);
  if (
    listarAeropuertos().some((aeropuerto) => aeropuerto.icao === codigo) ||
    persistencia.existeCarpetaAeropuerto(codigo)
  ) {
    throw new Error(`El aeropuerto ${codigo} ya existe`);
  }
  persistencia.actualizarRegistroAeropuerto(codigo, {
    anadido: true,
    nombre: normalizados.nombre,
    fir: normalizados.fir,
  });
  return listarAeropuertos();
}

// Edita el nombre y el FIR de un aeropuerto existente.
export function editarAeropuerto(icao: string, datos: unknown): Aeropuerto[] {
  const codigo = persistencia.normalizarIcao(icao);
  const normalizados = normalizarDatos(datos);
  if (!listarAeropuertos().some((aeropuerto) => aeropuerto.icao === codigo)) {
    throw new Error(`El aeropuerto ${codigo} no existe`);
  }
  persistencia.actualizarRegistroAeropuerto(codigo, {
    nombre: normalizados.nombre,
    fir: normalizados.fir,
  });
  return listarAeropuertos();
}
