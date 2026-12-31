// Diálogos modales: carga de AIP por URL, importación de GRPlugin y confirmaciones.
import type {
  AnalisisGrPlugin,
  AvisoParseo,
  CambioStandImportacion,
  DatosAeropuerto,
  EstrategiaFusion,
  PrevisualizacionGrPlugin,
} from '../shared/types';
import { AEROPUERTOS, FIRS, nombreFir } from '../shared/aeropuertos';
import { esUrlAipValida, separarUrlsAip } from '../shared/urls-aip';
import { escaparHtml } from './util';

const PATRON_ICAO = /^[A-Z]{4}$/;
const PATRON_FIR = /^[A-Z0-9]{2,8}$/;
const MAX_NOMBRE_AEROPUERTO = 80;

function obtenerElemento<T extends HTMLElement>(raiz: ParentNode, selector: string): T {
  const elemento = raiz.querySelector<T>(selector);
  if (elemento === null) throw new Error(`Elemento no encontrado en la interfaz: ${selector}`);
  return elemento;
}

// Rellena una lista de sugerencias con los aeropuertos del catálogo.
function llenarDatalistAeropuertos(datalist: HTMLDataListElement, icaoActual = ''): void {
  const opciones = AEROPUERTOS.map((aeropuerto) => ({
    valor: aeropuerto.icao,
    texto: `${aeropuerto.icao} — ${aeropuerto.nombre}`,
  }));
  if (icaoActual !== '' && !opciones.some((opcion) => opcion.valor === icaoActual)) {
    opciones.push({ valor: icaoActual, texto: icaoActual });
  }
  datalist.replaceChildren(
    ...opciones.map(({ valor, texto }) => {
      const opcion = document.createElement('option');
      opcion.value = valor;
      opcion.textContent = texto;
      return opcion;
    }),
  );
}

// Rellena una lista de sugerencias con las FIR conocidas y las que ya existen.
function llenarDatalistFirs(
  datalist: HTMLDataListElement,
  codigosExistentes: readonly string[],
  firActual = '',
): void {
  const codigos = [
    ...new Set([
      ...FIRS.map((fir) => fir.codigo),
      ...codigosExistentes,
      ...(firActual !== '' ? [firActual] : []),
    ]),
  ];
  datalist.replaceChildren(
    ...codigos.map((codigo) => {
      const opcion = document.createElement('option');
      opcion.value = codigo;
      const nombre = nombreFir(codigo);
      opcion.textContent = nombre === codigo ? codigo : `${codigo} — ${nombre}`;
      return opcion;
    }),
  );
}

function normalizarFirFormulario(valor: string): string {
  return valor.trim().toUpperCase().replace(/\s+/g, '');
}

// --- Diálogo "Cargar AIP (URL)" ---------------------------------------------

export class DialogoUrl {
  private readonly dialogo: HTMLDialogElement;
  private readonly formulario: HTMLFormElement;
  private readonly entrada: HTMLTextAreaElement;
  private readonly entradaIcao: HTMLInputElement;
  private readonly sugerenciasIcao: HTMLDataListElement;
  private readonly error: HTMLElement;
  private readonly botonCancelar: HTMLButtonElement;
  private readonly obtenerUrlsAip: (icao: string) => Promise<string[]>;
  private alAceptar: ((icao: string, urls: string[]) => void) | null = null;
  private ultimaIcaoConsultada = '';
  private ultimasUrlsSugeridas = '';

  constructor(dialogo: HTMLDialogElement, obtenerUrlsAip: (icao: string) => Promise<string[]>) {
    this.dialogo = dialogo;
    this.formulario = obtenerElemento<HTMLFormElement>(dialogo, '#form-url');
    this.entrada = obtenerElemento<HTMLTextAreaElement>(dialogo, '#url-aip');
    this.entradaIcao = obtenerElemento<HTMLInputElement>(dialogo, '#url-icao');
    this.sugerenciasIcao = obtenerElemento<HTMLDataListElement>(dialogo, '#url-icao-sugerencias');
    this.error = obtenerElemento(dialogo, '#url-error');
    this.botonCancelar = obtenerElemento<HTMLButtonElement>(dialogo, '#url-cancelar');
    this.obtenerUrlsAip = obtenerUrlsAip;

    // Al escribir un ICAO se rellenan las URL recordadas de ese aeropuerto.
    this.entradaIcao.addEventListener('input', () => {
      if (PATRON_ICAO.test(this.entradaIcao.value.trim().toUpperCase())) {
        void this.rellenarUrlsRecordadas();
      }
    });
    this.entradaIcao.addEventListener('change', () => {
      void this.rellenarUrlsRecordadas();
    });
    this.botonCancelar.addEventListener('click', () => this.dialogo.close());
    this.formulario.addEventListener('submit', (evento) => {
      evento.preventDefault();
      const icao = this.entradaIcao.value.trim().toUpperCase();
      if (!PATRON_ICAO.test(icao)) {
        this.mostrarError('Escribe un código ICAO de 4 letras (por ejemplo LEPA)');
        return;
      }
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
      accion?.(icao, urls);
    });
    // Al cerrar con Esc se descarta la acción pendiente.
    this.dialogo.addEventListener('close', () => {
      this.alAceptar = null;
    });
  }

