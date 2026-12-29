// Patrones de filtro con comodines para designadores, CALLSIGN y NOTADEP.
// - Sin '*': el texto debe aparecer en cualquier posición (sin distinguir mayúsculas).
// - Con '*': el patrón se ancla al texto completo. Un '*' es cualquier secuencia
//   (también vacía) y cada '*' extra seguido exige un carácter más: '*A' muestra
//   lo que termina en A, '3*' lo que empieza por 3 y '3**' lo que empieza por 3
//   con dos caracteres más (3xx).
// - Varias alternativas separadas por comas: basta con que una coincida
//   (por ejemplo 'AEA,VLG').

function escaparRegex(texto: string): string {
  return texto.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// Comprueba si un texto coincide con un patrón (con o sin comodines).
export function coincidePatron(texto: string, patron: string): boolean {
  const buscado = patron.trim().toUpperCase();
  if (buscado === '') return true;
  const valor = texto.toUpperCase();
  if (!buscado.includes('*')) return valor.includes(buscado);
  let fuente = '';
  let indice = 0;
  while (indice < buscado.length) {
    const caracter = buscado[indice];
    if (caracter === '*') {
      let cantidad = 0;
      while (buscado[indice] === '*') {
        cantidad += 1;
        indice += 1;
      }
      fuente += cantidad === 1 ? '.*' : `.{${cantidad},}`;
    } else {
      fuente += escaparRegex(caracter ?? '');
      indice += 1;
    }
  }
  return new RegExp(`^${fuente}$`).test(valor);
}

// Alternativas de una consulta: textos separados por comas, sin vacíos.
export function alternativasConsulta(consulta: string): string[] {
  return consulta
    .split(',')
    .map((parte) => parte.trim())
    .filter((parte) => parte !== '');
}

// Comprueba un texto contra una consulta de una o varias alternativas.
export function coincideConsulta(texto: string, consulta: string): boolean {
  if (consulta.trim() === '') return true;
  const alternativas = alternativasConsulta(consulta);
  if (alternativas.length === 0) return true;
  return alternativas.some((alternativa) => coincidePatron(texto, alternativa));
}

// Comprueba una lista (CALLSIGN, NOTADEP...) contra una consulta de una o varias
// alternativas: basta con que algún elemento de la lista coincida con alguna.
export function listaCoincide(valores: readonly string[], consulta: string): boolean {
  if (consulta.trim() === '') return true;
  const alternativas = alternativasConsulta(consulta);
  if (alternativas.length === 0) return true;
  return valores.some((valor) =>
    alternativas.some((alternativa) => coincidePatron(valor, alternativa)),
  );
}
