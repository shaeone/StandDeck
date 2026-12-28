// Diálogo de edición masiva (Fase 4): campos comunes aplicables a varios stands.
// Solo se envían al guardado los campos marcados; el resto se conserva.
import type { RestriccionSchengen, Salida, Stand } from '../shared/types';
import type { AircraftDatabase } from '../shared/aircraft-db';
import {
  CATEGORIAS_WTC,
  ETIQUETA_SALIDA,
  ETIQUETA_SCHENGEN,
  ETIQUETA_USO,
  ETIQUETA_WTC,
  RESTRICCIONES_SCHENGEN,
  SALIDAS,
  USOS,
} from '../shared/defaults';
import type { CambiosMasivos, CampoEdicionMasiva } from '../shared/edicion-masiva';
import { escaparHtml, mensajeDeError } from './util';
import { BuscadorAeronaves } from './buscador-aeronaves';
import {
  htmlOpcionesCirculos,
  opcionesDeLetras,
  opcionesDePrioridad,
  type OpcionCirculo,
} from './campos-opciones';

export interface OpcionesEdicionMasiva {
  // Devuelve la lista de errores; una lista vacía cierra el diálogo.
  alAplicar: (cambios: CambiosMasivos) => Promise<string[]>;
}

function valorComun<T>(stands: readonly Stand[], obtener: (stand: Stand) => T): T | undefined {
  if (stands.length === 0) return undefined;
  const primero = obtener(stands[0] as Stand);
  const clave = JSON.stringify(primero);
  return stands.every((stand) => JSON.stringify(obtener(stand)) === clave) ? primero : undefined;
}

function partirLista(texto: string): string[] {
  return texto
    .split(',')
    .map((parte) => parte.trim())
    .filter((parte) => parte !== '');
}

function inputTexto(id: string, valor: string): string {
  return `<input id="${id}" type="text" autocomplete="off" spellcheck="false" disabled value="${escaparHtml(valor)}" />`;
}

function inputNumero(id: string, valor: string, extra = ''): string {
  return `<input id="${id}" type="number" step="any" autocomplete="off" disabled value="${escaparHtml(valor)}"${extra} />`;
}

function inputBuscador(id: string, valor: string): string {
  return `<div class="editor-buscador">
    <input id="${id}" type="text" autocomplete="off" spellcheck="false" disabled role="combobox" aria-autocomplete="list" aria-expanded="false" aria-controls="${id}-sugerencias" value="${escaparHtml(valor)}" placeholder="ICAO, nombre o metros" />
    <div id="${id}-sugerencias" class="editor-sugerencias" role="listbox" aria-label="Sugerencias de aeronaves" hidden></div>
  </div>`;
}

function campoHtml(
  campo: CampoEdicionMasiva,
  etiqueta: string,
  control: string,
  pista: string,
): string {
  return `<div class="masiva-campo" data-campo="${campo}">
    <label class="masiva-campo__cabecera">
      <input type="checkbox" class="masiva-check" id="masiva-check-${campo}" data-campo="${campo}" />
      <span>${escaparHtml(etiqueta)}</span>
    </label>
    ${control}
    <span class="masiva-pista">${escaparHtml(pista)}</span>
  </div>`;
}

function campoOpcionesHtml(
  campo: 'use' | 'wtc' | 'priority',
  etiqueta: string,
  tipo: 'multiple' | 'unica',
  opciones: readonly OpcionCirculo[],
  pista: string,
  seleccionados: readonly string[],
): string {
  return `<div class="masiva-campo masiva-campo--ancho masiva-campo--opciones" data-campo="${campo}">
    <label class="masiva-campo__cabecera">
      <input type="checkbox" class="masiva-check" id="masiva-check-${campo}" data-campo="${campo}" />
      <span>${escaparHtml(etiqueta)}</span>
    </label>
    ${htmlOpcionesCirculos(`masiva-${campo}`, tipo, opciones, { deshabilitado: true, seleccionados, ariaLabel: etiqueta })}
    <span class="masiva-pista">${escaparHtml(pista)}</span>
  </div>`;
}

