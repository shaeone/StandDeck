// Diálogo de edición masiva (Fase 4): campos comunes aplicables a varios stands.
// Conserva la misma estructura y campos que el editor individual; solo se envían
// al guardado los campos marcados y el resto se conserva.
import type { RestriccionSchengen, Salida, Stand } from '../shared/types';
import type { AircraftDatabase } from '../shared/aircraft-db';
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
import { formatearCoordenadaGRPlugin } from '../shared/coords';
import type { CambiosMasivos, CampoEdicionMasiva } from '../shared/edicion-masiva';
import { escaparHtml, mensajeDeError } from './util';
import { BuscadorAeronaves } from './buscador-aeronaves';
import {
  htmlOpcionesCirculos,
  opcionesDeCodigo,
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

function inputTexto(id: string, valor: string, placeholder = ''): string {
  const ph = placeholder === '' ? '' : ` placeholder="${escaparHtml(placeholder)}"`;
  return `<input id="${id}" class="masiva-control" type="text" autocomplete="off" spellcheck="false" disabled value="${escaparHtml(valor)}"${ph} />`;
}

function inputNumero(id: string, valor: string, extra = ''): string {
  return `<input id="${id}" class="masiva-control" type="number" step="any" autocomplete="off" disabled value="${escaparHtml(valor)}"${extra} />`;
}

function inputArea(id: string, valor: string, placeholder = ''): string {
  const ph = placeholder === '' ? '' : ` placeholder="${escaparHtml(placeholder)}"`;
  return `<textarea id="${id}" class="masiva-control" rows="2" spellcheck="false" disabled${ph}>${escaparHtml(valor)}</textarea>`;
}

function inputBuscador(id: string, valor: string): string {
  return `<div class="editor-buscador">
    <input id="${id}" class="masiva-control" type="text" autocomplete="off" spellcheck="false" disabled role="combobox" aria-autocomplete="list" aria-expanded="false" aria-controls="${id}-sugerencias" value="${escaparHtml(valor)}" placeholder="ICAO o nombre (p. ej. A320, Airbus) o metros (30 m)" />
    <div id="${id}-sugerencias" class="editor-sugerencias" role="listbox" aria-label="Sugerencias de aeronaves" hidden></div>
  </div>`;
}

// Cabecera de un campo editable en masa: casilla para marcar el campo y su etiqueta.
function cabeceraCampo(campo: string, etiqueta: string, idCheck = `masiva-check-${campo}`): string {
  return `<label class="masiva-campo__cabecera">
      <input type="checkbox" class="masiva-check" id="${idCheck}" data-campo="${campo}" />
      <span>${escaparHtml(etiqueta)}</span>
    </label>`;
}

function pistaHtml(pista: string): string {
  return pista === '' ? '' : `<span class="editor-pista">${escaparHtml(pista)}</span>`;
}

function campoHtml(
  campo: CampoEdicionMasiva,
  etiqueta: string,
  control: string,
  pista: string,
  ancho = false,
): string {
  return `<div class="masiva-campo${ancho ? ' masiva-campo--ancho' : ''}" data-campo="${campo}">
    ${cabeceraCampo(campo, etiqueta)}
    ${control}
    ${pistaHtml(pista)}
  </div>`;
}

// Campo que solo se edita en el editor individual (sin casilla de aplicar).
function campoFijoHtml(
  etiqueta: string,
  control: string,
  pista: string,
  ancho = false,
): string {
  return `<div class="masiva-campo masiva-campo--fijo${ancho ? ' masiva-campo--ancho' : ''}">
    <span class="masiva-campo__titulo">${escaparHtml(etiqueta)}</span>
    ${control}
    ${pistaHtml(pista)}
  </div>`;
}

function campoOpcionesHtml(
  campo: CampoEdicionMasiva,
  etiqueta: string,
  tipo: 'multiple' | 'unica',
  opciones: readonly OpcionCirculo[],
  pista: string,
  seleccionados: readonly string[],
): string {
  return campoHtml(
    campo,
    etiqueta,
    htmlOpcionesCirculos(`masiva-${campo}`, tipo, opciones, {
      deshabilitado: true,
      seleccionados,
      ariaLabel: etiqueta,
    }),
    pista,
    true,
  );
}

function campoBooleanoHtml(
  campo: CampoEdicionMasiva,
  etiqueta: string,
  textoValor: string,
  pista: string,
  valor: boolean,
): string {
  const control = `<label class="masiva-valor-check"><input type="checkbox" class="masiva-control" id="masiva-${campo}-valor" disabled${valor ? ' checked' : ''} /> ${escaparHtml(textoValor)}</label>`;
  return campoHtml(campo, etiqueta, control, pista);
}

// HEADING: dos campos como en el editor individual (grados y tolerancia), cada
// uno con su casilla para poder cambiar solo uno de los dos.
function campoHeadingHtml(grados: string, tolerancia: string): string {
  return `${campoHtml(
    'heading',
    'Heading (grados)',
    `<input id="masiva-heading-grados" class="masiva-control" type="number" step="any" autocomplete="off" disabled min="0" max="360" value="${escaparHtml(grados)}" />`,
    '0 a 360 · vacío = sin heading',
  )}
  <div class="masiva-campo" data-campo="heading">
    ${cabeceraCampo('heading', 'Heading (tolerancia)', 'masiva-check-heading-tol')}
    <input id="masiva-heading-tol" class="masiva-control" type="number" step="any" autocomplete="off" disabled min="0" max="180" value="${escaparHtml(tolerancia)}" />
    ${pistaHtml('0 a 180 · vacío = 20')}
  </div>`;
}

function plantillaMasiva(stands: readonly Stand[]): string {
  const comunDesignador = valorComun(stands, (stand) => stand.designador);
  const comunLat = valorComun(stands, (stand) =>
    Number.isFinite(stand.lat) ? String(stand.lat) : '',
  );
  const comunLon = valorComun(stands, (stand) =>
    Number.isFinite(stand.lon) ? String(stand.lon) : '',
  );
  const comunCoord = valorComun(stands, (stand) => stand.coord);
  const comunUse = valorComun(stands, (stand) => stand.use) ?? '';
  const comunWtc = valorComun(stands, (stand) => stand.wtc) ?? '';
  const comunNotWtc = valorComun(stands, (stand) => stand.notWtc) ?? '';
  const comunEngineType = valorComun(stands, (stand) => stand.engineType) ?? '';
  const comunNotEngineType = valorComun(stands, (stand) => stand.notEngineType) ?? '';
  const comunCallsign = valorComun(stands, (stand) => stand.callsign);
  const comunNotCallsign = valorComun(stands, (stand) => stand.notCallsign);
  const comunNotAdep = valorComun(stands, (stand) => stand.notAdep);
  const comunSchengen = valorComun(stands, (stand) => stand.schengen) ?? 'cualquiera';
  const comunAtyp = valorComun(stands, (stand) => stand.atyp);
  const comunNotAtyp = valorComun(stands, (stand) => stand.notAtyp);
  const comunAdep = valorComun(stands, (stand) => stand.adep);
  const comunVia = valorComun(stands, (stand) => stand.via);
  const comunNotVia = valorComun(stands, (stand) => stand.notVia);
  const comunPriority = valorComun(stands, (stand) => stand.priority);
  const comunWingspanMin = valorComun(stands, (stand) => stand.wingspanMin);
  const comunWingspan = valorComun(stands, (stand) => stand.wingspanMax);
  const comunLengthMin = valorComun(stands, (stand) => stand.lengthMin);
  const comunLength = valorComun(stands, (stand) => stand.lengthMax);
  const comunHeightMin = valorComun(stands, (stand) => stand.heightMin);
  const comunHeightMax = valorComun(stands, (stand) => stand.heightMax);
  const comunMtowMin = valorComun(stands, (stand) => stand.mtowMin);
  const comunMtowMax = valorComun(stands, (stand) => stand.mtowMax);
  const comunCodeMin = valorComun(stands, (stand) => stand.codeMin);
  const comunCodeMax = valorComun(stands, (stand) => stand.codeMax);
  const comunRemarks = valorComun(stands, (stand) => stand.remarks);
  const comunNotRemarks = valorComun(stands, (stand) => stand.notRemarks);
  const comunManual = valorComun(stands, (stand) => stand.manual) === true;
  const comunArea = valorComun(stands, (stand) => stand.area) === true;
  const comunHeading = valorComun(stands, (stand) => stand.heading);
  const comunRadio = valorComun(stands, (stand) => stand.radio);
  const comunSalida = valorComun(stands, (stand) => stand.salida);
  const comunMaxAcft = valorComun(stands, (stand) => stand.maxAcft) ?? '';
  const comunRampa = valorComun(stands, (stand) => stand.rampa) ?? '';
  const comunIncompat = valorComun(stands, (stand) => stand.incompatibilidades);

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
  const textoLista = (valor: readonly string[] | undefined): string =>
    valor === undefined ? '' : valor.join(', ');
  const textoRemarks = (valor: readonly string[][] | undefined): string =>
    valor === undefined ? '' : valor.map((linea) => linea.join(':')).join('\n');
  const textoCoord =
    comunCoord === undefined
      ? ''
      : comunCoord
          .map((punto) => {
            const formateada = formatearCoordenadaGRPlugin(punto.lat, punto.lon);
            return `${formateada.lat} ${formateada.lon}`;
          })
          .join('\n');
  const textoVarios = (valor: unknown): string =>
    valor === undefined ? 'Varios valores' : '';
  const headingGrados =
    comunHeading === undefined || comunHeading === null ? '' : String(comunHeading.grados);
  const headingTol =
    comunHeading === undefined || comunHeading === null ? '' : String(comunHeading.tolerancia);

  return `
  <p class="masiva-aviso">Marca la casilla de cada campo que quieras cambiar. Los campos sin marcar se conservan. El designador, la latitud, la longitud, la geometría COORD y los BLOCKS con umbral o LIMITS se editan en el editor individual.</p>

  <fieldset class="editor-grupo">
    <legend>Identificación y posición (AIP y STAND)</legend>
    <div class="editor-rejilla">
      ${campoFijoHtml(
        'Designador',
        inputTexto('masiva-designador', comunDesignador ?? '', textoVarios(comunDesignador)),
        'Solo se edita en el editor individual.',
      )}
      ${campoHtml(
        'rampa',
        'Rampa',
        inputTexto('masiva-rampa', comunRampa),
        'Rampa del stand',
      )}
      ${campoHtml(
        'maxAcft',
        'Máx. aeronave',
        inputBuscador('masiva-maxAcft', comunMaxAcft),
        'Escribe un ICAO o nombre (buscador) o metros tal cual los da el AIP (p. ej. 30 m)',
      )}
      ${campoHtml(
        'salida',
        'Salida',
        `<select id="masiva-salida" class="masiva-control" disabled>${opcionesSalida}</select>`,
        'Tipo de salida del stand',
      )}
      ${campoHtml(
        'radio',
        'Radio (m)',
        inputNumero('masiva-radio', textoComun(comunRadio), ' min="0" max="999.9"'),
        'Área circular del stand · 0 a 999.9',
      )}
      ${campoFijoHtml(
        'Latitud',
        inputTexto('masiva-lat', comunLat ?? '', textoVarios(comunLat)),
        'Grados decimales · solo se edita en el editor individual.',
      )}
      ${campoFijoHtml(
        'Longitud',
        inputTexto('masiva-lon', comunLon ?? '', textoVarios(comunLon)),
        'Grados decimales · solo se edita en el editor individual.',
      )}
      ${campoHtml(
        'incompatibilidades',
        'Incompatibilidades',
        inputTexto('masiva-incompatibilidades', textoLista(comunIncompat)),
        'Stands incompatibles, separados por comas o guiones (BLOCKS sin umbral); 50-52 = stands 50 y 52',
        true,
      )}
    </div>
  </fieldset>

  <fieldset class="editor-grupo">
    <legend>Restricciones de asignación (GRPlugin)</legend>
    <div class="editor-rejilla">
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
        'notWtc',
        'NOTWTC',
        'multiple',
        opcionesDeLetras(CATEGORIAS_WTC, ETIQUETA_WTC),
        'Categorías de estela que se bloquean. Vacío = ninguna bloqueada. Puedes marcar varias letras.',
        [...comunNotWtc],
      )}
      ${campoOpcionesHtml(
        'engineType',
        'ENGINETYPE',
        'multiple',
        opcionesDeLetras(TIPOS_MOTOR, ETIQUETA_MOTOR),
        'Vacío = todos los tipos de motor. Puedes marcar varias letras.',
        [...comunEngineType],
      )}
      ${campoOpcionesHtml(
        'notEngineType',
        'NOTENGINETYPE',
        'multiple',
        opcionesDeLetras(TIPOS_MOTOR, ETIQUETA_MOTOR),
        'Tipos de motor que se bloquean. Vacío = ninguno bloqueado. Puedes marcar varias letras.',
        [...comunNotEngineType],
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
        'schengen',
        'Schengen',
        `<select id="masiva-schengen" class="masiva-control" disabled>${opcionesSchengen}</select>`,
        'Restricción de país',
      )}
      ${campoHeadingHtml(headingGrados, headingTol)}
      ${campoBooleanoHtml(
        'manual',
        'MANUAL',
        'MANUAL · excluir de la asignación automática',
        'Marcado = activar en los seleccionados; desmarcado = desactivar.',
        comunManual,
      )}
      ${campoBooleanoHtml(
        'area',
        'AREA',
        'AREA · varias aeronaves a la vez',
        'Marcado = activar en los seleccionados; desmarcado = desactivar.',
        comunArea,
      )}
    </div>
  </fieldset>

  <fieldset class="editor-grupo">
    <legend>Tipo y tamaño de aeronave (GRPlugin)</legend>
    <div class="editor-rejilla">
      ${campoHtml(
        'atyp',
        'ATYP',
        inputTexto('masiva-atyp', textoLista(comunAtyp)),
        'Tipos ICAO permitidos, separados por comas (admite * final)',
        true,
      )}
      ${campoHtml(
        'notAtyp',
        'NOTATYP',
        inputTexto('masiva-notAtyp', textoLista(comunNotAtyp)),
        'Tipos ICAO bloqueados, separados por comas',
        true,
      )}
      ${campoHtml(
        'wingspanMin',
        'WINGSPAN mínimo (m)',
        inputNumero('masiva-wingspanMin', textoComun(comunWingspanMin), ' min="0" max="999.9"'),
        'Vacío = sin mínimo; si indicas mínimo, indica también el máximo',
      )}
      ${campoHtml(
        'wingspanMax',
        'WINGSPAN máximo (m)',
        inputNumero('masiva-wingspanMax', textoComun(comunWingspan), ' min="0" max="999.9"'),
        'Vacío = sin máximo',
      )}
      ${campoHtml(
        'lengthMin',
        'LENGTH mínimo (m)',
        inputNumero('masiva-lengthMin', textoComun(comunLengthMin), ' min="0" max="999.9"'),
        'Vacío = sin mínimo; si indicas mínimo, indica también el máximo',
      )}
      ${campoHtml(
        'lengthMax',
        'LENGTH máximo (m)',
        inputNumero('masiva-lengthMax', textoComun(comunLength), ' min="0" max="999.9"'),
        'Vacío = sin máximo',
      )}
      ${campoHtml(
        'heightMin',
        'HEIGHT mínimo (m)',
        inputNumero('masiva-heightMin', textoComun(comunHeightMin), ' min="0" max="999.9"'),
        'Vacío = sin mínimo; si indicas mínimo, indica también el máximo',
      )}
      ${campoHtml(
        'heightMax',
        'HEIGHT máximo (m)',
        inputNumero('masiva-heightMax', textoComun(comunHeightMax), ' min="0" max="999.9"'),
        'Vacío = sin máximo',
      )}
      ${campoHtml(
        'mtowMin',
        'MTOW mínimo (kg)',
        inputNumero('masiva-mtowMin', textoComun(comunMtowMin), ' min="0" max="10000000"'),
        'Vacío = sin mínimo; si indicas mínimo, indica también el máximo',
      )}
      ${campoHtml(
        'mtowMax',
        'MTOW máximo (kg)',
        inputNumero('masiva-mtowMax', textoComun(comunMtowMax), ' min="0" max="10000000"'),
        'Vacío = sin máximo',
      )}
      ${campoOpcionesHtml(
        'codeMin',
        'CODE mínimo',
        'unica',
        opcionesDeCodigo(),
        'Código OACI mínimo admitido (solo envergadura). — = sin código; si indicas mínimo, indica también el máximo.',
        comunCodeMin === undefined ? [] : [comunCodeMin],
      )}
      ${campoOpcionesHtml(
        'codeMax',
        'CODE máximo',
        'unica',
        opcionesDeCodigo(),
        'Código OACI máximo admitido (solo envergadura). — = sin código; debe ser igual o mayor que el mínimo.',
        comunCodeMax === undefined ? [] : [comunCodeMax],
      )}
    </div>
  </fieldset>

  <fieldset class="editor-grupo">
    <legend>Rutas y observaciones (GRPlugin)</legend>
    <div class="editor-rejilla">
      ${campoHtml(
        'callsign',
        'CALLSIGN',
        inputTexto('masiva-callsign', textoLista(comunCallsign)),
        'Callsigns permitidos, separados por comas',
        true,
      )}
      ${campoHtml(
        'notCallsign',
        'NOTCALLSIGN',
        inputTexto('masiva-notCallsign', textoLista(comunNotCallsign)),
        'Callsigns bloqueados, separados por comas',
        true,
      )}
      ${campoHtml(
        'adep',
        'ADEP',
        inputTexto('masiva-adep', textoLista(comunAdep)),
        'Aeropuertos de salida (ICAO completo o parcial), separados por comas',
        true,
      )}
      ${campoHtml(
        'notAdep',
        'NOTADEP',
        inputTexto('masiva-notAdep', textoLista(comunNotAdep)),
        'Aeropuertos de salida bloqueados, separados por comas',
        true,
      )}
      ${campoHtml(
        'via',
        'VIA',
        inputTexto('masiva-via', textoLista(comunVia)),
        'Puntos de la ruta, separados por comas',
        true,
      )}
      ${campoHtml(
        'notVia',
        'NOTVIA',
        inputTexto('masiva-notVia', textoLista(comunNotVia)),
        'Puntos de la ruta bloqueados, separados por comas',
        true,
      )}
      ${campoHtml(
        'remarks',
        'REMARKS',
        inputArea('masiva-remarks', textoRemarks(comunRemarks)),
        'Una línea REMARKS por línea; dentro de cada línea, textos separados por ":"',
        true,
      )}
      ${campoHtml(
        'notRemarks',
        'NOTREMARKS',
        inputArea('masiva-notRemarks', textoRemarks(comunNotRemarks)),
        'Una línea NOTREMARKS por línea; dentro de cada línea, textos separados por ":"',
        true,
      )}
    </div>
  </fieldset>

  <fieldset class="editor-grupo">
    <legend>BLOCKS con umbral y LIMITS (GRPlugin)</legend>
    <p class="editor-pista">BLOCKS con umbral y LIMITS se editan solo en el editor individual de cada stand; la edición masiva no los cambia. Los BLOCKS sin umbral se editan arriba en Incompatibilidades.</p>
  </fieldset>

  <fieldset class="editor-grupo">
    <legend>Geometría poligonal (GRPlugin, líneas COORD)</legend>
    <div class="editor-rejilla">
      ${campoFijoHtml(
        'COORD',
        inputArea('masiva-coord', textoCoord, textoVarios(comunCoord)),
        'Un vértice por línea: N040.27.38.990 W003.34.00.450 o 40.4939 -3.5639 · COORD solo se edita en el editor individual.',
        true,
      )}
    </div>
  </fieldset>`;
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
      const contenedor = objetivo.closest('.masiva-campo');
      const controles =
        contenedor?.querySelectorAll<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>(
          '.masiva-control',
        ) ?? [];
      for (const control of controles) control.disabled = !objetivo.checked;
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

  private casillaMarcada(id: string): boolean {
    return this.contenido.querySelector<HTMLInputElement>(`#${id}`)?.checked ?? false;
  }

  private marcado(campo: CampoEdicionMasiva): boolean {
    return this.casillaMarcada(`masiva-check-${campo}`);
  }

  private texto(campo: string): string {
    const control = this.contenido.querySelector<HTMLInputElement | HTMLTextAreaElement>(
      `#masiva-${campo}`,
    );
    return control?.value.trim() ?? '';
  }

  private seleccion(campo: CampoEdicionMasiva): string {
    return this.contenido.querySelector<HTMLSelectElement>(`#masiva-${campo}`)?.value ?? '';
  }

  private numeroObligatorio(campo: string): number {
    const texto = this.texto(campo).replace(',', '.');
    return texto === '' ? Number.NaN : Number(texto);
  }

  private letras(campo: CampoEdicionMasiva, permitidas: readonly string[]): string {
    const marcadas = new Set(
      [
        ...this.contenido.querySelectorAll<HTMLInputElement>(
          `input[type="checkbox"][data-grupo="masiva-${campo}"]:checked`,
        ),
      ].map((casilla) => casilla.value),
    );
    return permitidas.filter((letra) => marcadas.has(letra)).join('');
  }

  private valorRadio(campo: CampoEdicionMasiva): string | null {
    return (
      this.contenido.querySelector<HTMLInputElement>(
        `input[type="radio"][name="masiva-${campo}"]:checked`,
      )?.value ?? null
    );
  }

  private numeroOpcional(campo: string): number | null {
    const texto = this.texto(campo).replace(',', '.');
    return texto === '' ? null : Number(texto);
  }

  private leerCambios(errores: string[]): CambiosMasivos {
    const cambios: CambiosMasivos = {};
    if (this.marcado('use')) cambios.use = this.letras('use', USOS);
    if (this.marcado('wtc')) cambios.wtc = this.letras('wtc', CATEGORIAS_WTC);
    if (this.marcado('notWtc')) cambios.notWtc = this.letras('notWtc', CATEGORIAS_WTC);
    if (this.marcado('engineType')) cambios.engineType = this.letras('engineType', TIPOS_MOTOR);
    if (this.marcado('notEngineType')) cambios.notEngineType = this.letras('notEngineType', TIPOS_MOTOR);
    if (this.marcado('callsign')) cambios.callsign = partirLista(this.texto('callsign'));
    if (this.marcado('notCallsign')) cambios.notCallsign = partirLista(this.texto('notCallsign'));
    if (this.marcado('schengen')) cambios.schengen = this.seleccion('schengen') as RestriccionSchengen;
    if (this.marcado('atyp')) cambios.atyp = partirLista(this.texto('atyp'));
    if (this.marcado('notAtyp')) cambios.notAtyp = partirLista(this.texto('notAtyp'));
    if (this.marcado('priority')) {
      const prioridad = this.valorRadio('priority');
      cambios.priority = prioridad === null ? Number.NaN : Number(prioridad);
    }
    if (this.marcado('codeMin')) {
      const codigo = this.valorRadio('codeMin');
      if (codigo === null) errores.push('CODE mínimo: elige una opción (— = sin código).');
      else cambios.codeMin = codigo;
    }
    if (this.marcado('codeMax')) {
      const codigo = this.valorRadio('codeMax');
      if (codigo === null) errores.push('CODE máximo: elige una opción (— = sin código).');
      else cambios.codeMax = codigo;
    }
    if (this.marcado('wingspanMin')) cambios.wingspanMin = this.numeroOpcional('wingspanMin');
    if (this.marcado('wingspanMax')) cambios.wingspanMax = this.numeroOpcional('wingspanMax');
    if (this.marcado('lengthMin')) cambios.lengthMin = this.numeroOpcional('lengthMin');
    if (this.marcado('lengthMax')) cambios.lengthMax = this.numeroOpcional('lengthMax');
    if (this.marcado('heightMin')) cambios.heightMin = this.numeroOpcional('heightMin');
    if (this.marcado('heightMax')) cambios.heightMax = this.numeroOpcional('heightMax');
    if (this.marcado('mtowMin')) cambios.mtowMin = this.numeroOpcional('mtowMin');
    if (this.marcado('mtowMax')) cambios.mtowMax = this.numeroOpcional('mtowMax');
    if (this.marcado('adep')) cambios.adep = partirLista(this.texto('adep'));
    if (this.marcado('notAdep')) cambios.notAdep = partirLista(this.texto('notAdep'));
    if (this.marcado('via')) cambios.via = partirLista(this.texto('via'));
    if (this.marcado('notVia')) cambios.notVia = partirLista(this.texto('notVia'));
    if (this.marcado('radio')) cambios.radio = this.numeroObligatorio('radio');
    if (this.marcado('salida')) cambios.salida = this.seleccion('salida') as Salida;
    if (this.marcado('maxAcft')) cambios.maxAcft = this.texto('maxAcft');
    if (this.marcado('rampa')) cambios.rampa = this.texto('rampa');
    if (this.marcado('incompatibilidades')) {
      cambios.incompatibilidades = partirLista(this.texto('incompatibilidades'));
    }
    if (this.marcado('remarks')) cambios.remarks = leerLineasRemarks(this.texto('remarks'));
    if (this.marcado('notRemarks')) cambios.notRemarks = leerLineasRemarks(this.texto('notRemarks'));
    if (this.marcado('manual')) {
      cambios.manual =
        this.contenido.querySelector<HTMLInputElement>('#masiva-manual-valor')?.checked ?? false;
    }
    if (this.marcado('area')) {
      cambios.area =
        this.contenido.querySelector<HTMLInputElement>('#masiva-area-valor')?.checked ?? false;
    }
    if (this.marcado('heading') || this.casillaMarcada('masiva-check-heading-tol')) {
      const gradosTexto = this.texto('heading-grados');
      const toleranciaTexto = this.texto('heading-tol');
      if (gradosTexto === '' && toleranciaTexto === '') {
        cambios.heading = null;
      } else if (gradosTexto === '') {
        errores.push('HEADING: indica el rumbo en grados (o deja vacíos rumbo y tolerancia).');
      } else {
        const grados = Number(gradosTexto.replace(',', '.'));
        const tolerancia =
          toleranciaTexto === ''
            ? TOLERANCIA_HEADING_POR_DEFECTO
            : Number(toleranciaTexto.replace(',', '.'));
        cambios.heading = { grados, tolerancia };
      }
    }
    return cambios;
  }

  private async confirmar(): Promise<void> {
    const opciones = this.opciones;
    if (opciones === null) return;
    const erroresPrevios: string[] = [];
    const cambios = this.leerCambios(erroresPrevios);
    if (erroresPrevios.length > 0) {
      this.mostrarErrores(erroresPrevios);
      return;
    }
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
