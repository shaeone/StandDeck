// Utilidades para la carga del AIP desde URL. Las URL de las cartas PDC de
// ENAIRE se incluyen en la aplicación desde el JSON de datos (datos/urls-aip.json),
// que no está versionado en Git; persistencia lo usa cuando no hay URL guardadas.

// Separa una o varias URL escritas en un texto (una por línea o separadas por
// espacios). Ignora líneas vacías y URL repetidas, y conserva el orden.
export function separarUrlsAip(texto: string): string[] {
  const vistas = new Set<string>();
  const urls: string[] = [];
  for (const parte of texto.split(/\s+/)) {
    const url = parte.trim();
    if (url === '' || vistas.has(url)) continue;
    vistas.add(url);
    urls.push(url);
  }
  return urls;
}

export function esUrlAipValida(url: string): boolean {
  try {
    const destino = new URL(url);
    return destino.protocol === 'http:' || destino.protocol === 'https:';
  } catch {
    return false;
  }
}