function plantillaMasiva(stands: readonly Stand[]): string {
  const comunUse = valorComun(stands, (stand) => stand.use) ?? '';
  const comunWtc = valorComun(stands, (stand) => stand.wtc) ?? '';
  const comunCallsign = valorComun(stands, (stand) => stand.callsign);
  const comunNotAdep = valorComun(stands, (stand) => stand.notAdep);
  const comunSchengen = valorComun(stands, (stand) => stand.schengen) ?? 'cualquiera';
  const comunPriority = valorComun(stands, (stand) => stand.priority);
  const comunWingspan = valorComun(stands, (stand) => stand.wingspanMax);
  const comunLength = valorComun(stands, (stand) => stand.lengthMax);
  const comunRadio = valorComun(stands, (stand) => stand.radio);
  const comunSalida = valorComun(stands, (stand) => stand.salida);
  const comunMaxAcft = valorComun(stands, (stand) => stand.maxAcft) ?? '';

  const opcionesSalida = [
    `<option value=""${comunSalida === undefined ? ' selected' : ''}>— Elige salida —</option>`,
    ...SALIDAS.map(
      (salida) =>
        `<option value="${salida}"${comunSalida === salida ? ' selected' : ''}>${escaparHtml(ETIQUETA_SALIDA[salida])}</option>`,
    ),
  ].join('');
  const opcionesSchengen = RESTRICCIONES_SCHENGEN.map(
    (valor) =>
      `<option value="${valor}"${comunSchengen === valor ? ' selected' : ''}>${escaparHtml(ETIQUETA_SCHENGEN[valor])}</option>`,
  ).join('');

  const textoComun = (valor: unknown): string =>
    valor === undefined || valor === null ? '' : String(valor);

  return `
  <p class="masiva-aviso">Los campos sin marcar se conservan. No se modifican el designador, la latitud, la longitud ni las incompatibilidades.</p>
  <div class="masiva-rejilla">
    ${campoOpcionesHtml(
      'use',
      'USE',
      'multiple',
      opcionesDeLetras(USOS, ETIQUETA_USO),
      'Vacío = todas las categorías. Puedes marcar varias letras.',
      [...comunUse],
    )}
    ${campoOpcionesHtml(
      'wtc',
      'WTC',
      'multiple',
      opcionesDeLetras(CATEGORIAS_WTC, ETIQUETA_WTC),
      'Vacío = todas las categorías. Puedes marcar varias letras.',
      [...comunWtc],
    )}
    ${campoOpcionesHtml(
      'priority',
      'PRIORITY',
      'unica',
      opcionesDePrioridad(),
      'Elige un solo grupo. Los stands de prioridad alta se asignan antes; los de prioridad baja, solo si no quedan de prioridad alta.',
      comunPriority === undefined ? [] : [String(comunPriority)],
    )}
    ${campoHtml(
      'callsign',
      'CALLSIGN',
      inputTexto('masiva-callsign', comunCallsign === undefined ? '' : comunCallsign.join(', ')),
      'Códigos ICAO separados por comas · vacío = ninguno',
    )}
    ${campoHtml(
      'schengen',
      'Schengen',
      `<select id="masiva-schengen" disabled>${opcionesSchengen}</select>`,
      'Restricción de país',
    )}
    ${campoHtml(
      'notAdep',
      'NOTADEP',
      inputTexto('masiva-notadep', comunNotAdep === undefined ? '' : comunNotAdep.join(', ')),
      'Aeropuertos de origen excluidos, separados por comas · vacío = ninguno',
    )}
    ${campoHtml(
      'wingspanMax',
      'WINGSPAN máximo',
      inputNumero('masiva-wingspanMax', textoComun(comunWingspan), ' min="0" max="999.9"'),
      'Metros · vacío = sin máximo',
    )}
    ${campoHtml(
      'lengthMax',
      'LENGTH máximo',
      inputNumero('masiva-lengthMax', textoComun(comunLength), ' min="0" max="999.9"'),
      'Metros · vacío = sin máximo',
    )}
    ${campoHtml(
      'radio',
      'Radio (m)',
      inputNumero('masiva-radio', textoComun(comunRadio), ' min="0" max="999.9"'),
      'Área circular del stand · 0 a 999.9',
    )}
    ${campoHtml(
      'salida',
      'Salida',
      `<select id="masiva-salida" disabled>${opcionesSalida}</select>`,
      'Tipo de salida del stand',
    )}
    ${campoHtml(
      'maxAcft',
      'Máx. aeronave',
      inputBuscador('masiva-maxAcft', comunMaxAcft),
      'ICAO o nombre de aeronave (buscador); admite metros (p. ej. 30 m)',
    )}
  </div>`;
}

