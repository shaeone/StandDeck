// Diálogo de edición individual de un stand: todos los campos AIP y GRPlugin son
// editables, venga el stand del AIP o de un fichero GRPlugin.
import type {
  Bloqueo,
  CamposGrPlugin,
  Coordenada,
  Heading,
  Limite,
  Salida,
  Stand,
} from '../shared/types';
import {
  formatearCoordenadaDMS,
  formatearCoordenadaGRPlugin,
  parsearCoordenadaFlexible,
} from '../shared/coords';
import {
  CATEGORIAS_WTC,
  ETIQUETA_MOTOR,
  ETIQUETA_SALIDA,
  ETIQUETA_SCHENGEN,
  ETIQUETA_USO,
  ETIQUETA_WTC,
  RESTRICCIONES_SCHENGEN,
  SALIDAS,
  TIPOS_MOTOR,
  TOLERANCIA_HEADING_POR_DEFECTO,
  USOS,
} from '../shared/defaults';
import {
  normalizarMaxAcft,
  recalcularCodigoMaximoAlCambiarMaxAcft,
  recalcularDerivadosAlCambiarMaxAcft,
  type AircraftDatabase,
} from '../shared/aircraft-db';
import { textoPuntosCirculoGRPlugin } from '../shared/circulo';
import { validarStand } from '../shared/edicion';
import { partirListaDesignadores } from '../shared/designadores';
import {
  diferenciasOriginales,
  restaurarCamposOriginales,
  type CampoOriginal,
  type DiferenciaOriginal,
  type FuenteOriginal,
} from '../shared/originales';
import { escaparHtml, mensajeDeError } from './util';
import { BuscadorAeronaves } from './buscador-aeronaves';
import {
  htmlOpcionesCirculos,
  opcionesDeCodigo,
  opcionesDeLetras,
  opcionesDePrioridad,
  type OpcionCirculo,
} from './campos-opciones';

export interface OpcionesEditor {
  icao: string;
  // true al abrir el editor para dar de alta un stand nuevo.
  esNuevo?: boolean;
  otrosDesignadores: readonly string[];
  alGuardar: (stand: Stand) => Promise<void>;
  // Se llama al deshacer un cambio del formulario, para anotarlo en el registro.
  alRegistrar?: (mensaje: string) => void;
}

const MAX_PASOS_DESHACER = 100;

interface SnapshotFormulario {
  campos: Record<string, string | boolean>;
  bloqueos: string;
  limites: string;
}

const ETIQUETA_ORIGEN: Record<Stand['origen'], string> = {
  aip: 'AIP',
  grplugin: 'GRPlugin',
  mixto: 'AIP + GRPlugin',
};

function htmlCampo(etiqueta: string, control: string, pista = '', ancho = false): string {
  const pistaHtml = pista === '' ? '' : `<span class="editor-pista">${escaparHtml(pista)}</span>`;
  return `<label class="editor-campo${ancho ? ' editor-campo--ancho' : ''}"><span>${escaparHtml(etiqueta)}</span>${control}${pistaHtml}</label>`;
}

// Radio con botón al lado para copiar el círculo de 24 puntos (centro y radio).
function htmlCampoRadio(): string {
  return `<div class="editor-campo editor-campo--radio">
    <label for="ed-radio">Radio (m)</label>
    <div class="editor-radio-fila">
      ${inputNumero('ed-radio', ' min="0"')}
      <button type="button" id="ed-radio-circulo" class="boton boton--secundario boton--compacto" title="Genera 24 puntos del círculo con centro en esta posición y este radio, y los copia al portapapeles en formato COORD">Copiar círculo</button>
    </div>
    <span id="ed-radio-circulo-estado" class="editor-pista editor-radio-estado" role="status" hidden></span>
    <span class="editor-pista">Área circular del stand; se calcula del MAX ACFT</span>
  </div>`;
}

function inputTexto(id: string, extra = ''): string {
  return `<input id="${id}" type="text" autocomplete="off" spellcheck="false"${extra} />`;
}

function inputNumero(id: string, extra = ''): string {
  return `<input id="${id}" type="number" step="any" autocomplete="off"${extra} />`;
}

// Campo con buscador de aeronaves (ICAO o nombre) y texto libre, también metros.
function htmlCampoBuscador(etiqueta: string, id: string, pista: string): string {
  return `<div class="editor-campo editor-campo--buscador">
    <label for="${id}">${escaparHtml(etiqueta)}</label>
    <div class="editor-buscador">
      <input id="${id}" type="text" autocomplete="off" spellcheck="false" role="combobox" aria-autocomplete="list" aria-expanded="false" aria-controls="${id}-sugerencias" placeholder="ICAO o nombre (p. ej. A320, Airbus) o metros (30 m)" />
      <div id="${id}-sugerencias" class="editor-sugerencias" role="listbox" aria-label="Sugerencias de aeronaves" hidden></div>
    </div>
    <span class="editor-pista">${escaparHtml(pista)}</span>
  </div>`;
}

// Campo de opciones en círculos: casillas (varias letras) o radios (una opción).
// Debajo de la fila se muestra la leyenda de cada opción y una pista de uso.
function htmlCampoOpciones(
  etiqueta: string,
  idBase: string,
  tipo: 'multiple' | 'unica',
  opciones: readonly OpcionCirculo[],
  pista: string,
): string {
  return `<div class="editor-campo editor-campo--ancho editor-campo--opciones">
    <span>${escaparHtml(etiqueta)}</span>
    ${htmlOpcionesCirculos(idBase, tipo, opciones, { ariaLabel: etiqueta })}
    <span class="editor-pista">${escaparHtml(pista)}</span>
  </div>`;
}

function textoNumero(valor: number | null): string {
  return valor === null ? '' : String(valor);
}

function partirLista(texto: string): string[] {
  return texto
    .split(',')
    .map((parte) => parte.trim())
    .filter((parte) => parte !== '');
}

function leerLineasRemarks(texto: string): string[][] {
  const lineas: string[][] = [];
  for (const cruda of texto.split(/\r?\n/)) {
    const linea = cruda.trim();
    if (linea === '') continue;
    const textos = linea
      .split(':')
      .map((parte) => parte.trim())
      .filter((parte) => parte !== '');
    if (textos.length > 0) lineas.push(textos);
  }
  return lineas;
}

function filaBloqueo(bloqueo: Bloqueo): string {
  return `<div class="editor-fila editor-fila--bloqueo">
    <input type="text" data-campo="stands" placeholder="Stands incompatibles (p. ej. E1,E2 o 50-52)" title="Stands que se bloquean con este cuando la aeronave supera el umbral, separados por comas o guiones" autocomplete="off" value="${escaparHtml(bloqueo.stands.join(','))}" />
    <input type="text" data-campo="wingspan" placeholder="Envergadura (m) o código A-F" title="Umbral obligatorio: envergadura en metros o letra de código A-F" autocomplete="off" value="${escaparHtml(bloqueo.wingspan)}" />
    <input type="number" step="any" data-campo="length" placeholder="Longitud (m)" title="Longitud umbral en metros (opcional)" autocomplete="off" value="${textoNumero(bloqueo.length)}" />
    <button type="button" class="boton-eliminar ed-quitar" title="Quitar esta línea BLOCKS" aria-label="Quitar esta línea BLOCKS">✕</button>
  </div>`;
}

