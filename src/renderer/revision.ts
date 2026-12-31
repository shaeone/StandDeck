// Diálogo de revisión de cambios al recargar el AIP (Fase 3.5) y resumen de la
// importación inicial. Muestra los campos modificados, los stands nuevos y los
// que desaparecen del AIP, permite editar los valores AIP y los stands nuevos
// antes de aplicarlos e importa solo lo que el usuario marque.
import type {
  CambioCampoAip,
  CampoAip,
  EdicionCampoAip,
  EdicionStandAip,
  RevisionAip,
  SeleccionRevisionAip,
  StandAIP,
} from '../shared/types';
import { ETIQUETA_SALIDA, SALIDAS } from '../shared/defaults';
import { normalizarMaxAcft, type AircraftDatabase } from '../shared/aircraft-db';
import { claveStand } from '../shared/emparejamiento';
import { escaparHtml } from './util';
import { BuscadorAeronaves } from './buscador-aeronaves';

export interface AccionesRevision {
  alAplicar: (seleccion: SeleccionRevisionAip) => void;
  alCancelar: () => void;
  alSeleccionarEnMapa: (
    designador: string,
    alElegir: (lat: number, lon: number) => void,
    alCancelar: () => void,
  ) => void;
}

function obtenerElemento<T extends HTMLElement>(raiz: ParentNode, selector: string): T {
  const elemento = raiz.querySelector<T>(selector);
  if (elemento === null) throw new Error(`Elemento no encontrado en la interfaz: ${selector}`);
  return elemento;
}

let secuenciaListaSugerencias = 0;

function idListaSugerencias(): string {
  secuenciaListaSugerencias += 1;
  return `revision-sugerencias-${secuenciaListaSugerencias}`;
}

function valorHtml(valor: string): string {
  return valor === '' ? '<span class="vacio">—</span>' : escaparHtml(valor);
}

function opcionesSalida(seleccionada: StandAIP['salida']): string {
  return SALIDAS.map(
    (salida) =>
      `<option value="${salida}"${salida === seleccionada ? ' selected' : ''}>${escaparHtml(ETIQUETA_SALIDA[salida])}</option>`,
  ).join('');
}

function salidaDeEtiqueta(etiqueta: string): StandAIP['salida'] {
  return SALIDAS.find((salida) => ETIQUETA_SALIDA[salida] === etiqueta) ?? 'desconocida';
}

function posicionDeTexto(valor: string): { lat: number; lon: number } {
  const texto = valor.trim();
  if (texto === '' || !/^-?\d/.test(texto)) return { lat: Number.NaN, lon: Number.NaN };
  const [latTexto = '', lonTexto = ''] = texto.split(',').map((parte) => parte.trim());
  return { lat: Number(latTexto), lon: Number(lonTexto) };
}

// Control editable del valor AIP de un campo modificado.
function controlCambioAip(id: string, designador: string, cambio: CambioCampoAip): string {
  const datos = `data-edicion-campo="${cambio.campo}" data-id="${escaparHtml(id)}"`;
  const aria = `aria-label="${escaparHtml(`${cambio.etiqueta} del stand ${designador} (valor AIP)`)}"`;
  if (cambio.campo === 'salida') {
    return `<select ${datos} class="revision-entrada revision-entrada--cambio" ${aria}>${opcionesSalida(salidaDeEtiqueta(cambio.nuevo))}</select>`;
  }
  if (cambio.campo === 'posicion') {
    // Siempre editable: si el AIP no trae coordenadas, los campos van vacíos
    // para poder introducirlas antes de aplicar la revisión.
    const posicion = posicionDeTexto(cambio.nuevo);
    const hayPosicion = Number.isFinite(posicion.lat) && Number.isFinite(posicion.lon);
    const lat = hayPosicion ? String(posicion.lat) : '';
    const lon = hayPosicion ? String(posicion.lon) : '';
    const pista = hayPosicion
      ? ''
      : ' title="El AIP no trae coordenadas; escríbelas aquí para introducirlas"';
    const placeholder = hayPosicion ? '' : ' placeholder="lat"';
    const placeholderLon = hayPosicion ? '' : ' placeholder="lon"';
    return `<span class="revision-cambio__posicion">
      <input type="number" step="any" ${datos} data-posicion="lat" class="revision-entrada revision-entrada--coord" value="${escaparHtml(lat)}"${placeholder} ${aria}${pista} autocomplete="off" />
      <input type="number" step="any" ${datos} data-posicion="lon" class="revision-entrada revision-entrada--coord" value="${escaparHtml(lon)}"${placeholderLon} ${aria}${pista} autocomplete="off" />
    </span>`;
  }
  if (cambio.campo === 'maxAcft') {
    const idLista = idListaSugerencias();
    return `<div class="editor-buscador revision-buscador">
      <input type="text" ${datos} class="revision-entrada revision-entrada--cambio revision-entrada--max" value="${escaparHtml(cambio.nuevo)}" placeholder="ICAO o metros" title="Escribe un ICAO o nombre (buscador) o metros; también puedes escribirlo a mano" ${aria} autocomplete="off" spellcheck="false" role="combobox" aria-autocomplete="list" aria-expanded="false" aria-controls="${idLista}" />
      <div id="${idLista}" class="editor-sugerencias revision-sugerencias" role="listbox" aria-label="Sugerencias de aeronaves" hidden></div>
    </div>`;
  }
  const ancho = cambio.campo === 'incompatibilidades' ? 'revision-entrada--incomp' : 'revision-entrada--corta';
  return `<input type="text" ${datos} class="revision-entrada revision-entrada--cambio ${ancho}" value="${escaparHtml(cambio.nuevo)}" ${aria} autocomplete="off" />`;
}

