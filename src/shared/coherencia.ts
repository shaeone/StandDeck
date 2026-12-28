// Comprobación de coherencia entre el documento del AIP y el aeropuerto seleccionado.
// Evita guardar, por ejemplo, el AIP de LEPA en la carpeta de LEAS.
//
// Los documentos del AIP de ENAIRE identifican al aeropuerto en su cabecera:
//   - HTML: <title>ENAIRE AIP AD 2-LEPA-LESJ PDC 1</title>
//   - PDF: cabecera de página "AD 2-LEMD PDC 1.3"
//   - Nombre del fichero o URL: LE_AD_2_LEMD_PDC_1_en.pdf

const PATRON_AD2 = /\bAD\s*2\s*[-–—]?\s*([A-Z]{4})\b/;
// Sin \b inicial: en "LE_AD_2_LEMD" el guion bajo es carácter de palabra.
const PATRON_NOMBRE_AD2 = /(?:^|[^A-Za-z0-9])AD[_\s-]?2[_\s-]([A-Z]{4})(?![A-Za-z0-9])/i;

function sinEtiquetas(texto: string): string {
  return texto
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

// Busca "AD 2-XXXX" en un texto (título, cabecera de página...).
export function detectarIcaoEnTexto(texto: string): string | null {
  const coincidencia = PATRON_AD2.exec(texto.toUpperCase());
  return coincidencia?.[1] ?? null;
}

// Busca el ICAO del aeropuerto en el título y los encabezados de un HTML.
export function detectarIcaoEnHtml(html: string): string | null {
  const titulo = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1] ?? '';
  const icaoTitulo = detectarIcaoEnTexto(sinEtiquetas(titulo));
  if (icaoTitulo !== null) return icaoTitulo;

  const encabezados = [...html.matchAll(/<h[12][^>]*>([\s\S]*?)<\/h[12]>/gi)]
    .slice(0, 6)
    .map((coincidencia) => sinEtiquetas(coincidencia[1] ?? ''))
    .join('\n');
  return detectarIcaoEnTexto(encabezados);
}

// Busca "AD_2_XXXX" en un nombre de fichero o en una URL.
export function detectarIcaoEnNombre(nombre: string): string | null {
  const coincidencia = PATRON_NOMBRE_AD2.exec(nombre);
  return coincidencia?.[1]?.toUpperCase() ?? null;
}

// Lanza un error claro si el documento identifica a otro aeropuerto.
// Si no se pudo identificar el documento (detectado === null), no hace nada.
export function comprobarIcaoDocumento(seleccionado: string, detectado: string | null): void {
  if (detectado === null) return;
  const esperado = seleccionado.trim().toUpperCase();
  const encontrado = detectado.trim().toUpperCase();
  if (encontrado === esperado) return;
  throw new Error(
    `El documento corresponde a ${encontrado}, pero el aeropuerto seleccionado es ${esperado}. ` +
      `Selecciona ${encontrado} en el selector y vuelve a cargar el AIP. No se ha guardado nada.`,
  );
}
