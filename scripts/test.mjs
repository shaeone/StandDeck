// Compila los tests con esbuild y los ejecuta con el runner de Node (node --test).
import { build } from 'esbuild';
import { glob, rm } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const raiz = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const salida = path.join(raiz, 'dist-tests');

async function main() {
  const entradas = [];
  for await (const archivo of glob('src/**/*.test.ts', { cwd: raiz })) {
    entradas.push(archivo.split(path.sep).join('/'));
  }
  entradas.sort();
  if (entradas.length === 0) {
    console.error('No se encontraron tests en src/**/*.test.ts');
    process.exitCode = 1;
    return;
  }

  await rm(salida, { recursive: true, force: true });
  await build({
    entryPoints: entradas,
    outdir: salida,
    outbase: path.join(raiz, "src"),
    bundle: true,
    platform: 'node',
    format: 'cjs',
    target: 'node22',
    sourcemap: 'inline',
    absWorkingDir: raiz,
    logLevel: 'warning',
  });

  const ejecutables = entradas.map((entrada) =>
    path.join(salida, entrada.replace(/^src\//, '').replace(/\.ts$/, '.js')),
  );
  const resultado = spawnSync(process.execPath, ['--test', ...ejecutables], {
    cwd: raiz,
    stdio: 'inherit',
  });
  process.exitCode = resultado.status ?? 1;
}

main().catch((error) => {
  console.error('Error al ejecutar los tests:', error);
  process.exitCode = 1;
});