// Fila editable de un stand nuevo en el resumen de la importación.
function filaAlta(aip: StandAIP, previamenteEliminado = false): string {
  const designador = escaparHtml(aip.designador);
  const clave = escaparHtml(claveStand(aip.designador, aip.rampa));
  const rampa = aip.rampa.trim();
  const etiqueta = rampa === '' ? designador : `${designador} (${escaparHtml(rampa)})`;
  const latValor = Number.isFinite(aip.lat) ? String(aip.lat) : '';
  const lonValor = Number.isFinite(aip.lon) ? String(aip.lon) : '';
  const botonMapa =
    latValor === '' || lonValor === ''
      ? `<button type="button" class="boton-mapa-posicion" data-accion="seleccionar-alta-en-mapa" data-alta="${clave}" title="Elige la posición de este stand haciendo clic en el mapa">Seleccionar en mapa</button>`
      : '';
  const marcaPrevia = previamenteEliminado
    ? ' <span class="revision-alta__previa" title="Este stand ya existía y se eliminó en la app. Se vuelve a ofrecer desmarcado.">Eliminado previamente</span>'
    : '';
  const marcada = previamenteEliminado ? '' : ' checked';
  const idListaMax = idListaSugerencias();
  return `<tr class="revision-alta${previamenteEliminado ? ' revision-alta--previa' : ''}" data-alta="${clave}">
    <td class="revision-alta__marca"><input type="checkbox" data-tipo="alta" value="${clave}"${marcada} aria-label="Importar el stand ${etiqueta}" /></td>
    <td class="revision-designador">${etiqueta}${marcaPrevia}</td>
    <td><input type="text" data-edicion="rampa" class="revision-entrada revision-entrada--corta" value="${escaparHtml(aip.rampa)}" aria-label="Rampa del stand ${designador}" autocomplete="off" /></td>
    <td><div class="editor-buscador revision-buscador">
      <input type="text" data-edicion="maxAcft" class="revision-entrada revision-entrada--max" value="${escaparHtml(aip.maxAcft)}" placeholder="ICAO o metros" title="Escribe un ICAO o nombre (buscador) o metros; también puedes escribirlo a mano" aria-label="Máx. aeronave del stand ${designador}" autocomplete="off" spellcheck="false" role="combobox" aria-autocomplete="list" aria-expanded="false" aria-controls="${idListaMax}" />
      <div id="${idListaMax}" class="editor-sugerencias revision-sugerencias" role="listbox" aria-label="Sugerencias de aeronaves" hidden></div>
    </div></td>
    <td><select data-edicion="salida" class="revision-entrada" aria-label="Salida del stand ${designador}">${opcionesSalida(aip.salida)}</select></td>
    <td><input type="text" data-edicion="incompatibilidades" class="revision-entrada revision-entrada--incomp" value="${escaparHtml(aip.incompatibilidades.join(', '))}" placeholder="Separados por comas" aria-label="Incompatibilidades del stand ${designador}" autocomplete="off" /></td>
    <td><input type="number" data-edicion="lat" class="revision-entrada revision-entrada--coord" step="any" value="${latValor}" aria-label="Latitud del stand ${designador}" autocomplete="off" /></td>
    <td><input type="number" data-edicion="lon" class="revision-entrada revision-entrada--coord" step="any" value="${lonValor}" aria-label="Longitud del stand ${designador}" autocomplete="off" /></td>
    <td class="revision-alta__mapa">${botonMapa}</td>
  </tr>`;
}