export class DialogoEdicionMasiva {
  private readonly dialogo: HTMLDialogElement;
  private readonly formulario: HTMLFormElement;
  private readonly subtitulo: HTMLElement;
  private readonly contenido: HTMLElement;
  private readonly errores: HTMLElement;
  private readonly botonAplicar: HTMLButtonElement;
  private opciones: OpcionesEdicionMasiva | null = null;
  private buscadorMaxAcft: BuscadorAeronaves | null = null;

  constructor(dialogo: HTMLDialogElement) {
    this.dialogo = dialogo;
    const formulario = dialogo.querySelector<HTMLFormElement>('#form-masivo');
    const subtitulo = dialogo.querySelector<HTMLElement>('#masivo-subtitulo');
    const contenido = dialogo.querySelector<HTMLElement>('#masivo-contenido');
    const errores = dialogo.querySelector<HTMLElement>('#masivo-errores');
    const botonAplicar = dialogo.querySelector<HTMLButtonElement>('#masivo-aplicar');
    const botonCancelar = dialogo.querySelector<HTMLButtonElement>('#masivo-cancelar');
    if (
      formulario === null ||
      subtitulo === null ||
      contenido === null ||
      errores === null ||
      botonAplicar === null ||
      botonCancelar === null
    ) {
      throw new Error('El diálogo de edición masiva no tiene la estructura esperada');
    }
    this.formulario = formulario;
    this.subtitulo = subtitulo;
    this.contenido = contenido;
    this.errores = errores;
    this.botonAplicar = botonAplicar;

    this.contenido.addEventListener('change', (evento) => {
      const objetivo = evento.target;
      if (!(objetivo instanceof HTMLInputElement) || !objetivo.classList.contains('masiva-check')) return;
      const campo = objetivo.dataset['campo'] ?? '';
      const contenedor = objetivo.closest('.masiva-campo');
      const control = this.contenido.querySelector<HTMLElement>(`#masiva-${campo}`);
      if (control instanceof HTMLInputElement || control instanceof HTMLSelectElement) {
        control.disabled = !objetivo.checked;
      }
      const opciones = contenedor?.querySelectorAll<HTMLInputElement>('.editor-opciones input');
      if (opciones !== undefined) {
        for (const opcion of opciones) opcion.disabled = !objetivo.checked;
      }
      if (contenedor !== null) contenedor.classList.toggle('masiva-campo--activo', objetivo.checked);
    });

    this.formulario.addEventListener('submit', (evento) => {
      evento.preventDefault();
      void this.confirmar();
    });
    botonCancelar.addEventListener('click', () => this.dialogo.close());
    this.dialogo.addEventListener('close', () => {
      this.opciones = null;
      this.buscadorMaxAcft = null;
      this.mostrarErrores([]);
      this.contenido.innerHTML = '';
    });
  }

  abrir(stands: readonly Stand[], opciones: OpcionesEdicionMasiva): void {
    if (stands.length === 0) return;
    this.opciones = opciones;
    this.subtitulo.textContent = this.textoSeleccion(stands);
    this.contenido.innerHTML = plantillaMasiva(stands);
    const entradaMaxAcft = this.contenido.querySelector<HTMLInputElement>('#masiva-maxAcft');
    const listaMaxAcft = this.contenido.querySelector<HTMLElement>('#masiva-maxAcft-sugerencias');
    if (entradaMaxAcft !== null && listaMaxAcft !== null) {
      const buscador = new BuscadorAeronaves(entradaMaxAcft, listaMaxAcft);
      this.buscadorMaxAcft = buscador;
      void this.cargarAeronavesBuscador(buscador);
    } else {
      this.buscadorMaxAcft = null;
    }
    this.mostrarErrores([]);
    this.botonAplicar.disabled = false;
    this.botonAplicar.textContent = `Aplicar a ${stands.length} stand${stands.length === 1 ? '' : 's'} seleccionado${stands.length === 1 ? '' : 's'}`;
    this.dialogo.showModal();
  }

  private async cargarAeronavesBuscador(buscador: BuscadorAeronaves): Promise<void> {
    let db: AircraftDatabase | null = null;
    try {
      db = await window.standdeck.aircraftDb.get();
    } catch {
      db = null;
    }
    if (this.buscadorMaxAcft === buscador) buscador.actualizarDb(db);
  }

