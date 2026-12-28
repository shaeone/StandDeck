// Listas de designadores de stands incompatibles (INCOMP. del AIP, BLOCKS sin
// umbral y campo Incompatibilidades). Los designadores se separan por comas o
// guiones: "50-52" son dos stands independientes (50 y 52), no un rango.
// Un designador que existe en el aeropuerto y lleva guion (p. ej. "PE-15") se
// conserva entero.
const GUION = /[-\u2013\u2014]+/;

function esConocido(token: string, conocidos?: ReadonlySet<string>): boolean {
  return conocidos?.has(token.toUpperCase()) === true;
}

// Separa un token por guiones salvo que el token completo sea un designador conocido.
export function separarTokenDesignadores(
  token: string,
  conocidos?: ReadonlySet<string>,
): string[] {
  const limpio = token.trim();
  if (limpio === '') return [];
  if (esConocido(limpio, conocidos) || !GUION.test(limpio)) return [limpio];
  return limpio
    .split(GUION)
    .map((parte) => parte.trim())
    .filter((parte) => parte !== '');
}

// Normaliza una lista de designadores: separa por comas y por guiones y quita duplicados.
export function normalizarListaDesignadores(
  valores: readonly string[],
  conocidos?: ReadonlySet<string>,
): string[] {
  const salida: string[] = [];
  for (const valor of valores) {
    for (const parte of valor.split(',')) {
      for (const designador of separarTokenDesignadores(parte, conocidos)) {
        if (!salida.includes(designador)) salida.push(designador);
      }
    }
  }
  return salida;
}

// Lista de designadores escrita como texto (p. ej. el campo Incompatibilidades).
export function partirListaDesignadores(
  texto: string,
  conocidos?: ReadonlySet<string>,
): string[] {
  return normalizarListaDesignadores(texto.split(','), conocidos);
}
