// Diálogos modales: carga de AIP por URL, importación de GRPlugin y confirmaciones.
import type { AnalisisGrPlugin, AvisoParseo, EstrategiaFusion } from '../shared/types';
import { esUrlAipValida, separarUrlsAip } from '../shared/urls-aip';
import { escaparHtml } from './util';

function obtenerElemento<T extends HTMLElement>(raiz: ParentNode, selector: string): T {
  const elemento = raiz.querySelector<T>(selector);
  if (elemento === null) throw new Error(`Elemento no encontrado en la interfaz: ${selector}`);
  return elemento;
}

// --- Diálogo "Cargar AIP (URL)" ---------------------------------------------

export class DialogoUrl {
  private readonly dialogo: HTMLDialogElement;
  private readonly formulario: HTMLFormElement;
  private readonly entrada: HTMLTextAreaElement;
  private readonly icao: HTMLElement;
  private readonly error: HTMLElement;
  private readonly botonCancelar: HTMLButtonElement;
  private alAceptar: ((urls: string[]) => void) | null = null;

  constructor(dialogo: HTMLDialogElement) {
    this.dialogo = dialogo;
    this.formulario = obtenerElemento<HTMLFormElement>(dialogo, '#form-url');
    this.entrada = obtenerElemento<HTMLTextAreaElement>(dialogo, '#url-aip');
    this.icao = obtenerElemento(dialogo, '#dialogo-url-icao');
    this.error = obtenerElemento(dialogo, '#url-error');
    this.botonCancelar = obtenerElemento<HTMLButtonElement>(dialogo, '#url-cancelar');

    this.botonCancelar.addEventListener('click', () => this.dialogo.close());
    this.formulario.addEventListener('submit', (evento) => {
      evento.preventDefault();
      const urls = separarUrlsAip(this.entrada.value);
      if (urls.length === 0) {
        this.mostrarError('Escribe al menos una URL del AIP');
        return;
      }
      const invalida = urls.findIndex((url) => !esUrlAipValida(url));
      if (invalida !== -1) {
        this.mostrarError(
          urls.length === 1
            ? 'Escribe una URL válida que empiece por http:// o https://'
            : `La URL ${invalida + 1} no es válida; debe empezar por http:// o https://`,
        );
        return;
      }
      const accion = this.alAceptar;
      this.alAceptar = null;
      this.dialogo.close();
      accion?.(urls);
    });
    // Al cerrar con Esc se descarta la acción pendiente.
    this.dialogo.addEventListener('close', () => {
      this.alAceptar = null;
    });
  }