export class DialogoRevision {
  private readonly dialogo: HTMLDialogElement;
  private readonly titulo: HTMLElement;
  private readonly contenido: HTMLElement;
  private readonly error: HTMLElement;
  private readonly botonCancelar: HTMLButtonElement;
  private readonly botonAplicar: HTMLButtonElement;
  private alAplicar: ((seleccion: SeleccionRevisionAip) => void) | null = null;
  private alCancelar: (() => void) | null = null;
  private altasOriginales = new Map<string, StandAIP>();
  private cambiosOriginales = new Map<string, CambioCampoAip>();
  private alSeleccionarEnMapa: AccionesRevision['alSeleccionarEnMapa'] | null = null;
  private cerrandoParaMapa = false;
  private altaEnMapa: string | null = null;
  private db: AircraftDatabase | null = null;
  private buscadores: Array<{
    entrada: HTMLInputElement;
    lista: HTMLElement;
    buscador: BuscadorAeronaves;
  }> = [];

  constructor(dialogo: HTMLDialogElement) {
    this.dialogo = dialogo;
    this.titulo = obtenerElemento(dialogo, '#revision-titulo');
    this.contenido = obtenerElemento(dialogo, '#revision-contenido');
    this.error = obtenerElemento(dialogo, '#revision-error');
    this.botonCancelar = obtenerElemento<HTMLButtonElement>(dialogo, '#revision-cancelar');
    this.botonAplicar = obtenerElemento<HTMLButtonElement>(dialogo, '#revision-aplicar');

    this.botonCancelar.addEventListener('click', () => this.dialogo.close());
    this.botonAplicar.addEventListener('click', () => this.confirmar());

    this.contenido.addEventListener('click', (evento) => {
      const objetivo = evento.target instanceof Element ? evento.target : null;
      const botonMapa = objetivo?.closest('[data-accion="seleccionar-alta-en-mapa"]') ?? null;
      if (botonMapa !== null) {
        const clave = botonMapa.getAttribute('data-alta') ?? '';
        if (clave !== '') this.seleccionarAltaEnMapa(clave);
        return;
      }
      const boton = objetivo?.closest('button') ?? null;
      if (boton === null || boton.id === '') return;
      if (boton.id === 'revision-marcar-todo' || boton.id === 'revision-desmarcar-todo') {
        const marcar = boton.id === 'revision-marcar-todo';
        for (const casilla of this.contenido.querySelectorAll<HTMLInputElement>('input[data-tipo]')) {
          casilla.checked = marcar;
        }
        this.actualizarContador();
      }
    });
    this.contenido.addEventListener('change', (evento) => {
      if (evento.target instanceof HTMLInputElement && evento.target.dataset['tipo'] !== undefined) {
        this.actualizarContador();
      }
    });
    // La lista de sugerencias es flotante: se recoloca al mover la tabla o la ventana.
    this.contenido.addEventListener('scroll', () => this.posicionarSugerenciasVisibles(), true);
    window.addEventListener('resize', () => this.posicionarSugerenciasVisibles());

    // Esc o Cancelar descartan la revisión. Tras aplicar, alCancelar ya es null.
    this.dialogo.addEventListener('close', () => {
      // Cierre temporal para elegir coordenadas en el mapa: se conserva el resumen.
      if (this.cerrandoParaMapa) {
        this.cerrandoParaMapa = false;
        for (const item of this.buscadores) item.buscador.cerrar();
        return;
      }
      for (const item of this.buscadores) item.buscador.cerrar();
      this.buscadores = [];
      const cancelar = this.alCancelar;
      this.alAplicar = null;
      this.alCancelar = null;
      this.alSeleccionarEnMapa = null;
      this.altaEnMapa = null;
      cancelar?.();
    });
  }

