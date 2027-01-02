// Compila proceso principal, preload y renderer con esbuild, y copia el HTML.
// La versión se lee del archivo VERSION de la raíz, se sincroniza en
// package.json/package-lock.json y se inyecta en el código como __VERSION_APP__.
import { build } from 'esbuild';
import { existsSync } from 'node:fs';
import { cp, mkdir, rm } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { sincronizarVersion } from './version.mjs';

const raiz = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dist = path.join(raiz, 'dist');

const comun = {
  bundle: true,
  sourcemap: true,
  logLevel: 'info',
  absWorkingDir: raiz,
};

async function main() {
  const version = await sincronizarVersion();
  console.log(`Versión de la aplicación (VERSION): ${version}`);
  const define = { __VERSION_APP__: JSON.stringify(version) };

  await rm(dist, { recursive: true, force: true });
  await mkdir(path.join(dist, 'main'), { recursive: true });
  await mkdir(path.join(dist, 'renderer'), { recursive: true });

  // Proceso principal y preload: CommonJS para Node/Electron.
  await build({
    ...comun,
    entryPoints: ['src/main/main.ts', 'src/main/preload.ts'],
    outdir: 'dist/main',
    platform: 'node',
    format: 'cjs',
    target: 'node22',
    external: ['electron'],
    define,
  });

  // Renderer: un único bundle IIFE con Leaflet y los estilos incluidos.
  await build({
    ...comun,
    entryPoints: ['src/renderer/app.ts'],
    outfile: 'dist/renderer/app.js',
    platform: 'browser',
    format: 'iife',
    target: 'chrome130',
    loader: { '.png': 'file', '.svg': 'file', '.gif': 'file' },
    define,
  });

  await cp(path.join(raiz, 'src/renderer/index.html'), path.join(dist, 'renderer/index.html'));
  // Icono de la aplicación: se usa como logo en la esquina superior izquierda.
  await cp(path.join(raiz, 'build/icon.png'), path.join(dist, 'renderer/icono.png'));

  // Datos de URL del AIP incluidas en la aplicación (no versionados en Git).
  const datosUrls = path.join(raiz, 'datos', 'urls-aip.json');
  if (existsSync(datosUrls)) {
    await mkdir(path.join(dist, 'datos'), { recursive: true });
    await cp(datosUrls, path.join(dist, 'datos', 'urls-aip.json'));
    console.log('Datos incluidos: dist/datos/urls-aip.json');
  } else {
    console.warn('Aviso: no existe datos/urls-aip.json; la aplicación no tendrá URL del AIP por defecto.');
  }
  console.log(`Build completado (versión ${version}): dist/main y dist/renderer`);
}

main().catch((error) => {
  console.error('Error de build:', error);
  process.exitCode = 1;
});