function filaLimite(limite: Limite): string {
  return `<div class="editor-fila editor-fila--limite">
    <input type="text" data-campo="stands" placeholder="Stands a limitar" title="Stands a limitar, separados por comas" autocomplete="off" value="${escaparHtml(limite.stands.join(','))}" />
    <input type="text" data-campo="wingspan" placeholder="Envergadura (m) o código A-F" title="Envergadura o código que activa el límite" autocomplete="off" value="${escaparHtml(limite.wingspan)}" />
    <input type="text" data-campo="limitado" placeholder="Limitado a (m) o código A-F" title="Envergadura o código limitado en los otros stands" autocomplete="off" value="${escaparHtml(limite.limitado)}" />
    <input type="number" step="any" data-campo="length" placeholder="Longitud (m)" title="Longitud que activa el límite (opcional)" autocomplete="off" value="${textoNumero(limite.length)}" />
    <input type="number" step="any" data-campo="longitudLimitada" placeholder="Long. limitada (m)" title="Longitud limitada en los otros stands (opcional)" autocomplete="off" value="${textoNumero(limite.longitudLimitada)}" />
    <button type="button" class="boton-eliminar ed-quitar" title="Quitar esta línea LIMITS" aria-label="Quitar esta línea LIMITS">✕</button>
  </div>`;
}

function plantillaEditor(): string {
  const opcionesSalida = SALIDAS.map(
    (salida) => `<option value="${salida}">${escaparHtml(ETIQUETA_SALIDA[salida])}</option>`,
  ).join('');
  const opcionesSchengen = RESTRICCIONES_SCHENGEN.map(
    (valor) => `<option value="${valor}">${escaparHtml(ETIQUETA_SCHENGEN[valor])}</option>`,
  ).join('');
  return `
  <fieldset class="editor-grupo">
    <legend>Identificación y posición (AIP y STAND)</legend>
    <div class="editor-rejilla">
      ${htmlCampo('Designador', inputTexto('ed-designador'))}
      ${htmlCampo('Rampa', inputTexto('ed-rampa'))}
      ${htmlCampoBuscador('Máx. aeronave', 'ed-maxacft', 'Escribe un ICAO o nombre (buscador) o metros tal cual los da el AIP (p. ej. 30 m)')}
      ${htmlCampo('Salida', `<select id="ed-salida">${opcionesSalida}</select>`)}
      ${htmlCampoRadio()}
      ${htmlCampo('Latitud', inputTexto('ed-lat'), 'Grados decimales · vacío = sin coordenadas')}
      ${htmlCampo('Longitud', inputTexto('ed-lon'), 'Grados decimales · vacío = sin coordenadas')}
      ${htmlCampo('Incompatibilidades', inputTexto('ed-incompat'), 'Stands incompatibles, separados por comas o guiones (BLOCKS sin umbral); 50-52 = stands 50 y 52', true)}
    </div>
    <p id="ed-coord-ayuda" class="editor-coord-ayuda"></p>
  </fieldset>

  <fieldset class="editor-grupo">
    <legend>Restricciones de asignación (GRPlugin)</legend>
    <div class="editor-rejilla">
      ${htmlCampoOpciones('USE', 'ed-use', 'multiple', opcionesDeLetras(USOS, ETIQUETA_USO), 'Vacío = todas las categorías. Puedes marcar varias letras.')}
      ${htmlCampoOpciones('WTC', 'ed-wtc', 'multiple', opcionesDeLetras(CATEGORIAS_WTC, ETIQUETA_WTC), 'Vacío = todas las categorías. Puedes marcar varias letras.')}
      ${htmlCampoOpciones('NOTWTC', 'ed-notwtc', 'multiple', opcionesDeLetras(CATEGORIAS_WTC, ETIQUETA_WTC), 'Categorías de estela que se bloquean. Vacío = ninguna bloqueada. Puedes marcar varias letras.')}
      ${htmlCampoOpciones('ENGINETYPE', 'ed-enginetype', 'multiple', opcionesDeLetras(TIPOS_MOTOR, ETIQUETA_MOTOR), 'Vacío = todos los tipos de motor. Puedes marcar varias letras.')}
      ${htmlCampoOpciones('NOTENGINETYPE', 'ed-notenginetype', 'multiple', opcionesDeLetras(TIPOS_MOTOR, ETIQUETA_MOTOR), 'Tipos de motor que se bloquean. Vacío = ninguno bloqueado. Puedes marcar varias letras.')}
      ${htmlCampoOpciones('PRIORITY', 'ed-priority', 'unica', opcionesDePrioridad(), 'Elige un solo grupo. Los stands de prioridad alta se asignan antes; los de prioridad baja, solo si no quedan de prioridad alta.')}
      ${htmlCampo('Schengen', `<select id="ed-schengen">${opcionesSchengen}</select>`)}
      ${htmlCampo('Heading (grados)', inputNumero('ed-heading-grados', ' min="0" max="360"'), '0 a 360 · vacío = sin heading')}
      ${htmlCampo('Heading (tolerancia)', inputNumero('ed-heading-tol', ' min="0" max="180"'), '0 a 180 · vacío = 20')}
      <div class="editor-campo editor-campo--ancho">
        <span>Opciones del stand</span>
        <div class="editor-checks">
          <label class="editor-check"><input type="checkbox" id="ed-manual" /> MANUAL · excluir de la asignación automática</label>
          <label class="editor-check"><input type="checkbox" id="ed-area" /> AREA · varias aeronaves a la vez</label>
        </div>
      </div>
    </div>
  </fieldset>

  <fieldset class="editor-grupo">
    <legend>Tipo y tamaño de aeronave (GRPlugin)</legend>
    <div class="editor-rejilla">
      ${htmlCampo('ATYP', inputTexto('ed-atyp'), 'Tipos ICAO permitidos, separados por comas (admite * final)', true)}
      ${htmlCampo('NOTATYP', inputTexto('ed-notatyp'), 'Tipos ICAO bloqueados, separados por comas', true)}
      ${htmlCampo('WINGSPAN mínimo (m)', inputNumero('ed-wingspan-min'))}
      ${htmlCampo('WINGSPAN máximo (m)', inputNumero('ed-wingspan-max'))}
      ${htmlCampo('LENGTH mínimo (m)', inputNumero('ed-length-min'))}
      ${htmlCampo('LENGTH máximo (m)', inputNumero('ed-length-max'))}
      ${htmlCampo('HEIGHT mínimo (m)', inputNumero('ed-height-min'))}
      ${htmlCampo('HEIGHT máximo (m)', inputNumero('ed-height-max'))}
      ${htmlCampo('MTOW mínimo (kg)', inputNumero('ed-mtow-min'))}
      ${htmlCampo('MTOW máximo (kg)', inputNumero('ed-mtow-max'))}
      ${htmlCampoOpciones('CODE mínimo', 'ed-code-min', 'unica', opcionesDeCodigo(), 'Código OACI mínimo admitido (solo envergadura). — = sin código; si indicas mínimo, indica también el máximo.')}
      ${htmlCampoOpciones('CODE máximo', 'ed-code-max', 'unica', opcionesDeCodigo(), 'Código OACI máximo admitido (solo envergadura). — = sin código; debe ser igual o mayor que el mínimo.')}
    </div>
  </fieldset>

  <fieldset class="editor-grupo">
    <legend>Rutas y observaciones (GRPlugin)</legend>
    <div class="editor-rejilla">
      ${htmlCampo('CALLSIGN', inputTexto('ed-callsign'), 'Callsigns permitidos, separados por comas', true)}
      ${htmlCampo('NOTCALLSIGN', inputTexto('ed-notcallsign'), 'Callsigns bloqueados, separados por comas', true)}
      ${htmlCampo('ADEP', inputTexto('ed-adep'), 'Aeropuertos de salida (ICAO completo o parcial), separados por comas', true)}
      ${htmlCampo('NOTADEP', inputTexto('ed-notadep'), 'Aeropuertos de salida bloqueados, separados por comas', true)}
      ${htmlCampo('VIA', inputTexto('ed-via'), 'Puntos de la ruta, separados por comas', true)}
      ${htmlCampo('NOTVIA', inputTexto('ed-notvia'), 'Puntos de la ruta bloqueados, separados por comas', true)}
      ${htmlCampo('REMARKS', `<textarea id="ed-remarks" rows="2" spellcheck="false"></textarea>`, 'Una línea REMARKS por línea; dentro de cada línea, textos separados por ":"', true)}
      ${htmlCampo('NOTREMARKS', `<textarea id="ed-notremarks" rows="2" spellcheck="false"></textarea>`, 'Una línea NOTREMARKS por línea; dentro de cada línea, textos separados por ":"', true)}
    </div>
  </fieldset>

  <fieldset class="editor-grupo">
    <legend>BLOCKS con umbral y LIMITS (GRPlugin)</legend>
    <p class="editor-pista">BLOCKS con umbral: stands incompatibles solo cuando la aeronave en este stand supera la envergadura (o código) indicada y, si se indica, la longitud. El umbral es obligatorio; los BLOCKS sin umbral (siempre incompatibles) se editan arriba en Incompatibilidades. Los stands se separan por comas o guiones: 50-52 = stands 50 y 52.</p>
    <div id="ed-bloqueos" class="editor-lista"></div>
    <button type="button" id="ed-anadir-bloqueo" class="boton boton--texto editor-boton-anadir">＋ Añadir BLOCKS con umbral</button>
    <p class="editor-pista">LIMITS: límites de tamaño para otros stands cuando este se asigna u ocupa. La longitud y la longitud limitada van juntas.</p>
    <div id="ed-limites" class="editor-lista"></div>
    <button type="button" id="ed-anadir-limite" class="boton boton--texto editor-boton-anadir">＋ Añadir LIMITS</button>
  </fieldset>

  <fieldset class="editor-grupo">
    <legend>Geometría poligonal (GRPlugin, líneas COORD)</legend>
    <div class="editor-rejilla">
      ${htmlCampo('COORD', `<textarea id="ed-coord" rows="3" spellcheck="false"></textarea>`, 'Un vértice por línea: N040.27.38.990 W003.34.00.450 o 40.4939 -3.5639. Si hay vértices, se exporta STAND:ICAO:Nombre + COORD (sin lat/lon/radio).', true)}
    </div>
  </fieldset>`;
}