  abrir(
    revision: RevisionAip,
    acciones: AccionesRevision,
    db: AircraftDatabase | null = null,
  ): void {
    this.alAplicar = acciones.alAplicar;
    this.alCancelar = acciones.alCancelar;
    this.alSeleccionarEnMapa = acciones.alSeleccionarEnMapa;
    this.db = db;
    this.cerrandoParaMapa = false;
    this.altaEnMapa = null;
    this.mostrarError(null);
    for (const item of this.buscadores) item.buscador.cerrar();
    this.buscadores = [];
    this.altasOriginales = new Map(
      revision.altas.map((aip) => [claveStand(aip.designador, aip.rampa), aip]),
    );
    this.cambiosOriginales = new Map(
      revision.modificados.flatMap((modificado) =>
        modificado.cambios.map((cambio) => [`${modificado.id}\u0000${cambio.campo}`, cambio] as const),
      ),
    );
    const altasPrevias = new Set(revision.altasPreviamenteEliminadas ?? []);

    const importacionInicial =
      revision.standsActuales === 0 &&
      revision.modificados.length === 0 &&
      revision.bajas.length === 0 &&
      revision.altas.length > 0;
    this.titulo.textContent = importacionInicial ? 'Resumen de la importación' : 'Revisión de cambios del AIP';
    this.botonAplicar.textContent = importacionInicial ? 'Importar seleccionados' : 'Aplicar seleccionados';

    const totalCampos = revision.modificados.reduce((suma, stand) => suma + stand.cambios.length, 0);
    const totalAjustesMax = revision.maxAcftAjustes.length;
    const partes: string[] = [];

    if (revision.modificados.length > 0) {
      const filas = revision.modificados
        .map((modificado) => {
          const filaConflicto = modificado.cambios.some((cambio) => cambio.conflicto);
          const cambios = modificado.cambios
            .map((cambio) => {
              const aviso = cambio.aviso !== undefined
                ? ` <span class="revision-aviso revision-aviso--posicion" title="La posición actual y la del AIP difieren en más de 25 m. La casilla llega desmarcada para verificarlo manualmente.">${escaparHtml(cambio.aviso)}</span>`
                : cambio.conflicto
                  ? ' <span class="revision-aviso" title="El valor actual no coincide con el del AIP anterior. Márcalo solo si quieres sustituirlo por el del AIP nuevo.">valor distinto del AIP anterior</span>'
                  : '';
              const idCasilla = `revision-campo-${escaparHtml(modificado.id)}-${cambio.campo}`;
              return `<div class="revision-cambio${cambio.conflicto ? ' revision-cambio--conflicto' : ''}" data-cambio-id="${escaparHtml(modificado.id)}" data-cambio-campo="${cambio.campo}">
                <input type="checkbox" id="${idCasilla}" data-tipo="campo" data-id="${escaparHtml(modificado.id)}" data-campo="${cambio.campo}" data-stand="${escaparHtml(modificado.designador)}"${cambio.conflicto ? '' : ' checked'} aria-label="Aplicar ${escaparHtml(cambio.etiqueta)} del stand ${escaparHtml(modificado.designador)}" />
                <label class="revision-cambio__etiqueta" for="${idCasilla}">
                  <span class="revision-campo">${escaparHtml(cambio.etiqueta)}:</span>
                  <span class="revision-valor-grupo" title="Valor actual en la app">
                    <span class="revision-etiqueta">App</span>
                    <span class="revision-valor">${valorHtml(cambio.actual)}</span>
                  </span>
                </label>
                <span class="revision-flecha" aria-hidden="true">→</span>
                <span class="revision-valor-grupo" title="Valor del AIP nuevo (editable; prevalece sobre el de la app)">
                  <span class="revision-etiqueta revision-etiqueta--aip">AIP</span>
                  ${controlCambioAip(modificado.id, modificado.designador, cambio)}
                </span>${aviso}
              </div>`;
            })
            .join('');
          return `<tr class="revision-fila${filaConflicto ? ' revision-fila--conflicto' : ''}">
            <td class="revision-designador">${escaparHtml(modificado.designador)}</td>
            <td><div class="revision-cambios">${cambios}</div></td>
          </tr>`;
        })
        .join('');
      partes.push(`<h3>Campos modificados (${totalCampos} en ${revision.modificados.length} stands)</h3>
        <p class="dialogo__pista">Una línea por stand. Marca cada cambio que quieras aplicar y, si hace falta, edita el valor del AIP nuevo (a la izquierda tienes el valor actual de la app).</p>
        <table class="revision-tabla">
          <thead><tr><th>Stand</th><th>Cambios (App → AIP nuevo editable; prevalece el AIP)</th></tr></thead>
          <tbody>${filas}</tbody>
        </table>`);
    }

    if (revision.altas.length > 0) {
      const filas = revision.altas
        .map((aip) => filaAlta(aip, altasPrevias.has(aip.designador)))
        .join('');
      const tituloAltas = importacionInicial
        ? `Stands a importar (${revision.altas.length})`
        : `Nuevos o eliminados previamente en el AIP (${revision.altas.length})`;
      const notaPrevias =
        altasPrevias.size > 0
          ? ` Los marcados como «Eliminado previamente» (${altasPrevias.size}) llegan desmarcados: márcalos solo si quieres volver a importarlos.`
          : '';
      partes.push(`<h3>${tituloAltas}</h3>
        <p class="dialogo__pista">Puedes editar los datos de cada stand antes de importarlo. En «Máx. aeronave» solo se admite un código ICAO o una medida en metros; si hay dos aeronaves, se elige la de mayor tamaño. Los stands sin coordenadas no se pueden importar: añádeles Lat y Lon o usa «Seleccionar en mapa»; si falta la posición, la importación dará error.${notaPrevias} Desmarca los que no quieras importar.</p>
        <div class="revision-altas-scroll">
          <table class="revision-tabla revision-tabla--altas">
            <thead><tr><th>Importar</th><th>Stand</th><th>Rampa</th><th>Máx. aeronave</th><th>Salida</th><th>Incompatibles</th><th>Lat</th><th>Lon</th><th>Mapa</th></tr></thead>
            <tbody>${filas}</tbody>
          </table>
        </div>`);
    }

    if (revision.bajas.length > 0) {
      const items = revision.bajas
        .map(
          (baja) => `<li><label><input type="checkbox" data-tipo="baja" value="${escaparHtml(baja.id)}" data-stand="${escaparHtml(baja.designador)}" checked /> <strong>${escaparHtml(baja.designador)}</strong></label></li>`,
        )
        .join('');
      partes.push(`<h3>Desaparecen del AIP (${revision.bajas.length})</h3>
        <p class="dialogo__pista">Venía del AIP y ya no está en el documento nuevo. Si no lo marcas, el stand se conserva tal cual. Los stands que solo vienen de GRPlugin no se incluyen.</p>
        <ul class="revision-lista-simple">${items}</ul>`);
    }

    const incongruencias = revision.incongruencias ?? [];
    if (incongruencias.length > 0) {
      const items = incongruencias
        .map(
          (incongruencia) => `<li><strong>${escaparHtml(incongruencia.designador)}</strong> · ${escaparHtml(incongruencia.campo)}: AIP «${escaparHtml(incongruencia.aip)}» / GRPlugin «${escaparHtml(incongruencia.grplugin)}». ${escaparHtml(incongruencia.nota)}</li>`,
        )
        .join('');
      partes.push(`<h3>Incongruencias entre el AIP y el GRPlugin (${incongruencias.length})</h3>
        <p class="dialogo__pista">El AIP y el GRPlugin guardado no coinciden en estos datos. Al aplicar la revisión prevalece lo que indica el AIP.</p>
        <ul class="revision-lista-simple">${items}</ul>`);
    }

    const totalNoDescifrables = revision.noDescifrables.length;
    if (totalNoDescifrables > 0) {
      const items = revision.noDescifrables
        .map(
          (entrada) =>
            `<li><strong>${escaparHtml(entrada.designador)}</strong> · no legible o descifrable: «${escaparHtml(entrada.texto)}»</li>`,
        )
        .join('');
      partes.push(`<h3>Texto condicional no descifrable (${totalNoDescifrables})</h3>
        <p class="dialogo__pista">El AIP incluye texto condicional que el parser no puede descifrar. El texto se omite; los stands de la lista se importan igualmente como incompatibles.</p>
        <ul class="revision-lista-simple">${items}</ul>`);
    }
    const notaNoDescifrables =
      totalNoDescifrables === 0
        ? ''
        : totalNoDescifrables === 1
          ? ' Además, se omite <strong>1</strong> texto condicional no descifrable.'
          : ` Además, se omiten <strong>${totalNoDescifrables}</strong> textos condicionales no descifrables.`;

    if (totalAjustesMax > 0) {
      const items = revision.maxAcftAjustes
        .map((ajuste) => {
          const resultado =
            ajuste.resultado === ''
              ? 'se omite'
              : `se importa como <strong>${escaparHtml(ajuste.resultado)}</strong>`;
          return `<li><strong>${escaparHtml(ajuste.designador)}</strong> · «${escaparHtml(ajuste.texto)}» → ${resultado}: ${escaparHtml(ajuste.detalle)}</li>`;
        })
        .join('');
      partes.push(`<h3>Ajustes de MAX ACFT (${totalAjustesMax})</h3>
        <p class="dialogo__pista">En MAX ACFT solo se admite un código ICAO o una medida en metros. Si el AIP indica dos aeronaves se elige la de mayor tamaño; los textos que no cumplen la regla se omiten. Estos ajustes ya están aplicados en los datos que se importan.</p>
        <ul class="revision-lista-simple">${items}</ul>`);
    }
    const notaAjustesMax =
      totalAjustesMax === 0
        ? ''
        : totalAjustesMax === 1
          ? ' Además, se ha ajustado u omitido <strong>1</strong> valor de MAX ACFT (ver detalle).'
          : ` Además, se han ajustado u omitido <strong>${totalAjustesMax}</strong> valores de MAX ACFT (ver detalle).`;

    const notaIncongruencias =
      incongruencias.length === 0
        ? ''
        : incongruencias.length === 1
          ? ' Además, hay <strong>1</strong> incongruencia entre el AIP y el GRPlugin (prevalece el AIP).'
          : ` Además, hay <strong>${incongruencias.length}</strong> incongruencias entre el AIP y el GRPlugin (prevalece el AIP).`;

    const textoResumen = importacionInicial
      ? `El AIP de <strong>${escaparHtml(revision.icao)}</strong> tiene <strong>${revision.standsAip}</strong> stands nuevos. Puedes editar sus datos antes de importarlos; desmarca los que no quieras importar.${notaNoDescifrables}${notaAjustesMax}${notaIncongruencias} Todavía no se ha modificado nada.`
      : `El AIP de <strong>${escaparHtml(revision.icao)}</strong> tiene ${revision.standsAip} stands; hay
        ${revision.standsActuales} guardados. Se han detectado <strong>${totalCampos}</strong> campos modificados
        en ${revision.modificados.length} stands, <strong>${revision.altas.length}</strong> altas
        (${altasPrevias.size} eliminadas previamente) y <strong>${revision.bajas.length}</strong> que desaparecen del AIP.${notaNoDescifrables}${notaAjustesMax}${notaIncongruencias} Todavía no se ha modificado nada.`;

    this.contenido.innerHTML = `
      <p id="revision-resumen" class="dialogo__texto">${textoResumen}</p>
      <div class="revision-barra">
        <button type="button" id="revision-marcar-todo" class="boton boton--secundario">Marcar todo</button>
        <button type="button" id="revision-desmarcar-todo" class="boton boton--secundario">Desmarcar todo</button>
        <span id="revision-contador" class="revision-contador" aria-live="polite"></span>
      </div>
      <div id="revision-lista" class="revision-lista">${partes.join('')}</div>`;

    this.crearBuscadoresMaxAcft();
    this.dialogo.showModal();
    this.actualizarContador();
    this.botonCancelar.focus();
  }