  abrir(
    icaoInicial: string,
    alAceptar: (icao: string, urls: string[]) => void,
    urlsIniciales: readonly string[] = [],
  ): void {
    this.alAceptar = alAceptar;
    this.entradaIcao.value = icaoInicial;
    llenarDatalistAeropuertos(this.sugerenciasIcao, icaoInicial);
    this.entrada.value = urlsIniciales.join('\n');
    this.ultimasUrlsSugeridas = this.entrada.value;
    this.ultimaIcaoConsultada = '';
    this.mostrarError(null);
    this.dialogo.showModal();
    if (icaoInicial !== '' && urlsIniciales.length === 0) void this.rellenarUrlsRecordadas();
    if (icaoInicial === '') {
      this.entradaIcao.focus();
    } else {
      this.entrada.focus();
      if (urlsIniciales.length > 0) this.entrada.select();
    }
  }

  private async rellenarUrlsRecordadas(): Promise<void> {
    const icao = this.entradaIcao.value.trim().toUpperCase();
    if (!PATRON_ICAO.test(icao) || icao === this.ultimaIcaoConsultada) return;
    this.ultimaIcaoConsultada = icao;
    let urls: string[];
    try {
      urls = await this.obtenerUrlsAip(icao);
    } catch {
      return;
    }
    if (!this.dialogo.open || this.entradaIcao.value.trim().toUpperCase() !== icao) return;
    if (urls.length === 0) return;
    const texto = urls.join('\n');
    const actual = this.entrada.value;
    // Solo rellena si el campo está vacío o solo tiene las URL sugeridas antes.
    if (actual.trim() === '' || actual === this.ultimasUrlsSugeridas) {
      this.entrada.value = texto;
      this.ultimasUrlsSugeridas = texto;
    }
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

// --- Diálogo "Cargar AIP (archivo)" ----------------------------------------

export class DialogoAipArchivo {
  private readonly dialogo: HTMLDialogElement;
  private readonly formulario: HTMLFormElement;
  private readonly entradaIcao: HTMLInputElement;
  private readonly sugerenciasIcao: HTMLDataListElement;
  private readonly error: HTMLElement;
  private readonly botonCancelar: HTMLButtonElement;
  private alAceptar: ((icao: string) => void) | null = null;

  constructor(dialogo: HTMLDialogElement) {
    this.dialogo = dialogo;
    this.formulario = obtenerElemento<HTMLFormElement>(dialogo, '#form-aip-archivo');
    this.entradaIcao = obtenerElemento<HTMLInputElement>(dialogo, '#aip-archivo-icao');
    this.sugerenciasIcao = obtenerElemento<HTMLDataListElement>(
      dialogo,
      '#aip-archivo-icao-sugerencias',
    );
    this.error = obtenerElemento(dialogo, '#aip-archivo-error');
    this.botonCancelar = obtenerElemento<HTMLButtonElement>(dialogo, '#aip-archivo-cancelar');

    this.botonCancelar.addEventListener('click', () => this.dialogo.close());
    this.formulario.addEventListener('submit', (evento) => {
      evento.preventDefault();
      const icao = this.entradaIcao.value.trim().toUpperCase();
      if (!PATRON_ICAO.test(icao)) {
        this.mostrarError('Escribe un código ICAO de 4 letras (por ejemplo LEPA)');
        return;
      }
      const accion = this.alAceptar;
      this.alAceptar = null;
      this.dialogo.close();
      accion?.(icao);
    });
    this.dialogo.addEventListener('close', () => {
      this.alAceptar = null;
    });
  }

  abrir(icaoInicial: string, alAceptar: (icao: string) => void): void {
    this.alAceptar = alAceptar;
    this.entradaIcao.value = icaoInicial;
    llenarDatalistAeropuertos(this.sugerenciasIcao, icaoInicial);
    this.mostrarError(null);
    this.dialogo.showModal();
    this.entradaIcao.focus();
    this.entradaIcao.select();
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

// --- Diálogo "Añadir / Editar aeropuerto" ----------------------------------

export class DialogoAeropuerto {
  private readonly dialogo: HTMLDialogElement;
  private readonly formulario: HTMLFormElement;
  private readonly titulo: HTMLElement;
  private readonly texto: HTMLElement;
  private readonly campoIcao: HTMLElement;
  private readonly entradaIcao: HTMLInputElement;
  private readonly sugerenciasIcao: HTMLDataListElement;
  private readonly entradaNombre: HTMLInputElement;
  private readonly entradaFir: HTMLInputElement;
  private readonly sugerenciasFir: HTMLDataListElement;
  private readonly error: HTMLElement;
  private readonly botonCancelar: HTMLButtonElement;
  private readonly botonAceptar: HTMLButtonElement;
  private modo: 'crear' | 'editar' = 'crear';
  private icaoFijo = '';
  private icaosExistentes: readonly string[] = [];
  private alAceptar: ((icao: string, datos: DatosAeropuerto) => void) | null = null;

  constructor(dialogo: HTMLDialogElement) {
    this.dialogo = dialogo;
    this.formulario = obtenerElemento<HTMLFormElement>(dialogo, '#form-aeropuerto');
    this.titulo = obtenerElemento(dialogo, '#dialogo-aeropuerto-titulo');
    this.texto = obtenerElemento(dialogo, '#aeropuerto-dialogo-texto');
    this.campoIcao = obtenerElemento(dialogo, '#campo-aeropuerto-icao');
    this.entradaIcao = obtenerElemento<HTMLInputElement>(dialogo, '#aeropuerto-icao-entrada');
    this.sugerenciasIcao = obtenerElemento<HTMLDataListElement>(
      dialogo,
      '#aeropuerto-icao-sugerencias',
    );
    this.entradaNombre = obtenerElemento<HTMLInputElement>(dialogo, '#nombre-aeropuerto-entrada');
    this.entradaFir = obtenerElemento<HTMLInputElement>(dialogo, '#fir-aeropuerto-entrada');
    this.sugerenciasFir = obtenerElemento<HTMLDataListElement>(
      dialogo,
      '#fir-aeropuerto-sugerencias',
    );
    this.error = obtenerElemento(dialogo, '#aeropuerto-error');
    this.botonCancelar = obtenerElemento<HTMLButtonElement>(dialogo, '#aeropuerto-cancelar');
    this.botonAceptar = obtenerElemento<HTMLButtonElement>(dialogo, '#aeropuerto-aceptar');

    this.botonCancelar.addEventListener('click', () => this.dialogo.close());
    this.formulario.addEventListener('submit', (evento) => {
      evento.preventDefault();
      const datos = this.leerFormulario();
      if (datos === null) return;
      const accion = this.alAceptar;
      this.alAceptar = null;
      this.dialogo.close();
      accion?.(datos.icao, { nombre: datos.nombre, fir: datos.fir });
    });
    this.dialogo.addEventListener('close', () => {
      this.alAceptar = null;
    });
  }

  abrirCrear(
    icaosExistentes: readonly string[],
    firsExistentes: readonly string[],
    alAceptar: (icao: string, datos: DatosAeropuerto) => void,
  ): void {
    this.modo = 'crear';
    this.icaoFijo = '';
    this.icaosExistentes = icaosExistentes;
    this.alAceptar = alAceptar;
    this.titulo.textContent = 'Añadir aeropuerto';
    this.texto.textContent =
      'Escribe el código ICAO del aeropuerto. El nombre y el FIR son opcionales y se pueden cambiar después.';
    this.campoIcao.hidden = false;
    this.entradaIcao.disabled = false;
    this.entradaIcao.value = '';
    llenarDatalistAeropuertos(this.sugerenciasIcao);
    this.entradaNombre.value = '';
    this.entradaFir.value = '';
    llenarDatalistFirs(this.sugerenciasFir, firsExistentes);
    this.botonAceptar.textContent = 'Añadir aeropuerto';
    this.mostrarError(null);
    this.dialogo.showModal();
    this.entradaIcao.focus();
  }

  abrirEditar(
    icao: string,
    datos: DatosAeropuerto,
    firsExistentes: readonly string[],
    alAceptar: (icao: string, datos: DatosAeropuerto) => void,
  ): void {
    this.modo = 'editar';
    this.icaoFijo = icao;
    this.alAceptar = alAceptar;
    this.titulo.textContent = `Editar aeropuerto ${icao}`;
    this.texto.textContent =
      'Cambia el nombre visible o el FIR al que pertenece. Déjalos vacíos para usar los valores originales.';
    this.campoIcao.hidden = true;
    this.entradaIcao.disabled = true;
    this.entradaIcao.value = icao;
    llenarDatalistAeropuertos(this.sugerenciasIcao, icao);
    this.entradaNombre.value = datos.nombre;
    this.entradaFir.value = datos.fir;
    llenarDatalistFirs(this.sugerenciasFir, firsExistentes, datos.fir);
    this.botonAceptar.textContent = 'Guardar cambios';
    this.mostrarError(null);
    this.dialogo.showModal();
    this.entradaNombre.focus();
    this.entradaNombre.select();
  }

  private leerFormulario(): { icao: string; nombre: string; fir: string } | null {
    const icao = this.modo === 'crear' ? this.entradaIcao.value.trim().toUpperCase() : this.icaoFijo;
    if (!PATRON_ICAO.test(icao)) {
      this.mostrarError('El ICAO debe tener 4 letras (por ejemplo LEPA)');
      return null;
    }
    if (this.modo === 'crear' && this.icaosExistentes.includes(icao)) {
      this.mostrarError(`El aeropuerto ${icao} ya existe`);
      return null;
    }
    const nombre = this.entradaNombre.value
      .replace(/[\u0000-\u001f\u007f]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    if (nombre.length > MAX_NOMBRE_AEROPUERTO) {
      this.mostrarError(`El nombre no puede superar los ${MAX_NOMBRE_AEROPUERTO} caracteres`);
      return null;
    }
    const fir = normalizarFirFormulario(this.entradaFir.value);
    if (fir !== '' && !PATRON_FIR.test(fir)) {
      this.mostrarError('El FIR debe tener entre 2 y 8 letras o números (por ejemplo LECB)');
      return null;
    }
    return { icao, nombre, fir };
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
      'Sustituye los datos GRPlugin de los stands por los del fichero y añade los nuevos. Conserva los stands y datos del AIP.',
  },
  {
    valor: 'solo-nuevos',
    titulo: 'Solo añadir nuevos',
    detalle: 'Añade los stands que no existan. No modifica los que ya existen.',
  },
];

const MAX_AVISOS_LISTADOS = 40;
const MAX_CAMBIOS_LISTADOS = 300;
const MAX_INCONGRUENCIAS_LISTADAS = 200;

const ETIQUETA_CAMBIO: Record<CambioStandImportacion['tipo'], string> = {
  nuevo: 'Nuevo',
  actualizado: 'Actualizado',
  ignorado: 'Ignorado',
  eliminado: 'Eliminado',
};

// Listado de cambios e incongruencias de la previsualización de un GRPlugin.
function htmlPrevisualizacion(previa: PrevisualizacionGrPlugin): string {
  const secciones: string[] = [];
  const incongruencias = previa.porIcao.flatMap((fila) =>
    fila.incongruencias.map((incongruencia) => ({ icao: fila.icao, ...incongruencia })),
  );
  for (const fila of previa.porIcao) {
    const mostrados = fila.cambios.slice(0, MAX_CAMBIOS_LISTADOS);
    const items = mostrados
      .map((cambio) => {
        const etiqueta =
          cambio.tipo === 'nuevo' && cambio.previamenteEliminado === true
            ? 'Nuevo (eliminado previamente)'
            : ETIQUETA_CAMBIO[cambio.tipo];
        const detalle = cambio.campos.length > 0 ? ` (${cambio.campos.join(', ')})` : '';
        return `<li><strong>${escaparHtml(cambio.designador)}</strong> · ${etiqueta}${escaparHtml(detalle)}</li>`;
      })
      .join('');
    const resto =
      fila.cambios.length > mostrados.length
        ? `<li class="grplugin-avisos__mas">… y ${fila.cambios.length - mostrados.length} más</li>`
        : '';
    const lista =
      fila.cambios.length > 0
        ? `<ul class="revision-lista-simple grplugin-cambios-lista">${items}${resto}</ul>`
        : '<p class="dialogo__pista">Sin cambios en los stands de este aeropuerto.</p>';
    secciones.push(`<div class="grplugin-cambios__icao">
      <h4>${escaparHtml(fila.icao)} · ${fila.nuevos} nuevos, ${fila.actualizados} actualizados, ${fila.ignorados} ignorados, ${fila.eliminados} eliminados</h4>
      ${lista}
    </div>`);
  }
  let html = `<h3>Listado de cambios</h3>${secciones.join('')}`;
  if (incongruencias.length > 0) {
    const mostradas = incongruencias.slice(0, MAX_INCONGRUENCIAS_LISTADAS);
    const items = mostradas
      .map(
        (incongruencia) =>
          `<li><strong>${escaparHtml(incongruencia.icao)} · ${escaparHtml(incongruencia.designador)}</strong> · ${escaparHtml(incongruencia.campo)}: AIP «${escaparHtml(incongruencia.aip)}» / GRPlugin «${escaparHtml(incongruencia.grplugin)}». ${escaparHtml(incongruencia.nota)}</li>`,
      )
      .join('');
    const resto =
      incongruencias.length > mostradas.length
        ? `<li class="grplugin-avisos__mas">… y ${incongruencias.length - mostradas.length} más</li>`
        : '';
    html +=
      `<h3>Incongruencias con el AIP (${incongruencias.length}) — prevalece el AIP</h3>` +
      `<ul class="revision-lista-simple grplugin-cambios-lista">${items}${resto}</ul>`;
  } else {
    html += '<p class="dialogo__pista">Sin incongruencias entre el GRPlugin y el AIP guardado.</p>';
  }
  return html;
}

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
  private previsualizar:
    | ((icaos: string[], estrategia: EstrategiaFusion) => Promise<PrevisualizacionGrPlugin>)
    | null = null;
  private tokenPrevisualizacion = 0;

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
        void this.actualizarPrevisualizacion();
      }
    });
    this.contenido.addEventListener('change', (evento) => {
      const objetivo = evento.target;
      if (!(objetivo instanceof HTMLInputElement)) return;
      if (objetivo.name === 'estrategia' || objetivo.closest('#grplugin-icaos') !== null) {
        void this.actualizarPrevisualizacion();
      }
    });
    this.dialogo.addEventListener('close', () => {
      this.alAplicar = null;
      this.previsualizar = null;
      this.tokenPrevisualizacion += 1;
    });
  }

