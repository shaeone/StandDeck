// Lista tabular de stands: ordenación por cabecera, selección de filas y sincronización con el mapa.
import type { Stand } from '../shared/types';
import { tieneCoordenadas } from '../shared/coords';
import { ETIQUETA_PRIORIDAD, ETIQUETA_SALIDA } from '../shared/defaults';
import { designadoresIncompatibles } from '../shared/grplugin';
import { escaparHtml } from './util';

export type CampoOrden =
  | 'designador'
  | 'rampa'
  | 'maxAcft'
  | 'salida'
  | 'use'
  | 'prioridad'
  | 'incompatibilidades';

export interface Orden {
  campo: CampoOrden;
  direccion: 'asc' | 'desc';
}

export interface ElementosLista {
  cuerpo: HTMLTableSectionElement;
  tabla: HTMLTableElement;
  contador: HTMLElement;
  vacia: HTMLElement;
  cabeceras: NodeListOf<HTMLTableCellElement>;
}

export interface OpcionesLista {
  onSeleccion: (id: string, ctrlOMeta: boolean, shift: boolean) => void;
  onOrdenar: (campo: CampoOrden) => void;
  onSeleccionarEnMapa: (id: string) => void;
  onAlternarActivo: (id: string) => void;
  onEditar: (id: string) => void;
  onEliminar: (id: string) => void;
  onContextMenu: (id: string, evento: MouseEvent) => void;
}

const CAMPOS_ORDEN: readonly CampoOrden[] = [
  'designador',
  'rampa',
  'maxAcft',
  'salida',
  'use',
  'prioridad',
  'incompatibilidades',
];

function textoPrioridad(prioridad: number): string {
  return prioridad > 0 ? `+${prioridad}` : String(prioridad);
}

export function esCampoOrden(valor: string | undefined): valor is CampoOrden {
  return valor !== undefined && (CAMPOS_ORDEN as readonly string[]).includes(valor);
}

export class ListaStands {
  private readonly elementos: ElementosLista;
  private readonly opciones: OpcionesLista;

  constructor(elementos: ElementosLista, opciones: OpcionesLista) {
    this.elementos = elementos;
    this.opciones = opciones;

    // Delegación de eventos: las filas se regeneran en cada render.
    elementos.cuerpo.addEventListener('click', (evento) => {
      const objetivo = evento.target instanceof Element ? evento.target : null;
      // Los botones de la fila no seleccionan: activan, eligen posición, editan o piden confirmación.
      const botonActivo = objetivo?.closest('[data-accion="alternar-activo"]') ?? null;
      if (botonActivo !== null) {
        const idActivo = this.idDeFila(botonActivo);
        if (idActivo !== null) {
          evento.stopPropagation();
          this.opciones.onAlternarActivo(idActivo);
          return;
        }
      }
      const botonMapa = objetivo?.closest('[data-accion="seleccionar-en-mapa"]') ?? null;
      if (botonMapa !== null) {
        const idMapa = this.idDeFila(botonMapa);
        if (idMapa !== null) {
          evento.stopPropagation();
          this.opciones.onSeleccionarEnMapa(idMapa);
          return;
        }
      }
      if (objetivo?.closest('[data-accion="editar"]') != null) {
        const idEditar = this.idDeFila(objetivo);
        if (idEditar !== null) {
          evento.stopPropagation();
          this.opciones.onEditar(idEditar);
          return;
        }
      }
      if (objetivo?.closest('[data-accion="eliminar"]') != null) {
        const idEliminar = this.idDeFila(objetivo);
        if (idEliminar !== null) {
          evento.stopPropagation();
          this.opciones.onEliminar(idEliminar);
          return;
        }
      }
      const id = this.idDeFila(evento.target);
      if (id !== null) {
        this.opciones.onSeleccion(id, evento.ctrlKey || evento.metaKey, evento.shiftKey);
      }
    });
    // Botón derecho sobre una fila: menú para editar los stands seleccionados.
    elementos.cuerpo.addEventListener('contextmenu', (evento) => {
      const id = this.idDeFila(evento.target);
      if (id === null) return;
      evento.preventDefault();
      this.opciones.onContextMenu(id, evento);
    });
    // Doble clic en una fila abre la edición del stand.
    elementos.cuerpo.addEventListener('dblclick', (evento) => {
      const objetivo = evento.target instanceof Element ? evento.target : null;
      if (objetivo?.closest('button') != null) return;
      const id = this.idDeFila(evento.target);
      if (id !== null) this.opciones.onEditar(id);
    });
    elementos.cuerpo.addEventListener('keydown', (evento) => {
      if (evento.key !== 'Enter' && evento.key !== ' ') return;
      const id = this.idDeFila(evento.target);
      if (id === null) return;
      evento.preventDefault();
      this.opciones.onSeleccion(id, false, false);
    });

    for (const cabecera of elementos.cabeceras) {
      cabecera.addEventListener('click', () => {
        const campo = cabecera.dataset['campo'];
        if (esCampoOrden(campo)) this.opciones.onOrdenar(campo);
      });
    }
  }

