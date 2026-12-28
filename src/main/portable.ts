// Datos de la versión portable de Windows. electron-builder define
// PORTABLE_EXECUTABLE_DIR en el lanzador portable con la carpeta donde está el
// ejecutable (.exe). La aplicación guarda sus datos en una subcarpeta Datos para
// que viajen con el ejecutable (por ejemplo en una memoria USB).
import path from 'node:path';

const CARPETA_DATOS = 'Datos';

// Devuelve la carpeta de datos portable (absoluta) o null si la aplicación no
// se está ejecutando como versión portable.
export function carpetaDatosPortable(entorno: NodeJS.ProcessEnv): string | null {
  const carpeta = entorno['PORTABLE_EXECUTABLE_DIR'];
  if (carpeta === undefined || carpeta.trim() === '') return null;
  return path.join(path.resolve(carpeta), CARPETA_DATOS);
}
