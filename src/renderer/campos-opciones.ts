// Opciones circulares seleccionables (casillas o radios) con su leyenda.
// Se usan en el editor individual y en la edición masiva.
import {
  CODIGOS_OACI,
  ETIQUETA_CODIGO_OACI,
  ETIQUETA_PRIORIDAD,
  PRIORIDADES,
} from '../shared/defaults';
import { escaparHtml } from './util';

export interface OpcionCirculo {
  valor: string;
  texto: string; // texto dentro del círculo
  significado: string; // leyenda sin el prefijo "valor · "
  titulo: string; // título completo del círculo
}

function separarEtiqueta(prefijo: string, etiqueta: string): { significado: string; titulo: string } {
  const inicio = `${prefijo} · `;
  return {
    significado: etiqueta.startsWith(inicio) ? etiqueta.slice(inicio.length) : etiqueta,
    titulo: etiqueta,
  };
}

export function opcionesDeLetras(
  letras: readonly string[],
  etiquetas: Record<string, string>,
): OpcionCirculo[] {
  return letras.map((letra) => {
    const etiqueta = etiquetas[letra] ?? letra;
    return { valor: letra, texto: letra, ...separarEtiqueta(letra, etiqueta) };
  });
}

export function opcionesDeCodigo(): OpcionCirculo[] {
  const sinCodigo: OpcionCirculo = {
    valor: '',
    texto: '—',
    significado: 'Sin código',
    titulo: '— · Sin código',
  };
  return [
    sinCodigo,
    ...CODIGOS_OACI.map((letra) => {
      const etiqueta = ETIQUETA_CODIGO_OACI[letra] ?? letra;
      return { valor: letra, texto: letra, ...separarEtiqueta(letra, etiqueta) };
    }),
  ];
}

export function opcionesDePrioridad(): OpcionCirculo[] {
  return PRIORIDADES.map((valor) => {
    const clave = String(valor);
    const signo = valor > 0 ? `+${valor}` : valor < 0 ? `−${Math.abs(valor)}` : '0';
    const etiqueta = ETIQUETA_PRIORIDAD[clave] ?? signo;
    const { significado, titulo } = separarEtiqueta(signo, etiqueta);
    return { valor: clave, texto: signo, significado, titulo };
  });
}

function sufijoIdOpcion(valor: string): string {
  if (valor === '') return 'vacio';
  if (valor.startsWith('-')) return `menos${valor.slice(1)}`;
  if (valor.startsWith('+')) return `mas${valor.slice(1)}`;
  return valor;
}

export interface AjustesOpcionesCirculos {
  deshabilitado?: boolean;
  seleccionados?: readonly string[];
  ariaLabel?: string;
}

// Devuelve la fila de círculos (checkbox si es multiple, radio si es unica) y,
// justo debajo, la leyenda de cada opción.
export function htmlOpcionesCirculos(
  idBase: string,
  tipo: 'multiple' | 'unica',
  opciones: readonly OpcionCirculo[],
  ajustes: AjustesOpcionesCirculos = {},
): string {
  const seleccionados = new Set(ajustes.seleccionados ?? []);
  const deshabilitado = ajustes.deshabilitado === true ? ' disabled' : '';
  const aria =
    ajustes.ariaLabel !== undefined && ajustes.ariaLabel.trim() !== ''
      ? ` aria-label="${escaparHtml(ajustes.ariaLabel)}"`
      : '';
  const controles = opciones
    .map((opcion) => {
      const id = `${idBase}-${sufijoIdOpcion(opcion.valor)}`;
      const atributos =
        tipo === 'multiple'
          ? `type="checkbox" id="${id}" data-grupo="${idBase}" value="${escaparHtml(opcion.valor)}"`
          : `type="radio" id="${id}" name="${idBase}" value="${escaparHtml(opcion.valor)}"`;
      const marcado = seleccionados.has(opcion.valor) ? ' checked' : '';
      return `<label class="editor-opcion" title="${escaparHtml(opcion.titulo)}"><input ${atributos}${deshabilitado}${marcado} aria-label="${escaparHtml(opcion.titulo)}" /><span class="editor-opcion__circulo">${escaparHtml(opcion.texto)}</span></label>`;
    })
    .join('');
  const leyenda = opciones
    .map(
      (opcion) =>
        `<li><strong>${escaparHtml(opcion.texto)}</strong> ${escaparHtml(opcion.significado)}</li>`,
    )
    .join('');
  return `<div class="editor-opciones" role="group"${aria}>${controles}</div>
  <ul class="editor-opciones__leyenda">${leyenda}</ul>`;
}
