// Búsqueda rápida de stands por designador.
import type { Stand } from './types';

// Devuelve los stands cuyo designador contiene el texto, sin distinguir
// mayúsculas. Ordena primero la coincidencia exacta, luego los que empiezan
// por el texto y después el resto, con orden natural (A2 antes que A10).
export function buscarStandsPorDesignador(stands: readonly Stand[], texto: string): Stand[] {
  const buscado = texto.trim().toUpperCase();
  if (buscado === '') return [];
  const puntuacion = (stand: Stand): number => {
    const designador = stand.designador.toUpperCase();
    if (designador === buscado) return 0;
    if (designador.startsWith(buscado)) return 1;
    return 2;
  };
  return stands
    .filter((stand) => stand.designador.toUpperCase().includes(buscado))
    .sort((a, b) => {
      const porPuntuacion = puntuacion(a) - puntuacion(b);
      if (porPuntuacion !== 0) return porPuntuacion;
      const porDesignador = a.designador.localeCompare(b.designador, 'es', {
        numeric: true,
        sensitivity: 'base',
      });
      return porDesignador !== 0 ? porDesignador : a.id.localeCompare(b.id);
    });
}
