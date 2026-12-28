// Fuente única de la versión de la aplicación: el archivo VERSION de la raíz.
// El build lee VERSION, sincroniza package.json y package-lock.json (para que
// electron-builder y npm usen la misma versión) y la inyecta en el código con
// esbuild. También se puede ejecutar a mano: `node scripts/version.mjs`.
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PATRON_VERSION = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/;

// Lee y valida VERSION (versión semántica X.Y.Z, con sufijo opcional -pre).
export async function leerVersion() {
  const ruta = path.join(RAIZ, 'VERSION');
  let texto;
  try {
    texto = (await readFile(ruta, 'utf8')).trim();
  } catch (error) {
    throw new Error(`No se pudo leer el archivo VERSION: ${error instanceof Error ? error.message : String(error)}`);
  }
  if (!PATRON_VERSION.test(texto)) {
    throw new Error(`VERSION no es una versión semántica válida (X.Y.Z): "${texto}"`);
  }
  return texto;
}

async function sincronizarJson(ruta, version) {
  let datos;
  try {
    datos = JSON.parse(await readFile(ruta, 'utf8'));
  } catch {
    return false;
  }
  let cambio = false;
  if (datos.version !== version) {
    datos.version = version;
    cambio = true;
  }
  if (datos.packages !== undefined && typeof datos.packages === 'object' && datos.packages !== null) {
    const raiz = datos.packages[''];
    if (raiz !== undefined && raiz.version !== version) {
      raiz.version = version;
      cambio = true;
    }
  }
  if (cambio) await writeFile(ruta, `${JSON.stringify(datos, null, 2)}\n`, 'utf8');
  return cambio;
}

// Devuelve la versión de VERSION y actualiza package.json y package-lock.json si
// su campo version no coincide.
export async function sincronizarVersion() {
  const version = await leerVersion();
  await sincronizarJson(path.join(RAIZ, 'package.json'), version);
  await sincronizarJson(path.join(RAIZ, 'package-lock.json'), version);
  return version;
}

const ejecutadoDirectamente =
  process.argv[1] !== undefined && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (ejecutadoDirectamente) {
  sincronizarVersion()
    .then((version) => console.log(`Versión sincronizada: ${version}`))
    .catch((error) => {
      console.error('Error al sincronizar la versión:', error);
      process.exitCode = 1;
    });
}
