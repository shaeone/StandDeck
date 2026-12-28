// Migración de la carpeta de datos tras el cambio de nombre a StandDeck.
// Las versiones anteriores guardaban los datos en una carpeta
// "parking-aip-grplugin". Al arrancar se renombra a "standdeck" si la nueva
// todavía no existe. Así cualquier instancia (portable o instalada) conserva
// sus datos.
import fs from 'node:fs';
import path from 'node:path';

export const NOMBRE_CARPETA = 'standdeck';
export const NOMBRE_CARPETA_ANTERIOR = 'parking-aip-grplugin';
export const NOMBRE_APLICACION_ANTERIOR = 'Parking AIP GRPlugin';

function renombrarSiFalta(origen: string, destino: string): boolean {
  try {
    if (fs.existsSync(destino) || !fs.existsSync(origen)) return false;
    fs.mkdirSync(path.dirname(destino), { recursive: true });
    fs.renameSync(origen, destino);
    return true;
  } catch {
    // Si no se puede migrar (permisos, otra instancia...), se sigue con la carpeta nueva.
    return false;
  }
}

// Migra <raiz>/parking-aip-grplugin a <raiz>/standdeck.
export function migrarCarpetaDatos(raiz: string): boolean {
  return renombrarSiFalta(path.join(raiz, NOMBRE_CARPETA_ANTERIOR), path.join(raiz, NOMBRE_CARPETA));
}

// Migra los datos de la versión anterior (userData "Parking AIP GRPlugin") a la
// carpeta de datos actual (userData "StandDeck").
export function migrarDatosVersionAnterior(appData: string, userData: string): boolean {
  return renombrarSiFalta(
    path.join(appData, NOMBRE_APLICACION_ANTERIOR, NOMBRE_CARPETA_ANTERIOR),
    path.join(userData, NOMBRE_CARPETA),
  );
}