  // Cierra el resumen mientras se elige un punto en el mapa; al volver se
  // conservan los cambios hechos en el diálogo y se rellenan las coordenadas.
  private seleccionarAltaEnMapa(clave: string): void {
    const accion = this.alSeleccionarEnMapa;
    if (accion === null || this.altaEnMapa !== null) return;
    const aip = this.altasOriginales.get(clave);
    const visible = aip?.designador ?? clave;
    this.altaEnMapa = clave;
    this.cerrandoParaMapa = true;
    this.dialogo.close();
    accion(
      visible,
      (lat, lon) => this.recibirPosicionAlta(clave, lat, lon),
      () => this.volverAlResumen(),
    );
  }

  private filaAltaDe(designador: string): HTMLTableRowElement | undefined {
    return [...this.contenido.querySelectorAll<HTMLTableRowElement>('tr[data-alta]')].find(
      (fila) => fila.dataset['alta'] === designador,
    );
  }

  private recibirPosicionAlta(designador: string, lat: number, lon: number): void {
    this.altaEnMapa = null;
    const fila = this.filaAltaDe(designador);
    if (fila !== undefined) {
      const latInput = fila.querySelector<HTMLInputElement>('[data-edicion="lat"]');
      const lonInput = fila.querySelector<HTMLInputElement>('[data-edicion="lon"]');
      if (latInput !== null) latInput.value = String(lat);
      if (lonInput !== null) lonInput.value = String(lon);
      fila.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    }
    this.mostrarError(null);
    if (!this.dialogo.open) this.dialogo.showModal();
    fila?.querySelector<HTMLButtonElement>('[data-accion="seleccionar-alta-en-mapa"]')?.focus({
      preventScroll: true,
    });
  }

