// Ganchos del modo diagnóstico (STANDDECK_DIAGNOSTICO=1). En uso normal no hacen nada.
//
// En modo diagnóstico se pueden sustituir los diálogos de archivo por rutas fijas:
//   STANDDECK_DIAGNOSTICO_AIP=<ruta.html|pdf>[;<ruta>...] → "Cargar AIP (archivo)"
//   STANDDECK_DIAGNOSTICO_GRPLUGIN=<ruta.txt>              → "Importar GRPlugin"
//   STANDDECK_DIAGNOSTICO_CARPETA_EXPORTACION=<carpeta>   → carpeta de exportación (se guarda como configuración)

export function modoDiagnosticoActivo(): boolean {
  return process.env['STANDDECK_DIAGNOSTICO'] === '1';
}

export function rutaDeDiagnostico(tipo: 'aip' | 'grplugin'): string | null {
  if (!modoDiagnosticoActivo()) return null;
  const variable =
    tipo === 'aip' ? process.env['STANDDECK_DIAGNOSTICO_AIP'] : process.env['STANDDECK_DIAGNOSTICO_GRPLUGIN'];
  if (variable === undefined || variable.trim() === '') return null;
  return variable;
}

// Lista de rutas de diagnóstico separadas por ";". Para AIP admite varios archivos.
export function rutasDeDiagnostico(tipo: 'aip' | 'grplugin'): string[] | null {
  const variable = rutaDeDiagnostico(tipo);
  if (variable === null) return null;
  const rutas = variable
    .split(';')
    .map((ruta) => ruta.trim())
    .filter((ruta) => ruta !== '');
  return rutas.length === 0 ? null : rutas;
}
