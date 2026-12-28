// Diagnóstico de la Fase 4 (STANDDECK_DIAGNOSTICO_MASIVO=lista|rectangulo|ambos):
// selecciona 10 filas o dibuja un rectángulo sobre 10 marcadores, abre el panel,
// aplica USE=H y deja el resultado en el log de diagnóstico.
import type { BrowserWindow } from 'electron';

export interface UtilidadesDiagnosticoMasiva {
  evaluar: (ventana: BrowserWindow, codigo: string) => Promise<unknown>;
  volcarEstado: (ventana: BrowserWindow) => Promise<string>;
  esperar: (
    ventana: BrowserWindow,
    descripcion: string,
    condicion: string,
    timeoutMs?: number,
  ) => Promise<void>;
  esperarOperacion: (
    ventana: BrowserWindow,
    descripcion: string,
    condicionFinal: string,
    timeoutMs?: number,
  ) => Promise<void>;
  clic: (ventana: BrowserWindow, selector: string) => Promise<void>;
  finMasiva: string;
  resumenUsosGuardados: (icao: string) => string;
}

const GUION_ARRANQUE_RECTANGULO = `(() => {
  const mapa = document.getElementById('mapa');
  if (mapa === null) throw new Error('No hay mapa');
  const rectMapa = mapa.getBoundingClientRect();
  const marcadores = [...document.querySelectorAll('.stand-marker')].map((el) => {
    const r = el.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  });
  const obstaculos = [...document.querySelectorAll('.leaflet-control-zoom, .leaflet-pm-toolbar, .leyenda')]
    .map((el) => el.getBoundingClientRect());
  const dentro = (x, y) => x >= rectMapa.left + 10 && x <= rectMapa.right - 10 && y >= rectMapa.top + 10 && y <= rectMapa.bottom - 10;
  const colisiona = (x1, y1, x2, y2) => obstaculos.some((o) => x1 < o.right + 8 && x2 > o.left - 8 && y1 < o.bottom + 8 && y2 > o.top - 8);
  const busca = (grupo) => {
    const x1 = Math.min(...grupo.map((p) => p.x)) - 2;
    const y1 = Math.min(...grupo.map((p) => p.y)) - 2;
    const x2 = Math.max(...grupo.map((p) => p.x)) + 2;
    const y2 = Math.max(...grupo.map((p) => p.y)) + 2;
    if (x2 - x1 < 12 || y2 - y1 < 12) return null;
    if (!dentro(x1, y1) || !dentro(x2, y2) || colisiona(x1, y1, x2, y2)) return null;
    const total = marcadores.filter((p) => p.x >= x1 && p.x <= x2 && p.y >= y1 && p.y <= y2).length;
    return total === 10 ? { x1, y1, x2, y2 } : null;
  };
  let encontrado = null;
  for (const eje of ['x', 'y']) {
    const ordenados = [...marcadores].sort((a, b) => a[eje] - b[eje]);
    for (let i = 0; i + 10 <= ordenados.length && encontrado === null; i++) {
      encontrado = busca(ordenados.slice(i, i + 10));
    }
    if (encontrado !== null) break;
  }
  if (encontrado === null) {
    for (const centro of marcadores) {
      const cercanos = [...marcadores]
        .sort((a, b) => ((a.x - centro.x) ** 2 + (a.y - centro.y) ** 2) - ((b.x - centro.x) ** 2 + (b.y - centro.y) ** 2))
        .slice(0, 10);
      encontrado = busca(cercanos);
      if (encontrado !== null) break;
    }
  }
  if (encontrado === null) throw new Error('No se encontró un rectángulo con exactamente 10 marcadores');
  return JSON.stringify({ ...encontrado, totalMarcadores: marcadores.length });
})()`;