export class EditorStand {
  private readonly dialogo: HTMLDialogElement;
  private readonly formulario: HTMLFormElement;
  private readonly contenido: HTMLElement;
  private readonly titulo: HTMLElement;
  private readonly subtitulo: HTMLElement;
  private readonly errores: HTMLElement;
  private readonly botonDeshacer: HTMLButtonElement;
  private readonly botonCancelar: HTMLButtonElement;
  private readonly botonGuardar: HTMLButtonElement;
  private readonly originales: HTMLElement;
  private original: Stand | null = null;
  private opciones: OpcionesEditor | null = null;
  private ultimoValido: Stand | null = null;
  private pilaDeshacer: string[] = [];
  private ultimoSnapshot: string | null = null;
  private coalescencia: { clave: string; momento: number } | null = null;
  private buscadorMaxAcft: BuscadorAeronaves | null = null;
  private db: AircraftDatabase | null = null;
  private codeMaxEditadoAMano = false;

  constructor(dialogo: HTMLDialogElement) {
    this.dialogo = dialogo;
    this.formulario = this.el<HTMLFormElement>('#form-editar');
    this.contenido = this.el<HTMLElement>('#editar-contenido');
    this.titulo = this.el<HTMLElement>('#editar-titulo');
    this.subtitulo = this.el<HTMLElement>('#editar-subtitulo');
    this.errores = this.el<HTMLElement>('#editar-errores');
    this.botonDeshacer = this.el<HTMLButtonElement>('#editar-deshacer');
    this.botonCancelar = this.el<HTMLButtonElement>('#editar-cancelar');
    this.botonGuardar = this.el<HTMLButtonElement>('#editar-guardar');
    this.originales = this.el<HTMLElement>('#editar-originales');

    this.formulario.addEventListener('submit', (evento) => {
      evento.preventDefault();
      void this.confirmar();
    });
    this.botonDeshacer.addEventListener('click', () => this.deshacerCambio());
    this.botonCancelar.addEventListener('click', () => this.dialogo.close());
    // Ctrl/Cmd+Z deshace el último cambio del formulario (incluidos selects, casillas y filas).
    this.dialogo.addEventListener('keydown', (evento) => {
      if (!(evento.ctrlKey || evento.metaKey) || evento.altKey || evento.shiftKey) return;
      if (evento.key.toLowerCase() !== 'z' || this.original === null) return;
      evento.preventDefault();
      evento.stopPropagation();
      this.deshacerCambio();
    });
    this.dialogo.addEventListener('close', () => {
      this.original = null;
      this.opciones = null;
      this.ultimoValido = null;
      this.originales.innerHTML = '';
      this.pilaDeshacer = [];
      this.ultimoSnapshot = null;
      this.coalescencia = null;
      this.buscadorMaxAcft = null;
      this.db = null;
      this.actualizarBotonDeshacer();
    });
    // Copiar el círculo de radio y quitar filas de BLOCKS/LIMITS (delegación: las filas se regeneran).
    this.contenido.addEventListener('click', (evento) => {
      const objetivo = evento.target instanceof Element ? evento.target : null;
      if (objetivo?.closest('#ed-radio-circulo') != null) {
        void this.copiarCirculoRadio();
        return;
      }
      if (objetivo?.closest('.ed-quitar') != null) {
        this.apilarEstadoActual();
        objetivo.closest('.editor-fila')?.remove();
        this.ultimoSnapshot = this.capturarEstado();
        this.actualizarPanelOriginales();
      }
    });
    // Restaurar un campo o todos los de una fuente desde el panel de originales.
    this.originales.addEventListener('click', (evento) => {
      const boton = evento.target instanceof Element ? evento.target.closest('button[data-accion-original]') : null;
      if (boton === null) return;
      const fuente = boton.getAttribute('data-fuente');
      if (fuente !== 'aip' && fuente !== 'grplugin') return;
      const accion = boton.getAttribute('data-accion-original');
      const campo = boton.getAttribute('data-campo');
      if (accion === 'restaurar-fuente') this.restaurarEnFormulario(fuente);
      else if (accion === 'restaurar-campo' && campo !== null) {
        this.restaurarEnFormulario(fuente, [campo as CampoOriginal]);
      }
    });
    // Ayuda de coordenadas al cambiar latitud o longitud y cambios vs originales.
    this.contenido.addEventListener('input', (evento) => {
      const objetivo = evento.target;
      if (objetivo instanceof HTMLElement && (objetivo.id === 'ed-lat' || objetivo.id === 'ed-lon')) {
        this.actualizarAyudaCoordenada();
      }
      if (objetivo instanceof HTMLElement && objetivo.id === 'ed-maxacft') {
        this.aplicarCodigoMaximoDerivado();
      }
      this.registrarCambioFormulario(this.claveEdicion(objetivo));
      this.actualizarPanelOriginales();
    });
    this.contenido.addEventListener('change', (evento) => {
      const objetivo = evento.target;
      if (objetivo instanceof HTMLInputElement && objetivo.name === 'ed-code-max') {
        this.codeMaxEditadoAMano = true;
      }
      this.registrarCambioFormulario(this.claveEdicion(objetivo));
      this.actualizarPanelOriginales();
    });
  }