  render(
    filas: readonly Stand[],
    total: number,
    seleccionados: ReadonlySet<string>,
    seleccionadoId: string | null,
    orden: Orden,
    mensajeVacio?: string,
    alertas?: ReadonlyMap<string, 'error' | 'aviso'>,
  ): void {
    const { cuerpo, tabla, contador, vacia, cabeceras } = this.elementos;

    contador.textContent = total === 0 ? 'Sin stands' : `Mostrando ${filas.length} de ${total} stands`;

    const hayFilas = filas.length > 0;
    tabla.hidden = !hayFilas;
    vacia.hidden = hayFilas;
    vacia.classList.remove('lista-vacia--error');

    if (!hayFilas) {
      cuerpo.innerHTML = '';
      vacia.textContent =
        total > 0
          ? 'Ningún stand coincide con los filtros actuales.'
          : (mensajeVacio ?? 'No hay stands cargados.');
    } else {
      cuerpo.innerHTML = filas
        .map((stand) =>
          this.filaHtml(
            stand,
            seleccionados.has(stand.id),
            stand.id === seleccionadoId,
            alertas?.get(stand.id),
          ),
        )
        .join('');
      cuerpo
        .querySelector<HTMLTableRowElement>('tr.seleccionada--principal')?.scrollIntoView({ block: 'nearest' });
    }

    for (const cabecera of cabeceras) {
      const campo = cabecera.dataset['campo'];
      const activa = campo === orden.campo;
      cabecera.classList.toggle('ordenada', activa);
      cabecera.setAttribute(
        'aria-sort',
        activa ? (orden.direccion === 'asc' ? 'ascending' : 'descending') : 'none',
      );
      const indicador = cabecera.querySelector<HTMLElement>('.indicador');
      if (indicador) indicador.textContent = activa ? (orden.direccion === 'asc' ? '▲' : '▼') : '↕';
    }
  }

  private idDeFila(objetivo: EventTarget | null): string | null {
    if (!(objetivo instanceof Element)) return null;
    const fila = objetivo.closest<HTMLTableRowElement>('tr[data-id]');
    return fila?.dataset['id'] ?? null;
  }

  private filaHtml(
    stand: Stand,
    seleccionada: boolean,
    principal: boolean,
    alerta: 'error' | 'aviso' | undefined,
  ): string {
    const activo = stand.activo !== false;
    const clases = [
      seleccionada ? 'seleccionada' : '',
      principal ? 'seleccionada--principal' : '',
      alerta !== undefined ? `fila--alerta fila--alerta--${alerta}` : '',
      activo ? '' : 'fila--inactiva',
    ]
      .filter((clase) => clase !== '')
      .join(' ');
    const claseHtml = clases === '' ? '' : ` class="${clases}"`;
    const incompatibles = designadoresIncompatibles(stand);
    const incompat =
      incompatibles.length > 0
        ? escaparHtml(incompatibles.join(', '))
        : '<span class="vacio">—</span>';
    const tituloSalida = stand.salida === 'ambas' ? ' title="Salida autónoma y remolcada posibles"' : '';
    const uso = stand.use !== '' ? escaparHtml(stand.use) : '<span class="vacio">—</span>';
    const tituloPrioridad = ETIQUETA_PRIORIDAD[String(stand.priority)] ?? '';
    const botonMapa = !tieneCoordenadas(stand)
      ? `<button type="button" class="boton-mapa-posicion" data-accion="seleccionar-en-mapa" title="Elige la posición de este stand haciendo clic en el mapa" aria-label="Seleccionar en mapa la posición del stand ${escaparHtml(stand.designador)}">Seleccionar en mapa</button>`
      : '';
    const botonActivo = `<button type="button" class="boton-activo${activo ? '' : ' boton-activo--inactivo'}" data-accion="alternar-activo" aria-pressed="${activo ? 'true' : 'false'}" title="${activo ? 'Desactivar stand: se ve en el mapa, pero no se exporta a GRPlugin' : 'Activar stand para exportarlo a GRPlugin'}" aria-label="${activo ? 'Desactivar' : 'Activar'} stand ${escaparHtml(stand.designador)}">${activo ? 'Activo' : 'Inactivo'}</button>`;
    return `<tr data-id="${escaparHtml(stand.id)}" tabindex="0" aria-selected="${seleccionada}"${claseHtml}>
      <td class="col-designador">${escaparHtml(stand.designador)}</td>
      <td>${escaparHtml(stand.rampa || '—')}</td>
      <td>${escaparHtml(stand.maxAcft || '—')}</td>
      <td><span class="salida salida--${stand.salida}"${tituloSalida}>${ETIQUETA_SALIDA[stand.salida]}</span></td>
      <td class="col-use">${uso}</td>
      <td class="col-prioridad" title="${escaparHtml(tituloPrioridad)}">${textoPrioridad(stand.priority)}</td>
      <td class="col-incompat">${incompat}</td>
      <td class="col-acciones"><span class="acciones-fila">${botonActivo}${botonMapa}<button type="button" class="boton-editar" data-accion="editar" title="Editar stand (doble clic)" aria-label="Editar stand ${escaparHtml(stand.designador)}">✎</button><button type="button" class="boton-eliminar" data-accion="eliminar" title="Eliminar stand (Supr)" aria-label="Eliminar stand ${escaparHtml(stand.designador)}">✕</button></span></td>
    </tr>`;
  }
}