  abrir(
    icao: string,
    alAceptar: (urls: string[]) => void,
    urlsIniciales: readonly string[] = [],
  ): void {
    this.alAceptar = alAceptar;
    this.icao.textContent = icao;
    this.entrada.value = urlsIniciales.join('\n');
    this.mostrarError(null);
    this.dialogo.showModal();
    this.entrada.focus();
    if (urlsIniciales.length > 0) this.entrada.select();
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

// --- Diálogo "Importar GRPlugin" --------------------------------------------

const ESTRATEGIAS: ReadonlyArray<{ valor: EstrategiaFusion; titulo: string; detalle: string }> = [
  {
    valor: 'fusionar',
    titulo: 'Fusionar (recomendado)',
    detalle:
      'Actualiza solo los campos GRPlugin de los stands existentes y añade los nuevos. Conserva los datos del AIP.',
  },
  {
    valor: 'reemplazar',
    titulo: 'Reemplazar',
    detalle:
      'Sustituye todos los stands del aeropuerto por los del fichero. Se pierden los stands que no estén en él.',
  },
  {
    valor: 'solo-nuevos',
    titulo: 'Solo añadir nuevos',
    detalle: 'Añade los stands que no existan. No modifica los que ya existen.',
  },
];

const MAX_AVISOS_LISTADOS = 40;

function listaAvisos(titulo: string, avisos: readonly AvisoParseo[], clase: string): string {
  if (avisos.length === 0) return '';
  const mostrados = avisos.slice(0, MAX_AVISOS_LISTADOS);
  const filas = mostrados
    .map((aviso) => `<li>${escaparHtml(aviso.mensaje)}</li>`)
    .join('');
  const resto =
    avisos.length > mostrados.length
      ? `<li class="grplugin-avisos__mas">… y ${avisos.length - mostrados.length} más</li>`
      : '';
  return `<div class="grplugin-avisos ${clase}">
      <h3>${escaparHtml(titulo)} (${avisos.length})</h3>
      <ul>${filas}${resto}</ul>
    </div>`;
}

export class DialogoGrPlugin {
  private readonly dialogo: HTMLDialogElement;
  private readonly contenido: HTMLElement;
  private readonly error: HTMLElement;
  private readonly botonCancelar: HTMLButtonElement;
  private readonly botonImportar: HTMLButtonElement;
  private alAplicar: ((icaos: string[], estrategia: EstrategiaFusion) => void) | null = null;

  constructor(dialogo: HTMLDialogElement) {
    this.dialogo = dialogo;
    this.contenido = obtenerElemento(dialogo, '#grplugin-contenido');
    this.error = obtenerElemento(dialogo, '#grplugin-error');
    this.botonCancelar = obtenerElemento<HTMLButtonElement>(dialogo, '#grplugin-cancelar');
    this.botonImportar = obtenerElemento<HTMLButtonElement>(dialogo, '#grplugin-importar');

    this.botonCancelar.addEventListener('click', () => this.dialogo.close());
    this.botonImportar.addEventListener('click', () => this.confirmar());
    this.contenido.addEventListener('click', (evento) => {
      const boton = evento.target instanceof Element ? evento.target.closest('button') : null;
      if (boton === null) return;
      if (boton.id === 'grplugin-seleccionar-todo' || boton.id === 'grplugin-deseleccionar-todo') {
        const marcar = boton.id === 'grplugin-seleccionar-todo';
        for (const casilla of this.contenido.querySelectorAll<HTMLInputElement>(
          '#grplugin-icaos input[type="checkbox"]',
        )) {
          casilla.checked = marcar;
        }
      }
    });
    this.dialogo.addEventListener('close', () => {
      this.alAplicar = null;
    });
  }

  abrir(analisis: AnalisisGrPlugin, alAplicar: (icaos: string[], estrategia: EstrategiaFusion) => void): void {
    this.alAplicar = alAplicar;
    this.mostrarError(null);

    const totalStands = analisis.icaos.reduce((suma, entrada) => suma + entrada.cantidad, 0);
    const icaos = analisis.icaos
      .map(
        (entrada) => `<label class="grplugin-icao">
          <input type="checkbox" id="grplugin-icao-${escaparHtml(entrada.icao)}" value="${escaparHtml(entrada.icao)}" checked />
          <span><strong>${escaparHtml(entrada.icao)}</strong> · ${entrada.cantidad} stands</span>
        </label>`,
      )
      .join('');
    const estrategias = ESTRATEGIAS.map(
      (opcion, indice) => `<label class="opcion">
        <input type="radio" name="estrategia" id="grplugin-estrategia-${opcion.valor}" value="${opcion.valor}"${indice === 0 ? ' checked' : ''} />
        <span><strong>${escaparHtml(opcion.titulo)}</strong><small>${escaparHtml(opcion.detalle)}</small></span>
      </label>`,
    ).join('');

    this.contenido.innerHTML = `
      <p class="dialogo__texto">
        <strong>${escaparHtml(analisis.fichero)}</strong> · ${analisis.bloques} bloques STAND ·
        ${totalStands} stands válidos en ${analisis.icaos.length} aeropuertos ·
        ${analisis.avisos.length} avisos · ${analisis.errores.length} errores
      </p>
      <fieldset class="grplugin-grupo">
        <legend>Aeropuertos a importar</legend>
        <div class="grplugin-icaos-barra">
          <button type="button" id="grplugin-seleccionar-todo" class="boton boton--texto">Seleccionar todos</button>
          <button type="button" id="grplugin-deseleccionar-todo" class="boton boton--texto">Deseleccionar todos</button>
        </div>
        <div id="grplugin-icaos" class="grplugin-icaos">${icaos}</div>
      </fieldset>
      <fieldset class="grplugin-grupo">
        <legend>Estrategia de fusión</legend>
        <div class="grplugin-estrategias">${estrategias}</div>
      </fieldset>
      <details class="grplugin-detalle"${analisis.errores.length > 0 ? ' open' : ''}>
        <summary>Avisos y errores del fichero (${analisis.avisos.length + analisis.errores.length})</summary>
        ${listaAvisos('Errores', analisis.errores, 'grplugin-avisos--error')}
        ${listaAvisos('Avisos (líneas no reconocidas)', analisis.avisos, 'grplugin-avisos--aviso')}
      </details>`;

    this.dialogo.showModal();
  }

  private confirmar(): void {
    const seleccionados = [...this.contenido.querySelectorAll<HTMLInputElement>('#grplugin-icaos input[type="checkbox"]:checked')].map(
      (casilla) => casilla.value,
    );
    if (seleccionados.length === 0) {
      this.mostrarError('Marca al menos un aeropuerto para importar');
      return;
    }
    const marcada = this.contenido.querySelector<HTMLInputElement>('input[name="estrategia"]:checked');
    const estrategia = (marcada?.value ?? 'fusionar') as EstrategiaFusion;
    const accion = this.alAplicar;
    this.alAplicar = null;
    this.dialogo.close();
    accion?.(seleccionados, estrategia);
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

// --- Diálogo de confirmación ------------------------------------------------

export interface OpcionesConfirmacion {
  titulo: string;
  mensaje: string;
  textoConfirmar?: string;
  destructivo?: boolean;
  alConfirmar: () => void;
}

export class DialogoConfirmacion {
  private readonly dialogo: HTMLDialogElement;
  private readonly titulo: HTMLElement;
  private readonly mensaje: HTMLElement;
  private readonly botonAceptar: HTMLButtonElement;
  private readonly botonCancelar: HTMLButtonElement;
  private alConfirmar: (() => void) | null = null;

  constructor(dialogo: HTMLDialogElement) {
    this.dialogo = dialogo;
    this.titulo = obtenerElemento(dialogo, '#confirmar-titulo');
    this.mensaje = obtenerElemento(dialogo, '#confirmar-mensaje');
    this.botonAceptar = obtenerElemento<HTMLButtonElement>(dialogo, '#confirmar-aceptar');
    this.botonCancelar = obtenerElemento<HTMLButtonElement>(dialogo, '#confirmar-cancelar');

    this.botonCancelar.addEventListener('click', () => this.dialogo.close());
    this.botonAceptar.addEventListener('click', () => {
      const accion = this.alConfirmar;
      this.alConfirmar = null;
      this.dialogo.close();
      accion?.();
    });
    // Al cerrar con Esc se descarta la acción pendiente.
    this.dialogo.addEventListener('close', () => {
      this.alConfirmar = null;
    });
  }

  abrir(opciones: OpcionesConfirmacion): void {
    this.alConfirmar = opciones.alConfirmar;
    this.titulo.textContent = opciones.titulo;
    this.mensaje.textContent = opciones.mensaje;
    this.botonAceptar.textContent = opciones.textoConfirmar ?? 'Confirmar';
    this.botonAceptar.className = `boton ${opciones.destructivo === true ? 'boton--peligro' : 'boton--primario'}`;
    this.dialogo.showModal();
    // En acciones destructivas el foco inicial queda en Cancelar.
    this.botonCancelar.focus();
  }
}
