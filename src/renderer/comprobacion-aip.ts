// Diálogo con el resultado de comprobar los cambios del AIP de todos los
// aeropuertos a la vez. Cada aeropuerto con cambios tiene un botón «Revisar» que
// abre su revisión normal (recarga el AIP y muestra el diálogo de revisión).
import type {
  EstadoComprobacionAip,
  ResultadoComprobacionAip,
  ResultadoComprobacionAipTodos,
} from '../shared/types';
import { escaparHtml } from './util';

function obtenerElemento<T extends HTMLElement>(raiz: ParentNode, selector: string): T {
  const elemento = raiz.querySelector<T>(selector);
  if (elemento === null) throw new Error(`Elemento no encontrado en la interfaz: ${selector}`);
  return elemento;
}

const GRUPOS: ReadonlyArray<{ estado: EstadoComprobacionAip; titulo: string }> = [
  { estado: 'cambios', titulo: 'Con cambios' },
  { estado: 'sin-cambios', titulo: 'Sin cambios' },
  { estado: 'sin-url', titulo: 'Sin URL del AIP recordada' },
  { estado: 'sin-datos', titulo: 'Sin stands guardados' },
  { estado: 'error', titulo: 'Errores' },
];

const ETIQUETA_ESTADO: Record<EstadoComprobacionAip, string> = {
  cambios: 'Con cambios',
  'sin-cambios': 'Sin cambios',
  'sin-url': 'Sin URL',
  'sin-datos': 'Sin datos',
  error: 'Error',
};

export class DialogoComprobacionAip {
  private readonly dialogo: HTMLDialogElement;
  private readonly resumen: HTMLElement;
  private readonly lista: HTMLElement;
  private alRevisar: ((icao: string) => void) | null = null;

  constructor(dialogo: HTMLDialogElement) {
    this.dialogo = dialogo;
    this.resumen = obtenerElemento(dialogo, '#comprobacion-resumen');
    this.lista = obtenerElemento(dialogo, '#comprobacion-lista');
    obtenerElemento<HTMLButtonElement>(dialogo, '#comprobacion-cerrar').addEventListener('click', () =>
      this.dialogo.close(),
    );
    this.lista.addEventListener('click', (evento) => {
      const boton = evento.target instanceof Element ? evento.target.closest('button[data-icao]') : null;
      const icao = boton?.getAttribute('data-icao') ?? '';
      if (boton === null || icao === '') return;
      const accion = this.alRevisar;
      this.alRevisar = null;
      this.dialogo.close();
      accion?.(icao);
    });
    this.dialogo.addEventListener('close', () => {
      this.alRevisar = null;
    });
  }

  abrir(resultado: ResultadoComprobacionAipTodos, alRevisar: (icao: string) => void): void {
    this.alRevisar = alRevisar;
    const items = resultado.resultados;
    const cuantos = (estado: EstadoComprobacionAip): number =>
      items.filter((item) => item.estado === estado).length;

    this.resumen.textContent =
      `Se han comprobado ${items.length} aeropuerto${items.length === 1 ? '' : 's'} sin modificar ningún dato: ` +
      `${cuantos('cambios')} con cambios, ${cuantos('sin-cambios')} sin cambios, ${cuantos('error')} con error, ` +
      `${cuantos('sin-url')} sin URL recordada y ${cuantos('sin-datos')} sin datos. ` +
      'Pulsa «Revisar» en un aeropuerto con cambios para abrir su revisión y elegir qué aplicar.';

    const secciones = GRUPOS.map((grupo) => {
      const delGrupo = items.filter((item) => item.estado === grupo.estado);
      if (delGrupo.length === 0) return '';
      const filas = delGrupo
        .map((item: ResultadoComprobacionAip) => {
          const fir = item.fir === null ? '' : `FIR ${item.fir} · `;
          return `<article class="comprobacion-item comprobacion-item--${item.estado}">
            <span class="comprobacion-item__estado">${ETIQUETA_ESTADO[item.estado]}</span>
            <div class="comprobacion-item__datos">
              <strong>${escaparHtml(item.icao)} — ${escaparHtml(item.nombre)}</strong>
              <small>${fir}${item.stands > 0 ? `${item.stands} stands guardados · ` : ''}${escaparHtml(item.mensaje)}</small>
            </div>
            ${
              item.estado === 'cambios'
                ? `<button type="button" class="boton boton--primario boton--compacto" data-icao="${escaparHtml(item.icao)}">Revisar</button>`
                : ''
            }
          </article>`;
        })
        .join('');
      return `<section class="comprobacion-grupo">
        <h3>${grupo.titulo} (${delGrupo.length})</h3>
        ${filas}
      </section>`;
    }).join('');

    this.lista.innerHTML = secciones;
    this.dialogo.showModal();
  }
}
