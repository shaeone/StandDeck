// Paneles de historial, salud del aeropuerto y restauración de originales.
import type {
  EntradaHistorial,
  MovimientoHistorial,
  TipoMovimientoHistorial,
} from '../shared/types';
import type { FuenteOriginal } from '../shared/originales';
import type { ProblemaSalud } from '../shared/salud';
import { escaparHtml } from './util';

function obtenerElemento<T extends HTMLElement>(raiz: ParentNode, selector: string): T {
  const elemento = raiz.querySelector<T>(selector);
  if (elemento === null) throw new Error(`Elemento no encontrado en la interfaz: ${selector}`);
  return elemento;
}

function formatearFecha(fecha: string): string {
  const valor = new Date(fecha);
  if (Number.isNaN(valor.getTime())) return fecha;
  return valor.toLocaleString('es-ES', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

// --- Historial de cambios ---------------------------------------------------

const ETIQUETA_MOVIMIENTO: Record<TipoMovimientoHistorial, string> = {
  guardado: 'Guardado',
  deshecho: 'Deshecho',
  restaurado: 'Restaurado',
};

export class DialogoHistorial {
  private readonly dialogo: HTMLDialogElement;
  private readonly lista: HTMLElement;
  private readonly vacio: HTMLElement;
  private readonly movimientos: HTMLElement;
  private readonly movimientosVacio: HTMLElement;
  private readonly error: HTMLElement;
  private readonly botonDeshacer: HTMLButtonElement;
  private readonly botonEliminar: HTMLButtonElement;
  private alRestaurar: ((id: string) => Promise<string | null>) | null = null;
  private alDeshacer: (() => Promise<string | null>) | null = null;
  private alEliminar: (() => Promise<string | null>) | null = null;
  private ocupado = false;

  constructor(dialogo: HTMLDialogElement) {
    this.dialogo = dialogo;
    this.lista = obtenerElemento(dialogo, '#historial-lista');
    this.vacio = obtenerElemento(dialogo, '#historial-vacio');
    this.movimientos = obtenerElemento(dialogo, '#historial-movimientos');
    this.movimientosVacio = obtenerElemento(dialogo, '#historial-movimientos-vacio');
    this.error = obtenerElemento(dialogo, '#historial-error');
    this.botonDeshacer = obtenerElemento<HTMLButtonElement>(dialogo, '#historial-deshacer');
    this.botonEliminar = obtenerElemento<HTMLButtonElement>(dialogo, '#historial-eliminar');
    obtenerElemento<HTMLButtonElement>(dialogo, '#historial-cerrar').addEventListener('click', () =>
      this.dialogo.close(),
    );

    this.lista.addEventListener('click', (evento) => {
      const boton = evento.target instanceof Element ? evento.target.closest('button[data-id]') : null;
      const id = boton?.getAttribute('data-id') ?? '';
      if (boton === null || id === '') return;
      void this.ejecutar(() => this.alRestaurar?.(id) ?? Promise.resolve('Historial no disponible'));
    });
    this.botonDeshacer.addEventListener('click', () => {
      void this.ejecutar(() => this.alDeshacer?.() ?? Promise.resolve('Historial no disponible'));
    });
    this.botonEliminar.addEventListener('click', () => {
      void this.ejecutar(() => this.alEliminar?.() ?? Promise.resolve('Historial no disponible'));
    });
    this.dialogo.addEventListener('close', () => {
      this.alRestaurar = null;
      this.alDeshacer = null;
      this.alEliminar = null;
    });
  }

  abrir(
    icao: string,
    entradas: readonly EntradaHistorial[],
    movimientos: readonly MovimientoHistorial[],
    alRestaurar: (id: string) => Promise<string | null>,
    alDeshacer: () => Promise<string | null>,
    alEliminar: () => Promise<string | null>,
  ): void {
    this.alRestaurar = alRestaurar;
    this.alDeshacer = alDeshacer;
    this.alEliminar = alEliminar;
    this.mostrarError(null);
    this.dialogo.dataset['icao'] = icao;
    this.actualizar(entradas, movimientos);
    this.dialogo.showModal();
  }

  abierto(): boolean {
    return this.dialogo.open;
  }

  actualizar(
    entradas: readonly EntradaHistorial[],
    movimientos: readonly MovimientoHistorial[] = [],
  ): void {
    this.botonDeshacer.disabled = this.ocupado || entradas.length === 0;
    this.botonEliminar.disabled = this.ocupado || (entradas.length === 0 && movimientos.length === 0);
    this.vacio.hidden = entradas.length > 0;
    this.lista.innerHTML = entradas
      .map(
        (entrada) => `<article class="historial-entrada">
          <div class="historial-entrada__datos">
            <strong>${escaparHtml(formatearFecha(entrada.fecha))}</strong>
            <span class="historial-entrada__motivo">${escaparHtml(entrada.motivo)}</span>
            <small>${entrada.stands} stand${entrada.stands === 1 ? '' : 's'} en esta copia</small>
          </div>
          <button type="button" class="boton boton--secundario boton--compacto" data-id="${escaparHtml(entrada.id)}"${this.ocupado ? ' disabled' : ''}>Restaurar</button>
        </article>`,
      )
      .join('');
    this.movimientosVacio.hidden = movimientos.length > 0;
    this.movimientos.innerHTML = movimientos
      .map(
        (movimiento) => `<li class="historial-movimiento historial-movimiento--${movimiento.tipo}">
          <span class="historial-movimiento__tipo">${ETIQUETA_MOVIMIENTO[movimiento.tipo]}</span>
          <div class="historial-movimiento__datos">
            <span class="historial-movimiento__motivo">${escaparHtml(movimiento.motivo)}</span>
            <small>${escaparHtml(formatearFecha(movimiento.fecha))} · ${movimiento.stands} stand${movimiento.stands === 1 ? '' : 's'}</small>
          </div>
        </li>`,
      )
      .join('');
  }

  mostrarError(mensaje: string | null): void {
    if (mensaje === null) {
      this.error.hidden = true;
      this.error.textContent = '';
    } else {
      this.error.textContent = mensaje;
      this.error.hidden = false;
    }
  }

  private async ejecutar(operacion: () => Promise<string | null>): Promise<void> {
    if (this.ocupado) return;
    this.ocupado = true;
    this.mostrarError(null);
    this.botonDeshacer.disabled = true;
    this.botonEliminar.disabled = true;
    for (const boton of this.lista.querySelectorAll<HTMLButtonElement>('button[data-id]')) {
      boton.disabled = true;
    }
    try {
      const error = await operacion();
      if (error !== null) this.mostrarError(error);
    } catch (error) {
      this.mostrarError(error instanceof Error ? error.message : String(error));
    } finally {
      this.ocupado = false;
      for (const boton of this.lista.querySelectorAll<HTMLButtonElement>('button[data-id]')) {
        boton.disabled = false;
      }
      this.botonDeshacer.disabled = this.lista.children.length === 0;
      this.botonEliminar.disabled =
        this.lista.children.length === 0 && this.movimientos.children.length === 0;
    }
  }
}

// --- Salud del aeropuerto ---------------------------------------------------

const MAX_PROBLEMAS_LISTADOS = 400;

export class DialogoSalud {
  private readonly dialogo: HTMLDialogElement;
  private readonly resumen: HTMLElement;
  private readonly lista: HTMLElement;
  private alEditar: ((standId: string) => void) | null = null;

  constructor(dialogo: HTMLDialogElement) {
    this.dialogo = dialogo;
    this.resumen = obtenerElemento(dialogo, '#salud-resumen');
    this.lista = obtenerElemento(dialogo, '#salud-lista');
    obtenerElemento<HTMLButtonElement>(dialogo, '#salud-cerrar').addEventListener('click', () =>
      this.dialogo.close(),
    );
    this.lista.addEventListener('click', (evento) => {
      const boton =
        evento.target instanceof Element ? evento.target.closest('button[data-stand-id]') : null;
      const id = boton?.getAttribute('data-stand-id') ?? '';
      if (boton === null || id === '') return;
      const accion = this.alEditar;
      this.dialogo.close();
      accion?.(id);
    });
    this.dialogo.addEventListener('close', () => {
      this.alEditar = null;
    });
  }

  abrir(
    problemas: readonly ProblemaSalud[],
    alEditar: (standId: string) => void,
    avisoPrevio = '',
  ): void {
    this.alEditar = alEditar;
    const errores = problemas.filter((problema) => problema.severidad === 'error').length;
    const avisos = problemas.length - errores;
    if (problemas.length === 0) {
      this.resumen.textContent = 'Sin problemas detectados: el aeropuerto está listo para exportar.';
    } else {
      const prefijo = avisoPrevio === '' ? '' : `${avisoPrevio} `;
      this.resumen.textContent = `${prefijo}${errores} error${errores === 1 ? '' : 'es'} y ${avisos} aviso${avisos === 1 ? '' : 's'}. Los errores impiden exportar; los avisos conviene revisarlos.`;
    }
    const mostrados = problemas.slice(0, MAX_PROBLEMAS_LISTADOS);
    const resto =
      problemas.length > mostrados.length
        ? `<p class="dialogo__pista">… y ${problemas.length - mostrados.length} problemas más.</p>`
        : '';
    this.lista.innerHTML =
      mostrados
        .map(
          (problema) => `<article class="salud-item salud-item--${problema.severidad}">
            <span class="salud-item__severidad">${problema.severidad === 'error' ? 'Error' : 'Aviso'}</span>
            <div class="salud-item__datos">
              <strong>${escaparHtml(problema.designador || '—')}</strong>
              <span>${escaparHtml(problema.mensaje)}</span>
            </div>
            <button type="button" class="boton boton--secundario boton--compacto" data-stand-id="${escaparHtml(problema.standId)}">Editar stand</button>
          </article>`,
        )
        .join('') + resto;
    this.dialogo.showModal();
  }
}

// --- Restaurar valores originales ------------------------------------------

export class DialogoRestaurarOriginales {
  private readonly dialogo: HTMLDialogElement;
  private readonly subtitulo: HTMLElement;
  private readonly checkAip: HTMLInputElement;
  private readonly checkGrplugin: HTMLInputElement;
  private readonly error: HTMLElement;
  private alConfirmar: ((fuentes: FuenteOriginal[]) => void) | null = null;

  constructor(dialogo: HTMLDialogElement) {
    this.dialogo = dialogo;
    this.subtitulo = obtenerElemento(dialogo, '#restaurar-subtitulo');
    this.error = obtenerElemento(dialogo, '#restaurar-error');
    this.checkAip = obtenerElemento<HTMLInputElement>(dialogo, '#restaurar-aip');
    this.checkGrplugin = obtenerElemento<HTMLInputElement>(dialogo, '#restaurar-grplugin');
    obtenerElemento<HTMLButtonElement>(dialogo, '#restaurar-cancelar').addEventListener('click', () =>
      this.dialogo.close(),
    );
    obtenerElemento<HTMLFormElement>(dialogo, '#form-restaurar').addEventListener('submit', (evento) => {
      evento.preventDefault();
      this.confirmar();
    });
    for (const casilla of [this.checkAip, this.checkGrplugin]) {
      casilla.addEventListener('change', () => this.mostrarError(null));
    }
    this.dialogo.addEventListener('close', () => {
      this.alConfirmar = null;
    });
  }

  abrir(
    icao: string,
    cantidadVisibles: number,
    conAip: number,
    conGrplugin: number,
    alConfirmar: (fuentes: FuenteOriginal[]) => void,
  ): void {
    this.alConfirmar = alConfirmar;
    this.subtitulo.textContent =
      `Se restaurarán los valores originales en los ${cantidadVisibles} stands visibles de ${icao}. ` +
      'Solo cambian los campos que difieran del original; los que no tengan original se dejan igual.';
    this.checkAip.disabled = conAip === 0;
    this.checkGrplugin.disabled = conGrplugin === 0;
    this.checkAip.checked = conAip > 0;
    this.checkGrplugin.checked = conGrplugin > 0;
    this.checkAip.parentElement?.classList.toggle('opcion--deshabilitada', conAip === 0);
    this.checkGrplugin.parentElement?.classList.toggle('opcion--deshabilitada', conGrplugin === 0);
    this.mostrarError(null);
    this.dialogo.showModal();
  }

  private confirmar(): void {
    const fuentes: FuenteOriginal[] = [];
    if (this.checkAip.checked && !this.checkAip.disabled) fuentes.push('aip');
    if (this.checkGrplugin.checked && !this.checkGrplugin.disabled) fuentes.push('grplugin');
    if (fuentes.length === 0) {
      this.mostrarError('Marca al menos un grupo de campos con original disponible.');
      return;
    }
    const accion = this.alConfirmar;
    this.alConfirmar = null;
    this.dialogo.close();
    accion?.(fuentes);
  }

  private mostrarError(mensaje: string | null): void {
    if (mensaje === null) {
      this.error.hidden = true;
      this.error.textContent = '';
    } else {
      this.error.textContent = mensaje;
      this.error.hidden = false;
    }
  }
}