  abrir(
    analisis: AnalisisGrPlugin,
    alAplicar: (icaos: string[], estrategia: EstrategiaFusion) => void,
    previsualizar?: (icaos: string[], estrategia: EstrategiaFusion) => Promise<PrevisualizacionGrPlugin>,
  ): void {
    this.alAplicar = alAplicar;
    this.previsualizar = previsualizar ?? null;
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
      <div id="grplugin-cambios" class="grplugin-cambios" aria-live="polite"></div>
      <details class="grplugin-detalle"${analisis.errores.length > 0 ? ' open' : ''}>
        <summary>Avisos y errores del fichero (${analisis.avisos.length + analisis.errores.length})</summary>
        ${listaAvisos('Errores', analisis.errores, 'grplugin-avisos--error')}
        ${listaAvisos('Avisos (líneas no reconocidas)', analisis.avisos, 'grplugin-avisos--aviso')}
      </details>`;

    this.dialogo.showModal();
    void this.actualizarPrevisualizacion();
  }

  // Calcula y muestra el listado de cambios e incongruencias de la selección.
  private async actualizarPrevisualizacion(): Promise<void> {
    const contenedor = this.contenido.querySelector<HTMLElement>('#grplugin-cambios');
    const previsualizar = this.previsualizar;
    if (contenedor === null || previsualizar === null) return;
    const icaos = [
      ...this.contenido.querySelectorAll<HTMLInputElement>('#grplugin-icaos input[type="checkbox"]:checked'),
    ].map((casilla) => casilla.value);
    if (icaos.length === 0) {
      contenedor.innerHTML = '<p class="dialogo__pista">Marca al menos un aeropuerto para ver el listado de cambios.</p>';
      return;
    }
    const marcada = this.contenido.querySelector<HTMLInputElement>('input[name="estrategia"]:checked');
    const estrategia = (marcada?.value ?? 'fusionar') as EstrategiaFusion;
    const token = this.tokenPrevisualizacion + 1;
    this.tokenPrevisualizacion = token;
    contenedor.innerHTML = '<p class="dialogo__pista">Calculando el listado de cambios…</p>';
    try {
      const previa = await previsualizar(icaos, estrategia);
      if (token !== this.tokenPrevisualizacion || !this.dialogo.open) return;
      contenedor.innerHTML = htmlPrevisualizacion(previa);
    } catch (error) {
      if (token !== this.tokenPrevisualizacion) return;
      const mensaje = error instanceof Error ? error.message : String(error);
      contenedor.innerHTML = `<p class="dialogo__error">No se pudo calcular el listado de cambios: ${escaparHtml(mensaje)}</p>`;
    }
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