  private volverAlResumen(): void {
    const designador = this.altaEnMapa;
    this.altaEnMapa = null;
    if (!this.dialogo.open) this.dialogo.showModal();
    if (designador !== null) {
      this.filaAltaDe(designador)
        ?.querySelector<HTMLButtonElement>('[data-accion="seleccionar-alta-en-mapa"]')
        ?.focus({ preventScroll: true });
    }
  }

  // Buscador de aeronaves en los campos Máx. aeronave (altas y campos modificados).
  private crearBuscadoresMaxAcft(): void {
    const entradas = [
      ...this.contenido.querySelectorAll<HTMLInputElement>(
        'input[data-edicion="maxAcft"], input[data-edicion-campo="maxAcft"]',
      ),
    ];
    for (const entrada of entradas) {
      const contenedor = entrada.closest<HTMLElement>('.revision-buscador');
      const lista = contenedor?.querySelector<HTMLElement>('.revision-sugerencias') ?? null;
      if (lista === null) continue;
      const buscador = new BuscadorAeronaves(entrada, lista);
      const posicionar = (): void => this.posicionarLista(entrada, lista);
      entrada.addEventListener('focus', posicionar);
      entrada.addEventListener('input', posicionar);
      this.buscadores.push({ entrada, lista, buscador });
      buscador.actualizarDb(this.db);
    }
  }

  private posicionarLista(entrada: HTMLInputElement, lista: HTMLElement): void {
    if (lista.hidden) return;
    const rect = entrada.getBoundingClientRect();
    const ancho = Math.min(Math.max(rect.width, 280), Math.max(200, window.innerWidth - 16));
    const izquierda = Math.max(8, Math.min(rect.left, window.innerWidth - ancho - 8));
    lista.style.width = `${Math.round(ancho)}px`;
    lista.style.left = `${Math.round(izquierda)}px`;
    const altura = lista.offsetHeight;
    const debajo = rect.bottom + 4;
    const encima = rect.top - altura - 4;
    const top = debajo + altura > window.innerHeight - 8 && encima >= 8 ? encima : debajo;
    lista.style.top = `${Math.round(top)}px`;
  }