  abrir(stand: Stand, opciones: OpcionesEditor): void {
    this.original = stand;
    this.opciones = opciones;
    this.codeMaxEditadoAMano = false;
    const esNuevo = opciones.esNuevo === true;
    this.titulo.textContent = esNuevo ? 'Añadir stand' : 'Editar stand';
    this.botonGuardar.textContent = esNuevo ? 'Añadir stand' : 'Guardar cambios';
    this.subtitulo.textContent = esNuevo
      ? `${stand.icao} · stand nuevo · la posición es opcional`
      : `${stand.icao} · stand ${stand.designador} · origen: ${ETIQUETA_ORIGEN[stand.origen]}`;
    this.contenido.innerHTML = plantillaEditor();
    this.rellenar(stand);
    this.ultimoValido = stand;
    this.pilaDeshacer = [];
    this.coalescencia = null;
    this.ultimoSnapshot = this.capturarEstado();
    this.actualizarBotonDeshacer();
    this.el('#ed-anadir-bloqueo').addEventListener('click', () => {
      this.apilarEstadoActual();
      this.el('#ed-bloqueos').insertAdjacentHTML('beforeend', filaBloqueo({ stands: [], wingspan: '', length: null }));
      this.ultimoSnapshot = this.capturarEstado();
      this.actualizarPanelOriginales();
    });
    this.el('#ed-anadir-limite').addEventListener('click', () => {
      this.apilarEstadoActual();
      this.el('#ed-limites').insertAdjacentHTML(
        'beforeend',
        filaLimite({ stands: [], wingspan: '', limitado: '', length: null, longitudLimitada: null }),
      );
      this.ultimoSnapshot = this.capturarEstado();
      this.actualizarPanelOriginales();
    });
    this.actualizarPanelOriginales();
    this.mostrarErrores([]);
    this.buscadorMaxAcft = new BuscadorAeronaves(
      this.campo('ed-maxacft'),
      this.el<HTMLElement>('#ed-maxacft-sugerencias'),
    );
    void this.cargarAeronavesBuscador();
    this.dialogo.showModal();
    this.el<HTMLInputElement>('#ed-designador').focus();
  }

  private async cargarAeronavesBuscador(): Promise<void> {
    const buscador = this.buscadorMaxAcft;
    if (buscador === null) return;
    let db: AircraftDatabase | null = null;
    try {
      db = await window.standdeck.aircraftDb.get();
    } catch {
      db = null;
    }
    if (this.buscadorMaxAcft === buscador) {
      this.db = db;
      buscador.actualizarDb(db);
      if (this.original !== null) this.aplicarCodigoMaximoDerivado();
    }
  }

  // Muestra en el formulario el CODE máximo deducido del nuevo MAX ACFT según la
  // envergadura, sin esperar a Guardar. Respeta un CODE elegido a mano.
  private aplicarCodigoMaximoDerivado(): void {
    const original = this.original;
    if (original === null || this.codeMaxEditadoAMano) return;
    const borrador = this.leerFormulario(this.db, { derivados: false, validar: false }).stand;
    if (borrador === null) return;
    const conCodigoOriginal = { ...borrador, codeMax: original.codeMax };
    const derivado = recalcularCodigoMaximoAlCambiarMaxAcft(original, conCodigoOriginal, this.db);
    if (this.valorRadio('ed-code-max') !== derivado.codeMax) {
      this.marcarRadios('ed-code-max', derivado.codeMax);
    }
  }

  private el<T extends HTMLElement>(selector: string): T {
    const elemento = this.dialogo.querySelector<T>(selector);
    if (elemento === null) throw new Error(`Elemento no encontrado en el editor: ${selector}`);
    return elemento;
  }

  private campo(id: string): HTMLInputElement {
    return this.el<HTMLInputElement>(`#${id}`);
  }

  private select(id: string): HTMLSelectElement {
    return this.el<HTMLSelectElement>(`#${id}`);
  }

  private area(id: string): HTMLTextAreaElement {
    return this.el<HTMLTextAreaElement>(`#${id}`);
  }

  private check(id: string): HTMLInputElement {
    return this.el<HTMLInputElement>(`#${id}`);
  }

  private marcarLetras(grupo: string, letras: string): void {
    const activas = new Set(letras.toUpperCase().replace(/[,\s]+/g, '').split(''));
    for (const casilla of this.contenido.querySelectorAll<HTMLInputElement>(
      `input[type="checkbox"][data-grupo="${grupo}"]`,
    )) {
      casilla.checked = activas.has(casilla.value);
    }
  }

  private marcarRadios(nombre: string, valor: string): void {
    for (const radio of this.contenido.querySelectorAll<HTMLInputElement>(
      `input[type="radio"][name="${nombre}"]`,
    )) {
      radio.checked = radio.value === valor;
    }
  }

  private valorRadio(nombre: string): string | null {
    return (
      this.contenido.querySelector<HTMLInputElement>(
        `input[type="radio"][name="${nombre}"]:checked`,
      )?.value ?? null
    );
  }