const GUION_RELLENAR_USE = `(() => {
  const check = document.getElementById('masiva-check-use');
  if (!(check instanceof HTMLInputElement)) throw new Error('No existe el check de USE');
  check.checked = true;
  check.dispatchEvent(new Event('change', { bubbles: true }));
  const opcion = document.getElementById('masiva-use-H');
  if (!(opcion instanceof HTMLInputElement)) throw new Error('No existe la opción USE H');
  if (opcion.disabled) throw new Error('La opción USE H está deshabilitada');
  if (!opcion.checked) opcion.click();
  const grupos = ['use', 'wtc', 'priority'].map((campo) => {
    const contenedor = document.querySelector('.masiva-campo[data-campo="' + campo + '"]');
    const controles = [...(contenedor?.querySelectorAll('.editor-opciones input') ?? [])];
    return {
      campo,
      circulos: controles.length,
      leyenda: contenedor?.querySelectorAll('.editor-opciones__leyenda li').length ?? 0,
      habilitado: controles.some((control) => control instanceof HTMLInputElement && !control.disabled),
      seleccionados: controles.filter((control) => control instanceof HTMLInputElement && control.checked).map((control) => control.value).join(''),
    };
  });
  const form = document.getElementById('form-masivo');
  if (!(form instanceof HTMLFormElement)) throw new Error('No existe el formulario masivo');
  form.requestSubmit();
  return JSON.stringify(grupos);
})()`;