  private posicionarSugerenciasVisibles(): void {
    for (const item of this.buscadores) {
      if (!item.lista.hidden) this.posicionarLista(item.entrada, item.lista);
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

  private actualizarContador(): void {
    const total = this.contenido.querySelectorAll('input[data-tipo]').length;
    const marcados = this.contenido.querySelectorAll('input[data-tipo]:checked').length;
    const contador = this.contenido.querySelector<HTMLElement>('#revision-contador');
    if (contador !== null) contador.textContent = `${marcados} de ${total} cambios marcados`;
    this.botonAplicar.disabled = marcados === 0;
  }

  // Lee y valida las ediciones de un alta seleccionada. Devuelve null y muestra
  // el error en el diálogo si algún dato no es válido.
  private leerEdicionAlta(casilla: HTMLInputElement): EdicionStandAip | null {
    const fila = casilla.closest<HTMLTableRowElement>('tr[data-alta]');
    const clave = fila?.dataset['alta'] ?? casilla.value;
    const original = this.altasOriginales.get(clave);
    const designador = original?.designador ?? clave;
    if (fila === null) {
      this.mostrarError(`No se encontró la fila del stand ${designador}.`);
      return null;
    }
    const valor = (campo: string): string =>
      fila.querySelector<HTMLInputElement | HTMLSelectElement>(`[data-edicion="${campo}"]`)?.value.trim() ?? '';

    const maxAcft = valor('maxAcft');
    if (maxAcft !== '' && normalizarMaxAcft(maxAcft, this.db).valor === '') {
      this.mostrarError(
        `Máx. aeronave del stand ${designador} no válido: «${maxAcft}». Escribe un código ICAO de la base de aeronaves o una medida en metros.`,
      );
      return null;
    }
    const salida = valor('salida') as EdicionStandAip['salida'];
    if (!SALIDAS.includes(salida)) {
      this.mostrarError(`Salida no válida para el stand ${designador}.`);
      return null;
    }
    const latTexto = valor('lat').replace(',', '.');
    const lonTexto = valor('lon').replace(',', '.');
    // Un stand sin coordenadas no se puede añadir: hay que dárselas a mano o en el mapa.
    if (latTexto === '' && lonTexto === '') {
      this.mostrarError(
        `El stand ${designador} no tiene coordenadas. Añádelas a mano o con «Seleccionar en mapa» antes de importarlo.`,
      );
      return null;
    }
    if (latTexto === '' || lonTexto === '') {
      this.mostrarError(
        `Indica latitud y longitud del stand ${designador} para poder importarlo.`,
      );
      return null;
    }
    const lat = Number(latTexto);
    const lon = Number(lonTexto);
    if (!Number.isFinite(lat) || lat < -90 || lat > 90) {
      this.mostrarError(`Latitud no válida para el stand ${designador}: debe estar entre -90 y 90.`);
      return null;
    }
    if (!Number.isFinite(lon) || lon < -180 || lon > 180) {
      this.mostrarError(`Longitud no válida para el stand ${designador}: debe estar entre -180 y 180.`);
      return null;
    }
    const incompatibilidades = valor('incompatibilidades')
      .split(',')
      .map((parte) => parte.trim())
      .filter((parte) => parte !== '');
    return {
      designador,
      claveAip: clave,
      rampa: valor('rampa'),
      maxAcft,
      salida,
      incompatibilidades,
      lat,
      lon,
    };
  }

  // Valida y devuelve el valor editado de un campo modificado, o null si el
  // valor no es válido (deja el error visible en el diálogo).
  private leerEdicionCampo(
    contenedor: HTMLElement,
    id: string,
    designador: string,
    campo: CampoAip,
  ): EdicionCampoAip | null {
    const controles = [
      ...contenedor.querySelectorAll<HTMLInputElement | HTMLSelectElement>('[data-edicion-campo]'),
    ];
    let valor = '';
    if (campo === 'posicion') {
      const latTexto = (contenedor.querySelector<HTMLInputElement>('[data-posicion="lat"]')?.value ?? '')
        .trim()
        .replace(',', '.');
      const lonTexto = (contenedor.querySelector<HTMLInputElement>('[data-posicion="lon"]')?.value ?? '')
        .trim()
        .replace(',', '.');
      if (latTexto === '' && lonTexto === '') {
        // Vacías las dos = posición sin coordenadas.
        valor = 'Sin coordenadas';
      } else {
        const lat = Number(latTexto);
        const lon = Number(lonTexto);
        if (latTexto === '' || !Number.isFinite(lat) || lat < -90 || lat > 90) {
          this.mostrarError(`Latitud no válida para el stand ${designador}: debe estar entre -90 y 90.`);
          return null;
        }
        if (lonTexto === '' || !Number.isFinite(lon) || lon < -180 || lon > 180) {
          this.mostrarError(`Longitud no válida para el stand ${designador}: debe estar entre -180 y 180.`);
          return null;
        }
        valor = `${lat}, ${lon}`;
      }
    } else {
      const control = controles[0];
      valor = (control?.value ?? '').trim();
      if (campo === 'maxAcft' && valor !== '' && normalizarMaxAcft(valor, this.db).valor === '') {
        this.mostrarError(
          `Máx. aeronave del stand ${designador} no válido: «${valor}». Escribe un código ICAO de la base de aeronaves o una medida en metros.`,
        );
        return null;
      }
      if (campo === 'salida' && !SALIDAS.includes(valor as EdicionStandAip['salida'])) {
        this.mostrarError(`Salida no válida para el stand ${designador}.`);
        return null;
      }
    }
    return { id, campo, valor };
  }

  private confirmar(): void {
    this.mostrarError(null);
    const campos = new Map<string, CampoAip[]>();
    for (const casilla of this.contenido.querySelectorAll<HTMLInputElement>(
      'input[data-tipo="campo"]:checked',
    )) {
      const id = casilla.dataset['id'] ?? '';
      const campo = casilla.dataset['campo'] as CampoAip | undefined;
      if (id === '' || campo === undefined) continue;
      campos.set(id, [...(campos.get(id) ?? []), campo]);
    }

    // Ediciones de los valores AIP de campos modificados (solo si el cambio está marcado).
    const edicionesCampos: EdicionCampoAip[] = [];
    for (const contenedor of this.contenido.querySelectorAll<HTMLElement>('[data-cambio-id]')) {
      const casilla = contenedor.querySelector<HTMLInputElement>('input[data-tipo="campo"]');
      if (casilla === null || !casilla.checked) continue;
      const id = contenedor.dataset['cambioId'] ?? '';
      const campo = contenedor.dataset['cambioCampo'] as CampoAip | undefined;
      if (id === '' || campo === undefined) continue;
      const cambio = this.cambiosOriginales.get(`${id}\u0000${campo}`);
      if (cambio === undefined) continue;
      const designador = casilla.dataset['stand'] ?? '';
      const edicion = this.leerEdicionCampo(contenedor, id, designador, campo);
      if (edicion === null) return;
      if (campo === 'posicion') {
        const originalPosicion = posicionDeTexto(cambio.nuevo);
        const editadaPosicion = posicionDeTexto(edicion.valor);
        const mismoNumero = (a: number, b: number): boolean =>
          Number.isNaN(a) ? Number.isNaN(b) : a === b;
        if (
          mismoNumero(editadaPosicion.lat, originalPosicion.lat) &&
          mismoNumero(editadaPosicion.lon, originalPosicion.lon)
        ) {
          continue;
        }
      } else {
        const valorOriginal =
          campo === 'salida' ? salidaDeEtiqueta(cambio.nuevo) : cambio.nuevo.trim();
        if (edicion.valor === valorOriginal) continue;
      }
      edicionesCampos.push(edicion);
    }

    const casillasAltas = [
      ...this.contenido.querySelectorAll<HTMLInputElement>('input[data-tipo="alta"]:checked'),
    ];
    const altas = casillasAltas.map((casilla) => casilla.value);
    const ediciones: EdicionStandAip[] = [];
    for (const casilla of casillasAltas) {
      const edicion = this.leerEdicionAlta(casilla);
      if (edicion === null) return;
      const original = this.altasOriginales.get(edicion.claveAip ?? edicion.designador);
      const mismoNumero = (a: number, b: number | undefined): boolean =>
        b !== undefined && (Number.isNaN(a) ? Number.isNaN(b) : a === b);
      const mismasCoordenadas =
        mismoNumero(edicion.lat, original?.lat) && mismoNumero(edicion.lon, original?.lon);
      if (
        original !== undefined &&
        edicion.rampa === original.rampa &&
        edicion.maxAcft === original.maxAcft &&
        edicion.salida === original.salida &&
        edicion.incompatibilidades.join('\u0000') === original.incompatibilidades.join('\u0000') &&
        mismasCoordenadas
      ) {
        continue;
      }
      ediciones.push(edicion);
    }
    const bajas = [
      ...this.contenido.querySelectorAll<HTMLInputElement>('input[data-tipo="baja"]:checked'),
    ].map((casilla) => casilla.value);

    if (campos.size === 0 && altas.length === 0 && bajas.length === 0) {
      this.mostrarError('Marca al menos un cambio para aplicar. Para no aplicar nada, pulsa Cancelar.');
      return;
    }

    const accion = this.alAplicar;
    this.alAplicar = null;
    this.alCancelar = null;
    this.alSeleccionarEnMapa = null;
    this.dialogo.close();
    accion?.({
      campos: [...campos.entries()].map(([id, lista]) => ({ id, campos: lista })),
      altas,
      bajas,
      ediciones,
      edicionesCampos,
    });
  }
}