  private restaurarEnFormulario(fuente: FuenteOriginal, campos?: readonly CampoOriginal[]): void {
    if (this.original === null) return;
    const actual = this.leerFormulario().stand ?? this.ultimoValido ?? this.original;
    const restaurado = restaurarCamposOriginales(actual, fuente, campos);
    const antes = this.ultimoSnapshot ?? this.capturarEstado();
    this.rellenar(restaurado);
    this.ultimoValido = restaurado;
    this.ultimoSnapshot = this.capturarEstado();
    if (this.ultimoSnapshot !== antes) {
      if (this.pilaDeshacer[this.pilaDeshacer.length - 1] !== antes) {
        this.pilaDeshacer.push(antes);
        if (this.pilaDeshacer.length > MAX_PASOS_DESHACER) this.pilaDeshacer.shift();
      }
      this.coalescencia = null;
      this.actualizarBotonDeshacer();
    }
    this.mostrarErrores([]);
    this.actualizarPanelOriginales();
  }

  // --- Deshacer cambios del formulario (botón y Ctrl+Z) ----------------------

  private claveEdicion(objetivo: EventTarget | null): string {
    if (!(objetivo instanceof HTMLElement) || objetivo.id === '') return '';
    if (objetivo instanceof HTMLInputElement) {
      return objetivo.type === 'checkbox' || objetivo.type === 'radio' ? '' : objetivo.id;
    }
    return objetivo instanceof HTMLTextAreaElement ? objetivo.id : '';
  }

  private capturarEstado(): string {
    const campos: Record<string, string | boolean> = {};
    for (const control of this.contenido.querySelectorAll<
      HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement
    >('input[id], select[id], textarea[id]')) {
      campos[control.id] =
        control instanceof HTMLInputElement &&
        (control.type === 'checkbox' || control.type === 'radio')
          ? control.checked
          : control.value;
    }
    const snapshot: SnapshotFormulario = {
      campos,
      bloqueos: this.el('#ed-bloqueos').innerHTML,
      limites: this.el('#ed-limites').innerHTML,
    };
    return JSON.stringify(snapshot);
  }

  private aplicarSnapshot(texto: string): void {
    const snapshot = JSON.parse(texto) as SnapshotFormulario;
    for (const [id, valor] of Object.entries(snapshot.campos)) {
      const control = this.dialogo.querySelector<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>(
        `#${id}`,
      );
      if (control === null) continue;
      if (
        control instanceof HTMLInputElement &&
        (control.type === 'checkbox' || control.type === 'radio')
      ) {
        control.checked = valor === true;
      } else {
        control.value = String(valor);
      }
    }
    this.el('#ed-bloqueos').innerHTML = snapshot.bloqueos;
    this.el('#ed-limites').innerHTML = snapshot.limites;
    this.codeMaxEditadoAMano = false;
    this.buscadorMaxAcft?.cerrar();
  }

  // Guarda el estado actual antes de una acción que no dispara input/change
  // (añadir/quitar filas, restaurar originales).
  private apilarEstadoActual(): void {
    const actual = this.capturarEstado();
    if (this.ultimoSnapshot === null) {
      this.ultimoSnapshot = actual;
      return;
    }
    if (this.pilaDeshacer[this.pilaDeshacer.length - 1] !== actual) {
      this.pilaDeshacer.push(actual);
      if (this.pilaDeshacer.length > MAX_PASOS_DESHACER) this.pilaDeshacer.shift();
    }
    this.ultimoSnapshot = actual;
    this.coalescencia = null;
    this.actualizarBotonDeshacer();
  }

  // Registra un cambio producido por input/change. Los cambios seguidos en el
  // mismo campo de texto se agrupan para que un Ctrl+Z deshaga la edición completa.
  private registrarCambioFormulario(clave: string): void {
    const actual = this.capturarEstado();
    if (this.ultimoSnapshot === null) {
      this.ultimoSnapshot = actual;
      this.actualizarBotonDeshacer();
      return;
    }
    if (actual === this.ultimoSnapshot) return;
    const ahora = Date.now();
    const fusionar =
      clave !== '' &&
      this.coalescencia !== null &&
      this.coalescencia.clave === clave &&
      ahora - this.coalescencia.momento <= 700;
    if (!fusionar && this.pilaDeshacer[this.pilaDeshacer.length - 1] !== this.ultimoSnapshot) {
      this.pilaDeshacer.push(this.ultimoSnapshot);
      if (this.pilaDeshacer.length > MAX_PASOS_DESHACER) this.pilaDeshacer.shift();
    }
    this.coalescencia = clave === '' ? null : { clave, momento: ahora };
    this.ultimoSnapshot = actual;
    this.actualizarBotonDeshacer();
  }

  private deshacerCambio(): void {
    const original = this.original;
    if (original === null) return;
    const anterior = this.pilaDeshacer.pop();
    if (anterior === undefined) return;
    this.aplicarSnapshot(anterior);
    this.ultimoSnapshot = this.capturarEstado();
    this.coalescencia = null;
    const actual = this.leerFormulario().stand;
    if (actual !== null) this.ultimoValido = actual;
    this.mostrarErrores([]);
    this.actualizarAyudaCoordenada();
    this.actualizarPanelOriginales();
    this.actualizarBotonDeshacer();
    const restantes = this.pilaDeshacer.length;
    this.opciones?.alRegistrar?.(
      `Editor de ${original.designador}: cambio deshecho (Ctrl+Z). ` +
        (restantes === 0
          ? 'No quedan más cambios que deshacer en el formulario.'
          : `Quedan ${restantes} paso${restantes === 1 ? '' : 's'} por deshacer.`),
    );
  }

  private actualizarBotonDeshacer(): void {
    const pasos = this.pilaDeshacer.length;
    this.botonDeshacer.disabled = pasos === 0;
    this.botonDeshacer.title =
      pasos === 0
        ? 'No hay cambios que deshacer en el formulario (Ctrl+Z)'
        : `Deshace el último cambio del formulario (Ctrl+Z). Quedan ${pasos} paso${pasos === 1 ? '' : 's'}.`;
  }

