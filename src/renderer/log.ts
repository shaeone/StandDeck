// Panel de registro colapsable (parte inferior de la ventana).

export type NivelLog = 'info' | 'aviso' | 'error';

export class Registro {
  private readonly panel: HTMLElement;
  private readonly cuerpo: HTMLElement;
  private readonly contador: HTMLElement;
  private readonly boton: HTMLButtonElement;
  private total = 0;

  constructor(panel: HTMLElement, cuerpo: HTMLElement, contador: HTMLElement, boton: HTMLButtonElement) {
    this.panel = panel;
    this.cuerpo = cuerpo;
    this.contador = contador;
    this.boton = boton;
    this.boton.addEventListener('click', () => this.alternar());
  }

  info(mensaje: string): void {
    this.escribir('info', mensaje);
  }

  aviso(mensaje: string): void {
    this.escribir('aviso', mensaje);
  }

  error(mensaje: string): void {
    this.escribir('error', mensaje);
  }

  // Vacía el panel: se usa al empezar cada carga o importación.
  limpiar(): void {
    this.cuerpo.replaceChildren();
    this.total = 0;
    this.contador.textContent = '0 mensajes';
  }

  private alternar(): void {
    const colapsado = this.panel.classList.toggle('registro--colapsado');
    this.boton.textContent = colapsado ? '▸' : '▾';
    this.boton.setAttribute('aria-expanded', String(!colapsado));
  }

  private escribir(nivel: NivelLog, mensaje: string): void {
    this.total += 1;
    const hora = new Date().toLocaleTimeString('es-ES', { hour12: false });

    const linea = document.createElement('div');
    linea.className = `registro__linea registro__linea--${nivel}`;

    const marcaHora = document.createElement('span');
    marcaHora.className = 'registro__hora';
    marcaHora.textContent = hora;

    const texto = document.createElement('span');
    texto.className = 'registro__texto';
    texto.textContent = mensaje;

    linea.append(marcaHora, texto);
    this.cuerpo.append(linea);
    this.cuerpo.scrollTop = this.cuerpo.scrollHeight;
    this.contador.textContent = this.total === 1 ? '1 mensaje' : `${this.total} mensajes`;
  }
}