export async function ejecutarDiagnosticoMasiva(
  ventana: BrowserWindow,
  hayStands: boolean,
  utilidades: UtilidadesDiagnosticoMasiva,
): Promise<void> {
  const modo = (process.env['STANDDECK_DIAGNOSTICO_MASIVO'] ?? '').trim().toLowerCase();
  if (!hayStands || modo === '') return;
  const { evaluar, volcarEstado, esperar, esperarOperacion, clic, finMasiva, resumenUsosGuardados } =
    utilidades;
  const icaoActual = String(
    await evaluar(ventana, "document.querySelector('#selector-aeropuerto')?.value ?? ''"),
  );

  if (modo === 'lista' || modo === 'ambos') {
    const seleccion = await evaluar(
      ventana,
      `(() => {
        const filas = [...document.querySelectorAll('#lista-cuerpo tr')];
        if (filas.length < 10) throw new Error('Se necesitan al menos 10 filas');
        filas[0].click();
        const trasPrimera = [...document.querySelectorAll('#lista-cuerpo tr')];
        trasPrimera[9].dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, shiftKey: true }));
        return JSON.stringify({
          filasSeleccionadas: document.querySelectorAll('#lista-cuerpo tr.seleccionada').length,
          marcadoresSeleccionados: document.querySelectorAll('.stand-marker--seleccionado').length,
          botonEditar: document.querySelector('#boton-editar-seleccion')?.textContent ?? '',
          botonDeshabilitado: document.querySelector('#boton-editar-seleccion')?.disabled ?? null,
        });
      })()`,
    );
    console.log(`[diagnostico:masiva-lista-seleccion] ${String(seleccion)}`);
    await clic(ventana, '#boton-editar-seleccion');
    await esperar(
      ventana,
      'diálogo de edición masiva abierto',
      "document.querySelector('#dialogo-masivo')?.open === true",
      5000,
    );
    console.log(`[diagnostico:masiva-dialogo]\n${await volcarEstado(ventana)}`);
    const rellenoLista = await evaluar(ventana, GUION_RELLENAR_USE);
    console.log(`[diagnostico:masiva-opciones] ${String(rellenoLista)}`);
    await esperarOperacion(ventana, 'edición masiva desde la lista', finMasiva, 20000);
    console.log(`[diagnostico:masiva-lista]\n${await volcarEstado(ventana)}`);
    console.log(`[diagnostico:masiva-stands]\n${resumenUsosGuardados(icaoActual)}`);
  }

  if (modo === 'rectangulo' || modo === 'ambos') {
    await clic(ventana, '#boton-modo-masivo');
    await esperar(
      ventana,
      'modo masivo activado',
      "document.querySelector('#boton-modo-masivo')?.getAttribute('aria-pressed') === 'true'",
      5000,
    );
    const estadoModo = await evaluar(
      ventana,
      `(() => JSON.stringify({
        modoPressed: document.querySelector('#boton-modo-masivo')?.getAttribute('aria-pressed') ?? null,
        controlesGeoman: document.querySelectorAll('.leaflet-pm-toolbar .button-container').length,
        controles: [...document.querySelectorAll('.leaflet-pm-toolbar .button-container')].map((b) => b.getAttribute('title') ?? b.className),
        mapaClases: document.getElementById('mapa')?.className ?? '',
      }))()`,
    );
    console.log(`[diagnostico:masiva-modo] ${String(estadoModo)}`);

    const brutoArrastre = await evaluar(ventana, GUION_ARRANQUE_RECTANGULO);
    const arrastre = JSON.parse(String(brutoArrastre)) as {
      x1: number;
      y1: number;
      x2: number;
      y2: number;
      totalMarcadores: number;
    };
    console.log(`[diagnostico:masiva-rectangulo] ${JSON.stringify(arrastre)}`);

    await evaluar(
      ventana,
      `(() => {
        const mapa = document.getElementById('mapa');
        if (mapa === null) throw new Error('No hay mapa');
        const datos = ${JSON.stringify({ x1: arrastre.x1, y1: arrastre.y1, x2: arrastre.x2, y2: arrastre.y2 })};
        const evento = (tipo, x, y, botones) => new MouseEvent(tipo, {
          bubbles: true, cancelable: true, view: window,
          clientX: x, clientY: y, button: 0, buttons: botones,
        });
        mapa.dispatchEvent(evento('mousedown', datos.x1, datos.y1, 1));
        for (let paso = 1; paso <= 4; paso += 1) {
          const x = datos.x1 + ((datos.x2 - datos.x1) * paso) / 4;
          const y = datos.y1 + ((datos.y2 - datos.y1) * paso) / 4;
          mapa.dispatchEvent(evento('mousemove', x, y, 1));
        }
        mapa.dispatchEvent(evento('mouseup', datos.x2, datos.y2, 0));
        return true;
      })()`,
    );
    await new Promise((resolve) => setTimeout(resolve, 300));
    console.log(`[diagnostico:masiva-tras-rectangulo]\n${await volcarEstado(ventana)}`);
    await esperar(
      ventana,
      'diálogo de edición masiva tras el rectángulo',
      "document.querySelector('#dialogo-masivo')?.open === true",
      5000,
    );
    console.log(`[diagnostico:masiva-dialogo-rectangulo]\n${await volcarEstado(ventana)}`);
    const rellenoRectangulo = await evaluar(ventana, GUION_RELLENAR_USE);
    console.log(`[diagnostico:masiva-opciones] ${String(rellenoRectangulo)}`);
    await esperarOperacion(ventana, 'edición masiva tras el rectángulo', finMasiva, 20000);
    console.log(`[diagnostico:masiva-rectangulo-aplicado]\n${await volcarEstado(ventana)}`);
    console.log(`[diagnostico:masiva-stands-rectangulo]\n${resumenUsosGuardados(icaoActual)}`);

    // Apagar el modo masivo y comprobar que se retiran los controles y se recupera el arrastre del mapa.
    if ((await evaluar(ventana, "document.querySelector('#boton-modo-masivo')?.getAttribute('aria-pressed') === 'true'")) === true) {
      await clic(ventana, '#boton-modo-masivo');
      await esperar(
        ventana,
        'modo masivo desactivado',
        "document.querySelector('#boton-modo-masivo')?.getAttribute('aria-pressed') === 'false'",
        5000,
      );
      const estadoApagado = await evaluar(
        ventana,
        `(() => JSON.stringify({
          modoPressed: document.querySelector('#boton-modo-masivo')?.getAttribute('aria-pressed') ?? null,
          controlesGeoman: document.querySelectorAll('.leaflet-pm-toolbar .button-container').length,
          mapaClases: document.getElementById('mapa')?.className ?? '',
        }))()`,
      );
      console.log(`[diagnostico:masiva-apagado] ${String(estadoApagado)}`);
    }
  }
}