  private textoSeleccion(stands: readonly Stand[]): string {
    const nombres = stands.map((stand) => stand.designador);
    const visibles = 14;
    const mostrados = nombres.slice(0, visibles).join(', ');
    const resto = nombres.length - visibles;
    const sufijo = resto > 0 ? ` y ${resto} más` : '';
    const singular = stands.length === 1;
    return `${stands.length} stand${singular ? '' : 's'} seleccionado${singular ? '' : 's'}: ${mostrados}${sufijo}. Marca los campos que quieras aplicar.`;
  }

  private marcado(campo: CampoEdicionMasiva): boolean {
    return this.contenido.querySelector<HTMLInputElement>(`#masiva-check-${campo}`)?.checked ?? false;
  }

  private texto(campo: CampoEdicionMasiva): string {
    return this.contenido.querySelector<HTMLInputElement>(`#masiva-${campo}`)?.value.trim() ?? '';
  }

  private seleccion(campo: CampoEdicionMasiva): string {
    return this.contenido.querySelector<HTMLSelectElement>(`#masiva-${campo}`)?.value ?? '';
  }

  private numeroObligatorio(campo: CampoEdicionMasiva): number {
    const texto = this.texto(campo).replace(',', '.');
    return texto === '' ? Number.NaN : Number(texto);
  }

  private letras(campo: 'use' | 'wtc', permitidas: readonly string[]): string {
    const marcadas = new Set(
      [
        ...this.contenido.querySelectorAll<HTMLInputElement>(
          `input[type="checkbox"][data-grupo="masiva-${campo}"]:checked`,
        ),
      ].map((casilla) => casilla.value),
    );
    return permitidas.filter((letra) => marcadas.has(letra)).join('');
  }

  private valorRadio(campo: 'priority'): string | null {
    return (
      this.contenido.querySelector<HTMLInputElement>(
        `input[type="radio"][name="masiva-${campo}"]:checked`,
      )?.value ?? null
    );
  }

  private numeroOpcional(campo: CampoEdicionMasiva): number | null {
    const texto = this.texto(campo).replace(',', '.');
    return texto === '' ? null : Number(texto);
  }

  private leerCambios(): CambiosMasivos {
    const cambios: CambiosMasivos = {};
    if (this.marcado('use')) cambios.use = this.letras('use', USOS);
    if (this.marcado('wtc')) cambios.wtc = this.letras('wtc', CATEGORIAS_WTC);
    if (this.marcado('callsign')) cambios.callsign = partirLista(this.texto('callsign'));
    if (this.marcado('schengen')) cambios.schengen = this.seleccion('schengen') as RestriccionSchengen;
    if (this.marcado('notAdep')) cambios.notAdep = partirLista(this.texto('notAdep'));
    if (this.marcado('priority')) {
      const prioridad = this.valorRadio('priority');
      cambios.priority = prioridad === null ? Number.NaN : Number(prioridad);
    }
    if (this.marcado('wingspanMax')) cambios.wingspanMax = this.numeroOpcional('wingspanMax');
    if (this.marcado('lengthMax')) cambios.lengthMax = this.numeroOpcional('lengthMax');
    if (this.marcado('radio')) cambios.radio = this.numeroObligatorio('radio');
    if (this.marcado('salida')) cambios.salida = this.seleccion('salida') as Salida;
    if (this.marcado('maxAcft')) cambios.maxAcft = this.texto('maxAcft');
    return cambios;
  }

  private async confirmar(): Promise<void> {
    const opciones = this.opciones;
    if (opciones === null) return;
    const cambios = this.leerCambios();
    this.mostrarErrores([]);
    this.botonAplicar.disabled = true;
    try {
      const errores = await opciones.alAplicar(cambios);
      if (errores.length > 0) {
        this.mostrarErrores(errores);
        return;
      }
      this.opciones = null;
      this.dialogo.close();
    } catch (error) {
      this.mostrarErrores([mensajeDeError(error)]);
    } finally {
      this.botonAplicar.disabled = false;
    }
  }

  private mostrarErrores(errores: readonly string[]): void {
    if (errores.length === 0) {
      this.errores.hidden = true;
      this.errores.innerHTML = '';
      return;
    }
    this.errores.hidden = false;
    this.errores.innerHTML = `<ul>${errores.map((error) => `<li>${escaparHtml(error)}</li>`).join('')}</ul>`;
  }
}
