// Utilidades genéricas del renderer.

export function escaparHtml(texto: string): string {
  return texto.replace(/[&<>"']/g, (caracter) => {
    switch (caracter) {
      case '&':
        return '&amp;';
      case '<':
        return '&lt;';
      case '>':
        return '&gt;';
      case '"':
        return '&quot;';
      default:
        return '&#39;';
    }
  });
}

export function mensajeDeError(error: unknown): string {
  const bruto = error instanceof Error ? error.message : String(error);
  // Electron envuelve los errores de ipcRenderer.invoke: se quita ese prefijo.
  return bruto.replace(/^Error invoking remote method '[^']+':\s*(?:Error:\s*)?/, '');
}