  private actualizarPanelOriginales(): void {
    const original = this.original;
    if (original === null) {
      this.originales.innerHTML = '';
      return;
    }
    const actual = this.leerFormulario().stand;
    if (actual !== null) this.ultimoValido = actual;
    const base = this.ultimoValido ?? original;
    const tieneAip = original.aipOriginal !== undefined;
    const tieneGrplugin = original.grpluginOriginal !== undefined;
    if (!tieneAip && !tieneGrplugin) {
      this.originales.innerHTML = '';
      return;
    }
    const abierto =
      this.originales.querySelector<HTMLDetailsElement>('details.editor-originales__detalle')?.open ===
      true;
    const diferencias = diferenciasOriginales(base);
    const bloque = (fuente: FuenteOriginal, titulo: string): string => {
      const lista = diferencias.filter((diferencia) => diferencia.fuente === fuente);
      const filas = lista
        .map(
          (diferencia: DiferenciaOriginal) => `<div class="editor-original__fila">
            <span class="editor-original__campo">${escaparHtml(diferencia.etiqueta)}</span>
            <span class="editor-original__valores"><span class="editor-original__antes" title="Valor original">${escaparHtml(diferencia.original)}</span><span aria-hidden="true">→</span><span class="editor-original__ahora" title="Valor actual">${escaparHtml(diferencia.actual)}</span></span>
            <button type="button" class="boton boton--texto boton--compacto" data-accion-original="restaurar-campo" data-fuente="${fuente}" data-campo="${escaparHtml(diferencia.campo)}">Restaurar</button>
          </div>`,
        )
        .join('');
      return `<details class="editor-original__grupo"${lista.length > 0 ? ' open' : ''}>
        <summary>${titulo} <span class="editor-original__cuenta">${lista.length === 0 ? 'sin cambios' : `${lista.length} cambio${lista.length === 1 ? '' : 's'}`}</span>
          <button type="button" class="boton boton--texto boton--compacto" data-accion-original="restaurar-fuente" data-fuente="${fuente}"${lista.length === 0 ? ' disabled' : ''}>Restaurar todo ${fuente === 'aip' ? 'AIP' : 'GRPlugin'}</button>
        </summary>
        ${lista.length === 0 ? '<p class="editor-pista">Los campos de esta fuente coinciden con el original.</p>' : filas}
      </details>`;
    };
    const resumen =
      diferencias.length === 0
        ? 'Sin cambios propios respecto al original'
        : `${diferencias.length} campo${diferencias.length === 1 ? '' : 's'} distinto${diferencias.length === 1 ? '' : 's'} del original`;
    this.originales.innerHTML = `<details class="editor-originales__detalle"${abierto ? ' open' : ''}>
      <summary class="editor-originales__resumen">
        <span class="editor-originales__cabecera"><span>Cambios respecto al original</span><span class="editor-original__cuenta">${resumen}</span></span>
      </summary>
      ${tieneAip ? bloque('aip', 'AIP') : ''}${tieneGrplugin ? bloque('grplugin', 'GRPlugin') : ''}
    </details>`;
  }

  private rellenar(stand: Stand): void {
    this.buscadorMaxAcft?.cerrar();
    this.codeMaxEditadoAMano = false;
    this.campo('ed-designador').value = stand.designador;
    this.campo('ed-rampa').value = stand.rampa;
    this.campo('ed-maxacft').value = stand.maxAcft;
    this.select('ed-salida').value = stand.salida;
    this.campo('ed-radio').value = String(stand.radio);
    this.campo('ed-lat').value = Number.isFinite(stand.lat) ? String(stand.lat) : '';
    this.campo('ed-lon').value = Number.isFinite(stand.lon) ? String(stand.lon) : '';
    this.campo('ed-incompat').value = stand.incompatibilidades.join(', ');

    this.marcarLetras('ed-use', stand.use);
    this.marcarLetras('ed-wtc', stand.wtc);
    this.marcarLetras('ed-notwtc', stand.notWtc);
    this.select('ed-schengen').value = stand.schengen;
    const prioridadTexto = String(stand.priority);
    const prioridadConocida = [
      ...this.contenido.querySelectorAll<HTMLInputElement>('input[type="radio"][name="ed-priority"]'),
    ].some((radio) => radio.value === prioridadTexto);
    this.marcarRadios('ed-priority', prioridadConocida ? prioridadTexto : '0');
    this.marcarLetras('ed-enginetype', stand.engineType);
    this.marcarLetras('ed-notenginetype', stand.notEngineType);
    this.campo('ed-heading-grados').value = stand.heading === null ? '' : String(stand.heading.grados);
    this.campo('ed-heading-tol').value = stand.heading === null ? '' : String(stand.heading.tolerancia);
    this.check('ed-manual').checked = stand.manual;
    this.check('ed-area').checked = stand.area;

    this.campo('ed-atyp').value = stand.atyp.join(', ');
    this.campo('ed-notatyp').value = stand.notAtyp.join(', ');
    const rangos: ReadonlyArray<[string, number | null]> = [
      ['ed-wingspan-min', stand.wingspanMin],
      ['ed-wingspan-max', stand.wingspanMax],
      ['ed-length-min', stand.lengthMin],
      ['ed-length-max', stand.lengthMax],
      ['ed-height-min', stand.heightMin],
      ['ed-height-max', stand.heightMax],
      ['ed-mtow-min', stand.mtowMin],
      ['ed-mtow-max', stand.mtowMax],
    ];
    for (const [id, valor] of rangos) this.campo(id).value = textoNumero(valor);
    this.marcarRadios('ed-code-min', stand.codeMin);
    this.marcarRadios('ed-code-max', stand.codeMax);

    this.campo('ed-callsign').value = stand.callsign.join(', ');
    this.campo('ed-notcallsign').value = stand.notCallsign.join(', ');
    this.campo('ed-adep').value = stand.adep.join(', ');
    this.campo('ed-notadep').value = stand.notAdep.join(', ');
    this.campo('ed-via').value = stand.via.join(', ');
    this.campo('ed-notvia').value = stand.notVia.join(', ');
    this.area('ed-remarks').value = stand.remarks.map((linea) => linea.join(':')).join('\n');
    this.area('ed-notremarks').value = stand.notRemarks.map((linea) => linea.join(':')).join('\n');

    this.el('#ed-bloqueos').innerHTML = stand.blocks.map(filaBloqueo).join('');
    this.el('#ed-limites').innerHTML = stand.limits.map(filaLimite).join('');
    this.area('ed-coord').value = stand.coord
      .map((punto) => {
        const formateada = formatearCoordenadaGRPlugin(punto.lat, punto.lon);
        return `${formateada.lat} ${formateada.lon}`;
      })
      .join('\n');
    this.actualizarAyudaCoordenada();
  }

  private actualizarAyudaCoordenada(): void {
    const ayuda = this.el('#ed-coord-ayuda');
    const latTexto = this.campo('ed-lat').value.trim();
    const lonTexto = this.campo('ed-lon').value.trim();
    if (latTexto === '' && lonTexto === '') {
      ayuda.textContent =
        'Sin latitud ni longitud: el stand se guardará sin coordenadas y saldrá un aviso.';
      return;
    }
    if (latTexto === '' || lonTexto === '') {
      ayuda.textContent =
        'Indica latitud y longitud, o deja las dos vacías para guardar el stand sin coordenadas.';
      return;
    }
    const lat = Number(latTexto.replace(',', '.'));
    const lon = Number(lonTexto.replace(',', '.'));
    try {
      const grplugin = formatearCoordenadaGRPlugin(lat, lon);
      ayuda.textContent = `GRPlugin: ${grplugin.lat} ${grplugin.lon} · AIP: ${formatearCoordenadaDMS(lat, lon)}`;
    } catch {
      ayuda.textContent = 'Latitud o longitud fuera de rango.';
    }
  }

  private numero(id: string, etiqueta: string, errores: string[]): number | null {
    const texto = this.campo(id).value.trim().replace(',', '.');
    if (texto === '') return null;
    const numero = Number(texto);
    if (!Number.isFinite(numero)) {
      errores.push(`${etiqueta}: "${texto}" no es un número válido.`);
      return null;
    }
    return numero;
  }

  private numeroObligatorio(id: string, etiqueta: string, errores: string[]): number {
    const valor = this.numero(id, etiqueta, errores);
    if (valor === null) {
      errores.push(`${etiqueta}: debes indicar un número válido.`);
      return Number.NaN;
    }
    return valor;
  }

  // Lee el formulario y construye el stand editado; devuelve errores si algo no es válido.
  private leerFormulario(
    db: AircraftDatabase | null = this.db,
    opcionesLectura: { derivados?: boolean; validar?: boolean } = {},
  ): { stand: Stand | null; errores: string[] } {
    const original = this.original;
    const opciones = this.opciones;
    if (original === null || opciones === null) return { stand: null, errores: ['No hay ningún stand abierto.'] };
    const errores: string[] = [];
    const conocidos = new Set(opciones.otrosDesignadores.map((otro) => otro.trim().toUpperCase()));

    // MAX ACFT: misma validación que al importar el AIP (código de la base o metros).
    const maxAcftTexto = this.campo('ed-maxacft').value.trim();
    const maxAcftNormalizado = normalizarMaxAcft(maxAcftTexto, db);
    if (maxAcftTexto !== '' && maxAcftNormalizado.valor === '') {
      errores.push(
        `Máx. aeronave: «${maxAcftTexto}» no válido. Escribe un código ICAO de la base de aeronaves o una medida en metros.`,
      );
    }

    const designador = this.campo('ed-designador').value.trim();
    const salida = this.select('ed-salida').value as Salida;
    const schengen = this.select('ed-schengen').value as CamposGrPlugin['schengen'];
    // Latitud y longitud son opcionales: vacías las dos = stand sin coordenadas.
    const latTexto = this.campo('ed-lat').value.trim().replace(',', '.');
    const lonTexto = this.campo('ed-lon').value.trim().replace(',', '.');
    let lat = Number.NaN;
    let lon = Number.NaN;
    if (latTexto !== '' && lonTexto !== '') {
      lat = Number(latTexto);
      lon = Number(lonTexto);
      if (!Number.isFinite(lat)) errores.push(`Latitud: "${latTexto}" no es un número válido.`);
      if (!Number.isFinite(lon)) errores.push(`Longitud: "${lonTexto}" no es un número válido.`);
    } else if (latTexto !== '' || lonTexto !== '') {
      errores.push(
        'Indica latitud y longitud, o deja las dos vacías para guardar el stand sin coordenadas.',
      );
    }
    const radio = this.numeroObligatorio('ed-radio', 'Radio', errores);
    const prioridadTexto = this.valorRadio('ed-priority');
    let prioridad = 0;
    if (prioridadTexto === null) {
      errores.push('PRIORITY: selecciona un valor.');
    } else {
      prioridad = Number(prioridadTexto);
    }

    // Cada grupo de círculos devuelve sus letras marcadas en el orden del catálogo.
    const letras = (grupo: string, permitidas: readonly string[]): string => {
      const marcadas = new Set(
        [
          ...this.contenido.querySelectorAll<HTMLInputElement>(
            `input[type="checkbox"][data-grupo="${grupo}"]:checked`,
          ),
        ].map((casilla) => casilla.value),
      );
      return permitidas.filter((letra) => marcadas.has(letra)).join('');
    };

    let heading: Heading | null = null;
    const gradosTexto = this.campo('ed-heading-grados').value.trim();
    const toleranciaTexto = this.campo('ed-heading-tol').value.trim();
    if (gradosTexto !== '' || toleranciaTexto !== '') {
      if (gradosTexto === '') {
        errores.push('HEADING: indica el rumbo en grados (o deja vacíos rumbo y tolerancia).');
      } else {
        const grados = Number(gradosTexto.replace(',', '.'));
        const tolerancia =
          toleranciaTexto === '' ? TOLERANCIA_HEADING_POR_DEFECTO : Number(toleranciaTexto.replace(',', '.'));
        if (!Number.isFinite(grados) || !Number.isFinite(tolerancia)) {
          errores.push('HEADING: el rumbo y la tolerancia deben ser números.');
        } else {
          heading = { grados, tolerancia };
        }
      }
    }

    const coord: Coordenada[] = [];
    const lineasCoord = this.area('ed-coord').value.split(/\r?\n/);
    lineasCoord.forEach((cruda, indice) => {
      const linea = cruda.trim();
      if (linea === '') return;
      const punto = parsearCoordenadaFlexible(linea);
      if (punto === null) {
        errores.push(`COORD línea ${indice + 1}: "${linea}" no es una coordenada válida.`);
      } else {
        coord.push(punto);
      }
    });

    const blocks: Bloqueo[] = [];
    for (const fila of this.contenido.querySelectorAll<HTMLElement>('#ed-bloqueos .editor-fila')) {
      const dato = (campo: string): string =>
        fila.querySelector<HTMLInputElement>(`[data-campo="${campo}"]`)?.value.trim() ?? '';
      const stands = partirListaDesignadores(dato('stands'), conocidos);
      const wingspan = dato('wingspan').toUpperCase();
      const longitudTexto = dato('length').replace(',', '.');
      if (stands.length === 0 && wingspan === '' && longitudTexto === '') continue;
      let length: number | null = null;
      if (longitudTexto !== '') {
        const numero = Number(longitudTexto);
        if (!Number.isFinite(numero)) errores.push(`BLOCKS: la longitud "${longitudTexto}" no es un número válido.`);
        else length = numero;
      }
      blocks.push({ stands, wingspan, length });
    }

    const limits: Limite[] = [];
    for (const fila of this.contenido.querySelectorAll<HTMLElement>('#ed-limites .editor-fila')) {
      const dato = (campo: string): string =>
        fila.querySelector<HTMLInputElement>(`[data-campo="${campo}"]`)?.value.trim() ?? '';
      const stands = partirLista(dato('stands'));
      const wingspan = dato('wingspan').toUpperCase();
      const limitado = dato('limitado').toUpperCase();
      const longitudTexto = dato('length').replace(',', '.');
      const limitadaTexto = dato('longitudLimitada').replace(',', '.');
      if (stands.length === 0 && wingspan === '' && limitado === '' && longitudTexto === '' && limitadaTexto === '') {
        continue;
      }
      let length: number | null = null;
      let longitudLimitada: number | null = null;
      if (longitudTexto !== '') {
        const numero = Number(longitudTexto);
        if (!Number.isFinite(numero)) errores.push(`LIMITS: la longitud "${longitudTexto}" no es un número válido.`);
        else length = numero;
      }
      if (limitadaTexto !== '') {
        const numero = Number(limitadaTexto);
        if (!Number.isFinite(numero)) {
          errores.push(`LIMITS: la longitud limitada "${limitadaTexto}" no es un número válido.`);
        } else {
          longitudLimitada = numero;
        }
      }
      limits.push({ stands, wingspan, limitado, length, longitudLimitada });
    }

    if (errores.length > 0) return { stand: null, errores };

    const stand: Stand = {
      id: original.id,
      icao: original.icao,
      designador,
      rampa: this.campo('ed-rampa').value.trim(),
      maxAcft: maxAcftNormalizado.valor,
      salida,
      radio,
      lat,
      lon,
      incompatibilidades: partirListaDesignadores(this.campo('ed-incompat').value, conocidos),
      use: letras('ed-use', USOS),
      wtc: letras('ed-wtc', CATEGORIAS_WTC),
      notWtc: letras('ed-notwtc', CATEGORIAS_WTC),
      callsign: partirLista(this.campo('ed-callsign').value),
      notCallsign: partirLista(this.campo('ed-notcallsign').value),
      schengen,
      atyp: partirLista(this.campo('ed-atyp').value),
      notAtyp: partirLista(this.campo('ed-notatyp').value),
      engineType: letras('ed-enginetype', TIPOS_MOTOR),
      notEngineType: letras('ed-notenginetype', TIPOS_MOTOR),
      priority: prioridad,
      wingspanMin: this.numero('ed-wingspan-min', 'WINGSPAN mínimo', errores) ?? null,
      wingspanMax: this.numero('ed-wingspan-max', 'WINGSPAN máximo', errores) ?? null,
      lengthMin: this.numero('ed-length-min', 'LENGTH mínimo', errores) ?? null,
      lengthMax: this.numero('ed-length-max', 'LENGTH máximo', errores) ?? null,
      heightMin: this.numero('ed-height-min', 'HEIGHT mínimo', errores) ?? null,
      heightMax: this.numero('ed-height-max', 'HEIGHT máximo', errores) ?? null,
      mtowMin: this.numero('ed-mtow-min', 'MTOW mínimo', errores) ?? null,
      mtowMax: this.numero('ed-mtow-max', 'MTOW máximo', errores) ?? null,
      codeMin: this.valorRadio('ed-code-min') ?? '',
      codeMax: this.valorRadio('ed-code-max') ?? '',
      adep: partirLista(this.campo('ed-adep').value),
      notAdep: partirLista(this.campo('ed-notadep').value),
      via: partirLista(this.campo('ed-via').value),
      notVia: partirLista(this.campo('ed-notvia').value),
      remarks: leerLineasRemarks(this.area('ed-remarks').value),
      notRemarks: leerLineasRemarks(this.area('ed-notremarks').value),
      manual: this.check('ed-manual').checked,
      area: this.check('ed-area').checked,
      heading,
      coord,
      blocks,
      limits,
      origen: original.origen,
    };
    if (original.activo !== undefined) stand.activo = original.activo;
    if (original.aipOriginal !== undefined) stand.aipOriginal = original.aipOriginal;
    if (original.grpluginOriginal !== undefined) stand.grpluginOriginal = original.grpluginOriginal;

    if (errores.length > 0) return { stand: null, errores };

    // Si cambia MAX ACFT, se recalculan CODE máximo y radio antes de validar.
    const conDerivados =
      opcionesLectura.derivados === false
        ? stand
        : recalcularDerivadosAlCambiarMaxAcft(original, stand, db);
    if (opcionesLectura.validar === false) return { stand: conDerivados, errores: [] };
    const deValidacion = validarStand(conDerivados, opciones.otrosDesignadores);
    if (deValidacion.length > 0) return { stand: null, errores: deValidacion };
    return { stand: conDerivados, errores: [] };
  }

  // Genera 24 puntos del círculo con centro en la latitud/longitud actuales y el
  // radio actual, y los copia al portapapeles en formato COORD de GRPlugin.
  private async copiarCirculoRadio(): Promise<void> {
    const estado = this.el<HTMLElement>('#ed-radio-circulo-estado');
    const errores: string[] = [];
    const lat = this.numeroObligatorio('ed-lat', 'Latitud', errores);
    const lon = this.numeroObligatorio('ed-lon', 'Longitud', errores);
    const radio = this.numeroObligatorio('ed-radio', 'Radio', errores);
    if (errores.length === 0) {
      if (lat < -90 || lat > 90) errores.push('Latitud: debe estar entre -90 y 90.');
      if (lon < -180 || lon > 180) errores.push('Longitud: debe estar entre -180 y 180.');
      if (radio <= 0) errores.push('Radio: debe ser mayor que 0 metros para generar el círculo.');
    }
    if (errores.length > 0) {
      this.mostrarErrores(errores);
      estado.hidden = false;
      estado.textContent = errores[0] ?? 'Revisa la posición y el radio.';
      return;
    }
    try {
      const texto = textoPuntosCirculoGRPlugin({ lat, lon }, radio);
      await window.standdeck.copiarAlPortapapeles(texto);
      estado.hidden = false;
      estado.textContent = `24 puntos copiados (radio ${radio} m, centro ${lat}, ${lon}).`;
      this.opciones?.alRegistrar?.(
        `Editor de ${this.original?.designador ?? 'stand'}: 24 puntos del círculo de radio ${radio} m copiados al portapapeles.`,
      );
    } catch (error) {
      const mensaje = mensajeDeError(error);
      estado.hidden = false;
      estado.textContent = `No se pudo copiar el círculo: ${mensaje}`;
      this.mostrarErrores([`No se pudo copiar el círculo: ${mensaje}`]);
    }
  }

  private async confirmar(): Promise<void> {
    const opciones = this.opciones;
    if (opciones === null) return;
    let db = this.db;
    if (db === null) {
      try {
        db = await window.standdeck.aircraftDb.get();
      } catch {
        db = null;
      }
      this.db = db;
    }
    const { stand, errores } = this.leerFormulario(db);
    if (stand === null) {
      this.mostrarErrores(errores);
      return;
    }
    this.mostrarErrores([]);
    this.botonGuardar.disabled = true;
    try {
      await opciones.alGuardar(stand);
      this.original = null;
      this.opciones = null;
      this.dialogo.close();
    } catch (error) {
      this.mostrarErrores([mensajeDeError(error)]);
    } finally {
      this.botonGuardar.disabled = false;
    }
  }

  private mostrarErrores(lista: readonly string[]): void {
    if (lista.length === 0) {
      this.errores.hidden = true;
      this.errores.textContent = '';
      return;
    }
    this.errores.innerHTML = `<ul>${lista.map((mensaje) => `<li>${escaparHtml(mensaje)}</li>`).join('')}</ul>`;
    this.errores.hidden = false;
    this.errores.scrollIntoView({ block: 'nearest' });
  }
}
