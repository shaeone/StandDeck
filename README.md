# StandDeck

Aplicación de escritorio (Electron + TypeScript) para extraer los stands de
estacionamiento de los aeropuertos españoles desde el AIP de ENAIRE, verlos y
editarlos sobre un mapa y exportarlos en formato GRPlugin (Ground Radar Plugin).

Estado actual: **Fases 1 a 5 y 7 a 11 completadas** (carga del AIP HTML y PDF,
importación GRPlugin, edición individual y masiva, historial, salud avanzada,
restauración de originales, geometría en el mapa, revisión de cambios del AIP,
base de datos FAA de aeronaves, medidas comunes AIP/GRPlugin, carpeta de
exportación elegida por el usuario, empaquetado con electron-builder para
Windows, macOS y Linux, exportación conjunta de varios aeropuertos en un archivo
único por FIR y/o aeropuerto, comprobación de cambios del AIP de todos los
aeropuertos, salud ampliada sin medir solapes, versiones con el archivo
`VERSION` y publicación de Releases en GitHub, y versión portable de Windows
con los datos junto al ejecutable).

La guía de uso para el usuario final está en [`MANUAL.md`](MANUAL.md). La guía
para cambiar la versión, compilar y publicar una Release está en
[`COMPILAR_VERSION.md`](COMPILAR_VERSION.md). Este README resume el
funcionamiento y los detalles técnicos.

## Requisitos

- Node.js 22 o superior y npm.
- Conexión a internet para descargar las teselas del mapa (OpenStreetMap, Google Maps o Satélite), el AIP y, si se activan, las capas de aeropuerto de OpenStreetMap (Overpass API). El modo oscuro del mapa se aplica con un filtro CSS sobre las teselas solo en OpenStreetMap, sin API ni claves; Google Maps y Satélite se muestran sin filtro.

## Puesta en marcha

```bash
npm install
npm start        # compila y abre la aplicación
```

Otros scripts:

```bash
npm run build      # compila main, preload y renderer en dist/
npm run typecheck  # comprobación estricta de TypeScript
npm run sincronizar-version # copia VERSION en package.json y package-lock.json
npm test           # compila y ejecuta los tests (node --test)
npm run empaquetar # carpeta ejecutable en release/ (sin archivo final)
npm run dist       # paquete de la plataforma actual (Windows: portable)
npm run dist:win   # ejecutable portable de Windows (x64; requiere Windows)
npm run dist:mac   # DMG y ZIP de macOS (x64 y arm64; requiere macOS)
npm run dist:linux # AppImage y deb de Linux (x64; requiere Linux)
```

> Nota: si npm bloquea los scripts de instalación, ejecuta una vez
> `node node_modules/electron/install.js` para descargar el binario de Electron.

## Qué incluye la aplicación

- **Cargar AIP (URL)** y **Cargar AIP (archivo)**: admiten páginas HTML y PDF
  del AIP (se reconoce el tipo por el contenido, no por la extensión). Se pueden
  cargar **varios documentos** de las dos formas: en URL pegando una o varias
  direcciones (una por línea) y en archivo seleccionando varios archivos (p. ej.
  las dos cartas PDC de LEMD). Se aplica el parser a cada uno, se unen sus
  stands sin duplicar designadores y el conjunto se compara con lo cargado en la
  aplicación. Para URLs se valida `http`/`https`, con 30 s de tiempo máximo por
  descarga y 25 MB de tamaño máximo por documento. En **Cargar AIP (URL)** se
  rellenan las URL de las cartas PDC de ENAIRE del aeropuerto si no hay URL
  guardadas (se leen del JSON de datos incluido en la aplicación).
- **Importar GRPlugin (.txt)**: analiza el fichero, agrupa los stands por ICAO y
  pide qué aeropuertos importar y con qué estrategia (*Fusionar*, *Reemplazar*,
  *Solo añadir nuevos*). Antes de importar muestra el **listado de cambios** por
  stand y las **incongruencias** con el AIP guardado (si las hay); cuando el AIP
  y el GRPlugin difieren en un dato, prevalece el AIP. Lee todas las líneas de
  `GRpluginStands.txt` (apartado 3.6 de la guía de GRPlugin).
- **Editar un stand**: botón ✎ en la fila, botón «Editar stand» en el popup del
  mapa, doble clic en la fila o en el marcador. Abre un editor con todos los
  campos AIP y GRPlugin del stand (ver más abajo), valida los valores y guarda
  `stands.json` al momento. Si el guardado falla no se cambia nada en memoria.
  Dentro del editor, **Deshacer** o `Ctrl+Z` revierte el último cambio del
  formulario (campos, casillas y filas BLOCKS/LIMITS) y cada deshacer se anota
  en el registro. Fuera de los diálogos, `Ctrl+Z` deshace el último cambio
  guardado y ese deshacer queda en el histórico de movimientos.
- **Seleccionar en mapa** (stands sin coordenadas): cada fila sin latitud ni
  longitud muestra el botón «Seleccionar en mapa» a la derecha, antes de ✎ y ✕.
  Al pulsarlo, haz clic en el mapa: se asignan la latitud y la longitud del punto
  (redondeadas a 6 decimales), se guarda `stands.json` con historial y el
  marcador aparece en el mapa. `Esc` o **Cancelar** salen sin cambios. Los
  stands que ya tienen coordenadas no muestran este botón. En el **Resumen de la
  importación** y en la revisión del AIP, las altas sin coordenadas también
  tienen «Seleccionar en mapa»: el resumen se oculta, eliges el punto y vuelve
  con Lat y Lon rellenas. Un alta marcada sin coordenadas da error y no se
  puede importar hasta añadir Lat/Lon a mano o con «Seleccionar en mapa».
- **Activar o desactivar stands**: cada fila de la lista tiene un botón
  **Activo/Inactivo**. Un stand desactivado se ve atenuado en la lista y como un
  círculo con borde negro discontinuo y sin fondo en el mapa. No se exporta a
  GRPlugin (ni en la exportación individual ni en la de varios aeropuertos).
  El estado se guarda en `stands.json` y se conserva al reimportar.
- **Revisión de cambios al recargar el AIP**: si el aeropuerto ya tiene stands,
  la carga del AIP no sobrescribe nada: calcula un diff y muestra un diálogo para
  elegir qué aplicar (ver «Revisión de cambios del AIP»).
- **Resumen de la importación**: la primera carga de un AIP tampoco guarda
  directamente: abre un resumen con todos los stands como altas, permite editar
  sus datos y solo importa los seleccionados al confirmar. Si un stand ya
  existía y se eliminó, vuelve a aparecer como alta desmarcada con la etiqueta
  «Eliminado previamente»; si no se marca, no se añade.
- **Carpeta de exportación y barra de herramientas**: no hay carpeta de
  exportación por defecto. La primera vez que se pulsa «Exportar GRPlugin» se
  pide elegir una carpeta; la elección se guarda en `data/configuracion.json` y
  se reutiliza en adelante. La barra de herramientas muestra la carpeta elegida
  y permite cambiarla con «Elegir carpeta…»/«Cambiar carpeta…», junto al estado
  de la base FAA. Cada exportación crea `{carpetaElegida}/{ICAO}/` y guarda ahí
  `{ICAO}-stands-YYYYMMDD-HHmmss.txt` y `{ICAO}-stands-latest.txt`.
- **Exportar varios (archivo único)**: el botón «Exportar varios…» abre un
  diálogo con casillas para elegir **FIR completas** (`LECB` Barcelona, `LECM`
  Madrid, `GCCC` Canarias) y/o **aeropuertos individuales** con datos guardados
  (marcar una FIR selecciona todos sus aeropuertos con datos; también se puede
  marcar un aeropuerto suelto). Genera un único fichero con todos los stands
  elegidos (ver «Exportación conjunta de varios aeropuertos»).
- **Comprobar AIP de todos**: el botón «Comprobar AIP de todos» descarga el AIP
  de todos los aeropuertos con datos y URL recordada, y compara sin modificar
  nada. El diálogo muestra cada aeropuerto como *Con cambios*, *Sin cambios*,
  *Sin URL*, *Sin datos* o *Error*; en los que tienen cambios, **Revisar**
  abre su revisión normal (ver «Comprobación de cambios de todos los
  aeropuertos»).
- **Versión visible**: la cabecera muestra la versión de la aplicación (por
  ejemplo `v0.2.0`) junto al nombre, tomada del archivo `VERSION` al compilar.
- **Versión portable de Windows**: `npm run dist:win` genera un único `.exe`
  portable que no necesita instalación y que guarda todos sus datos en la
  carpeta `Datos` junto al ejecutable. Es la única versión de Windows (ver
  «Versión portable (Fase 11)»).
- **Reset aeropuerto**: borra `stands.json`, `grplugin-original.json` y
  `grplugin-global.json`; conserva `aip-original.json` y la caché del AIP. Las
  exportaciones guardadas en la carpeta elegida no se tocan.
- **Eliminar stands**:
  - Individual: ✕ en la fila, «Eliminar stand» en el popup o tecla **Supr** con
    una fila seleccionada. Pide confirmación (reforzada si el stand procede del
    AIP) y guarda `stands.json`.
  - Aeropuerto completo: borra todos los datos del aeropuerto (`data/{ICAO}`
    completo y la caché del AIP); el registro se conserva.
- **Base de datos de aeronaves (FAA ACD)**: al arrancar descarga en silencio el
  libro Excel de la FAA si no hay base local, o comprueba sin bloquear si hay una
  versión más reciente y avisa con un pop-up (ver «Base de datos de aeronaves»).
  Toda la base (versión, aeronaves, eliminadas y revisiones pendientes) vive en
  un único archivo local `data/aircraft-db.json`. Al actualizar desde la FAA, los
  códigos nuevos se añaden automáticamente y los datos distintos de códigos
  existentes se marcan para revisar. La base alimenta el buscador y la validación
  del campo Máx. aeronave, el cálculo de `CODE` máximo y del radio, y el cálculo
  de `WINGSPAN` al exportar (ver «Aeronave máxima, USE y WINGSPAN desde el
  AIP»).
- **Barra de herramientas de la base FAA**: muestra la fecha y el número de
  aeronaves de la base local, una insignia con el estado («Al día», «Nueva
  versión disponible», «Actualizada», «Sin conexión», «Actualizando…»…), el
  botón **Consultar base…** para buscar por ICAO o nombre, ver todos los datos
  de una aeronave, revisar datos nuevos de la FAA y editarla o eliminarla con
  confirmación, y el botón **Actualizar base de aeronaves** para forzar la
  descarga y la integración en cualquier momento.
- **Mapa oscuro con menos contraste**: solo en OpenStreetMap, las teselas se
  invierten y desaturan con un filtro CSS más suave (`contrast(0.7)`,
  `brightness(0.86)`). Google Maps y Satélite no llevan filtro.
- **Tipo de mapa**: selector en la leyenda para cambiar entre **OpenStreetMap**
  (por defecto), **Google Maps** y **Satélite**. La elección se guarda y se
  recupera al volver a abrir la aplicación.
- **Capas de aeropuerto de OpenStreetMap**: con el mapa base OpenStreetMap
  aparece el selector **Capas OSM** en la leyenda. Permite marcar varias capas
  a la vez: Puestos de estacionamiento (`aeroway=parking_position`),
  Plataformas (`apron`), Calles de rodaje (`taxiway`, `taxilane`), Pistas
  (`runway`), Terminales (`terminal`), Puertas de embarque (`gate`), Pasarelas
  (`jet_bridge`), Hangares (`hangar`), Torre de control (`tower`) y Puntos de
  espera (`holding_position`). Los datos se consultan a Overpass API para el
  recuadro del aeropuerto (con caché en memoria por sesión) y se dibujan sobre
  las teselas, debajo de los marcadores de stand. Solo se muestran con
  OpenStreetMap y la selección se guarda en `data/configuracion.json`
  (`capasOsm`). Los datos son de OpenStreetMap (ODbL).
- **Abrir carpeta de datos** y panel de registro colapsable.
- **Listado de aeropuertos**: el selector solo muestra los aeropuertos que
  existen (añadidos a mano, con datos guardados o creados al cargar un AIP o
  importar un GRPlugin) y se ordena por nombre. **Añadir aeropuerto…** crea uno
  a mano con su ICAO, nombre y FIR opcionales; **Editar aeropuerto…** cambia el
  nombre visible y la FIR (escrita a mano, con sugerencias de las FIR
  conocidas y de las que ya existen); **Eliminar aeropuerto** lo borra del
  listado y borra todos sus datos. Los datos personalizados se guardan en
  `data/aeropuertos.json`. Si no hay nombre se muestra «Aeropuerto importado»
  hasta que se edita a mano.

### Carga de AIP y coherencia

- Si el aeropuerto no tiene `stands.json`, la carga abre el **Resumen de la
  importación** con todos los stands como altas editables; al confirmar se
  guardan `stands.json` y `aip-original.json`.
- Si ya existe `stands.json`, la carga **no sobrescribe nada**: calcula la
  revisión de cambios (ver más abajo) usando el conjunto unido de todos los
  archivos. Si no hay cambios actualiza `aip-original.json`; si los hay guarda
  los documentos en `cache/{ICAO}-aip-pendiente*.{html|pdf}` hasta que el
  usuario aplica o descarta.
- Si el AIP nuevo no contiene ningún stand válido, se conservan los stands
  guardados y solo se avisa.
- Antes de guardar se comprueba que **cada documento** corresponde al aeropuerto
  seleccionado (`<title>` y encabezados del HTML, cabecera `AD 2-XXXX` del PDF o
  nombre/URL). Si alguno no coincide o no se puede parsear se muestra un error
  (con el nombre del archivo si hay varios) y no se guarda nada. El selector
  ignora la rueda del ratón para no cambiar de aeropuerto por accidente.

### Salida del stand en el AIP

La columna SALIDA se interpreta así: `A` o «Autónoma» → Autónoma; `R` o
«Remolcada» → Remolcada; `A-R`, `A/R`, `A y R`, «Ambas» o «Autónoma y
remolcada» → Ambas (las dos salidas son posibles); guiones o vacío →
Desconocida. En el mapa, las salidas «Ambas» se marcan con un punto mitad verde
y mitad ámbar; en la lista, el filtro, el popup y el editor aparecen como
«Ambas».

### Formatos del AIP admitidos (HTML)

La tabla se localiza por el texto de sus cabeceras (una celda `PRKG` y otra que
empieza por `COOR`, como `COORD` o `COOR`), nunca por posición. Se admiten
cabeceras en varias filas, `rowspan`/`colspan` y celdas con `colspan` en los
datos. Las filas incompletas o sin designador se avisan y se ignoran sin romper
el parseo. Un duplicado es el mismo designador en la misma rampa (o sin rampa):
se avisa y se conserva la primera fila; el mismo designador en **rampas
distintas** son stands distintos y se conservan los dos. Si una fila tiene designador pero su coordenada
falta o no es válida, se avisa y el stand figura como alta sin coordenadas:
para importarlo hay que darle Lat/Lon a mano o con «Seleccionar en mapa».

Coordenadas: formato con separadores (`4*1*17:17.41"N 002*04*45.93"E`) y
compacto de ENAIRE (`393253.57N 0024323.17E`).

Incompatibilidades del AIP: de cada `INCOMP.` se importan los **designadores de
stands que se pueden leer** (la lista que va al principio). Las notas de medidas
(`MAX SPAN`, `MAX DIM`…) se ignoran. Los designadores con una nota entre
paréntesis (`INCOMP. 7A (8)`, `INCOMP. 10, 10A (1)`) se importan igualmente
como incompatibles. El **texto condicional** que sigue a la lista y que no se
puede escribir como una lista fija de stands (por ejemplo «entrada si PRKG 4
está ocupado» o «con operaciones simultáneas en H2, salvo Bell 212 y EC-225»)
se **omite**: sus palabras no se confunden con stands. Se avisa en el registro y
en la revisión de cambios como **no legible o descifrable**, con el stand y el
texto omitido. La traducción inglesa tras `//` no se analiza.

### Formatos del AIP admitidos (PDF)

El parser (`src/main/parser-aip-pdf.ts`, con `pdfjs-dist`) agrupa los textos por
posición: cada línea se reparte en columnas según los centros de la cabecera
(`PRKG RAMPA COORD SALIDA MAX ACFT APROAR OBSERVACIONES`) de cada página; las páginas sin cabecera se ignoran y las notas al pie se descartan. Un
duplicado es el mismo designador en la misma rampa (o sin rampa): se avisa y se
conserva la primera fila; el mismo designador en **rampas distintas** son
stands distintos y se conservan los dos. Si una fila tiene designador pero la
coordenada no es válida (`-` o `–`), se avisa y el stand se añade igualmente sin
coordenadas.

Probado con las páginas PDC de LEMD (solo existen en inglés):

- `https://aip.enaire.es/AIP/contenido_AIP/AD/AD2/LEMD/LE_AD_2_LEMD_PDC_1_en.pdf`
  → 221 stands, 0 avisos.
- `https://aip.enaire.es/AIP/contenido_AIP/AD/AD2/LEMD/LE_AD_2_LEMD_PDC_2_en.pdf`
  → 192 stands y 2 avisos de incompatibilidades condicionales omitidas (stands 574 y 576).
- `https://aip.enaire.es/AIP/contenido_AIP/AD/AD2/LEZL/LE_AD_2_LEZL_PDC_1_en.pdf`
  → 61 stands, 0 avisos de duplicado (18 designadores aparecen en rampas distintas y se conservan todos).

Las PDC 1 y 2 tienen conjuntos de stands distintos y sin solapes. Para cargar
LEMD completo, selecciona **los dos PDF a la vez** en **Cargar AIP (archivo)** o
pega sus dos URL (una por línea) en **Cargar AIP (URL)**: se unen en 413 stands y
la revisión compara ese conjunto con lo que ya hay en la app. Así, si la app
tiene datos de LEMD de ambas PDC, no se proponen bajas falsas de los stands de
la otra carta. Si solo se carga una PDC, los stands de la otra aparecen como
bajas o altas según lo que haya guardado.

### Formato GRPlugin admitido (guía GRPlugin, apartado 3.6)

Cada bloque empieza en una línea `STAND:` y termina en una línea en blanco o en
el siguiente bloque. Se toleran CRLF/LF, BOM, espacios al final y comentarios
`//`, `#`, `;`, `{`, `}`, `/` y `/* ... */`.

Líneas soportadas (todas las del apartado 3.6):

- `STAND:ICAO:Nombre:Lat:Lon:Radio` (área circular) o `STAND:ICAO:Nombre` con
  líneas `COORD` (versión 2, polígono; el centro del mapa es la media de los
  vértices).
- `COORD:Lat:Lon`, `HEADING:grados[:tolerancia]` (tolerancia 20 por defecto),
  `MANUAL`, `AREA`, `COPY`.
- `USE` (A, B, C, H, I, M, P, T), `WTC` y `NOTWTC` (L, M, H, J), `SCHENGEN`,
  `NON-SCHENGEN`, `ENGINETYPE` y `NOTENGINETYPE` (E, J, P, R, T).
- `ATYP`, `NOTATYP`, `CALLSIGN`, `NOTCALLSIGN`, `ADEP`, `NOTADEP`, `VIA`,
  `NOTVIA` (listas separadas por comas; `REMARKS` y `NOTREMARKS` separan sus
  textos por `:` y pueden repetirse).
- `WINGSPAN`, `LENGTH`, `HEIGHT`, `MTOW`: `Max` o `Min:Max` (según la guía; los
  dos valores de un `WINGSPAN:a:b` son mínimo y máximo, no envergadura y
  longitud). `CODE:Max` o `CODE:Min:Max` (A-F). `PRIORITY:-3..3`.
- `BLOCKS:Stands` (sin umbral): stands **incompatibles** con este stand; se
  importan en su lista de incompatibilidades (igual que las INCOMP. del AIP) y se
  exportan como `BLOCKS:Stands`.
  `BLOCKS:Stands:EnvergaduraOCódigo[:Longitud]` (con umbral): incompatibles solo
  cuando la aeronave en este stand supera esa envergadura (metros o letra A-F) y,
  si se indica, la longitud; se guardan aparte como bloqueos condicionales.
  En las listas de incompatibilidades (INCOMP. del AIP, `BLOCKS` sin umbral y
  campo Incompatibilidades) los designadores se separan por comas o guiones:
  `50-52` son dos stands independientes (50 y 52), no un rango. Un designador
  del aeropuerto que lleva guion (p. ej. `PE-15` en LEMD) se conserva entero.
- `LIMITS:Stands:EnvergaduraOCódigo:Limitado[:Longitud:LongitudLimitada]`:
  límites de tamaño que este stand impone a otros stands.
- `GROUP:Nombre:Item:Item...`: se expande al importar en las listas que usan
  `GROUP_Nombre` y se guarda para volver a escribirlo al exportar.
- `STANDLIST:ICAO:CallsignList:Puntos:StandList`: se guarda por aeropuerto en
  `grplugin-global.json` y se reescribe al exportar.
- `COPY`: el siguiente `STAND` hereda los campos del bloque anterior salvo
  ADEP/NOTADEP, CALLSIGN/NOTCALLSIGN, REMARKS/NOTREMARKS, VIA/NOTVIA y
  SCHENGEN/NON-SCHENGEN, como indica la guía.

Valores por defecto si el campo falta (según la guía): `USE` vacío = todas las
categorías, `WTC` vacío = todas, `PRIORITY` 0 (neutral), sin límites de tamaño
(`null`), `schengen = cualquiera`. El radio de la línea `STAND` se guarda en el
original de GRPlugin, pero no se usa para el stand: se calcula del `MAX ACFT`
(ver más abajo); si no hay datos suficientes, 32 m.

- Las líneas desconocidas avisan con línea e ICAO y se ignoran.
- Un bloque `STAND` sin coordenadas ni líneas `COORD` avisa pero se añade
  igualmente sin coordenadas (en la lista, sin marcador en el mapa).
- Los valores inválidos generan un error con la línea; el stand se devuelve
  parcial con el resto de campos válidos y el campo erróneo no sobrescribe al
  fusionar (tampoco los campos ausentes).
- `WTC` con letras desconocidas (p. ej. `WTC:MHC` en LECM) avisa pero se
  conserva tal cual. En el fichero, el radio admite decimales y erratas de cierre
  (`20´`), y se redondea a entero; su valor no se aplica al stand.
- Ficheros reales del proyecto: `GRPlugin/LECB/GRpluginStands.txt` (896 stands,
  245 en LEBL, 89 líneas `STANDLIST`, 0 errores; un aviso por un `BLOCKS:19`
  huérfano) y `GRPlugin/LECM/GRpluginStands.txt` (1078 stands, 410 en LEMD,
  0 errores; dos avisos `WTC:MHC`). Ambos tienen 2 y 3 decimales en los segundos.
  Todos los `BLOCKS` de los dos ficheros son sin umbral: son incompatibilidades
  (LECB 359 y LECM 472 en total).

### Edición individual

El botón **＋ Añadir stand** de la cabecera de la lista abre el editor en
blanco para dar de alta un stand a mano. Latitud y longitud son opcionales: si
se dejan vacías, el stand se añade igualmente con un aviso, queda en la lista y
no se muestra en el mapa hasta asignarle geometría con **Geometría**.

El editor muestra todos los campos del stand, venga del AIP o de GRPlugin:

- **AIP y posición**: designador, rampa, máx. aeronave (solo un código ICAO de
  la base de aeronaves o una medida en metros, con buscador y sugerencias por
  ICAO o nombre; ver más abajo), salida,
  radio, latitud y longitud (decimales, vacías = sin coordenadas; se muestra su
  equivalencia AIP y GRPlugin), incompatibilidades (INCOMP. del AIP y `BLOCKS`
  sin umbral del GRPlugin).
- **GRPlugin**: `USE`, `WTC`, `NOTWTC`, `ENGINETYPE`, `NOTENGINETYPE`,
  `PRIORITY`, `CODE` mínimo y máximo se editan con **botones circulares
  seleccionables** en una fila: varias letras a la vez en `USE` (A, B, C, H, I,
  M, P, T), `WTC`/`NOTWTC` (L, M, H, J) y `ENGINETYPE`/`NOTENGINETYPE` (E, J, P,
  R, T), y una sola opción en `PRIORITY` (−3 a +3) y `CODE` (— sin código y A–F).
  Justo debajo de cada uno de estos campos aparece su **leyenda**: el
  significado de cada letra o valor (en `CODE`, el límite de envergadura OACI
  de cada letra; en `PRIORITY`, de mínima a máxima prioridad, con 0 neutra) y
  una pista de uso (por ejemplo «Vacío = todas las categorías»). También
  Schengen, `HEADING`, `MANUAL`, `AREA`, `ATYP`, `NOTATYP`,
  `WINGSPAN`/`LENGTH`/`HEIGHT`/`MTOW` mínimos y máximos, `CALLSIGN`,
  `NOTCALLSIGN`, `ADEP`, `NOTADEP`, `VIA`, `NOTVIA`, `REMARKS`, `NOTREMARKS`,
  filas de `BLOCKS` con umbral (la envergadura o código es obligatoria; los
  `BLOCKS` sin umbral se editan en Incompatibilidades), `LIMITS` (añadir/quitar)
  y vértices `COORD` (si hay vértices, el área se exporta como polígono).
- **Buscador y validación de aeronaves**: el campo Máx. aeronave admite un
  **código ICAO que exista en la base de aeronaves** (incluidos alias y
  variantes: `CL215` o `CL-215` → `CL2T`, `EC-145` → `EC45`) o una **medida en
  metros** como `30 m`. Al enfocarlo o escribir muestra sugerencias de la base
  por código ICAO o por fabricante/modelo (`A320`, `Airbus`, `737`, `Cessna
  172`…). Se navega con flechas, `Enter` elige la sugerencia y `Esc` cierra la
  lista. Al guardar se valida el valor: si el texto no es un código de la base
  ni una medida en metros, se muestra «Escribe un código ICAO de la base de
  aeronaves o una medida en metros» y no se guarda. La misma validación se
  aplica en la importación del AIP, la revisión del AIP y la edición masiva. El
  mismo buscador está en la edición masiva y en el importador del AIP.
- **Leyendas de cada campo**: la leyenda de cada caso está justo debajo de su
  fila de círculos, no en un bloque aparte. En `CODE` las letras A–F son el
  código de referencia OACI (la guía de GRPlugin indica que solo aplica límites
  de envergadura): A hasta 15 m, B 15–<24 m, C 24–<36 m, D 36–<52 m, E 52–<65 m
  y F 65–<80 m; «—» deja el código vacío. En `PRIORITY`, −3 es la mínima
  prioridad (se asigna la última), 0 la neutra por defecto y +3 la máxima (se
  asigna primero).

Al guardar se validan rangos, letras permitidas, mínimo ≤ máximo, mínimo sin
máximo (no se puede exportar), designador único y sin `:`, coordenadas, etc.
WTC solo admite L, M, H y J según la guía. El stand editado conserva `id`,
`icao`, `origen`, `aipOriginal` y `grpluginOriginal`.

Los ficheros `stands.json` y `grplugin-original.json` guardados con la Fase 2 se
migran automáticamente al cargarlos (`nonSchengen` → `schengen`, `notadep` →
`notAdep`, `wingspan`/`length` → `wingspanMax`/`lengthMax`; `0` pasa a "sin
límite"). Los `BLOCKS` sin umbral guardados en `blocks` (interpretación de la
Fase 3) pasan a `incompatibilidades`, tanto en `stands.json` como en
`grplugin-original.json`. Al cargar, las listas de incompatibilidades guardadas
se normalizan con la regla de comas o guiones (así `50-52` pasa a `50` y `52`).
Los valores guardados se conservan tal cual.

### Filtros de la lista y del mapa

Los filtros de la cabecera de la lista actúan a la vez sobre la tabla y sobre el
mapa: solo quedan visibles los marcadores que cumplen todos los filtros.

- **Designador** (buscador de la cabecera de la lista): filtra la tabla y el
  mapa como un filtro más. Admite comodines `*` y varias alternativas separadas
  por comas. Sin comodines muestra los designadores que contienen el texto
  (por ejemplo `T`); con comodines el patrón cubre todo el designador: `*A`
  muestra los terminados en A, `3*` los que empiezan por 3 (3x–3xx) y cada `*`
  extra exige un carácter más, así que `3**` muestra solo los `3xx`. `Enter`
  selecciona y centra el primer stand visible; `Ctrl/Cmd+F` enfoca el filtro.
- **Rampa** y **Máx. aeronave**: valores del AIP (se recalculan con los datos).
- **CODE mínimo** y **CODE máximo**: valor exacto de `codeMin` o `codeMax`
  (se recalculan con los datos).
- **Salida**: Autónoma, Remolcada, Ambas o Desconocida.
- **Schengen**: Todos, Cualquiera, Schengen o No Schengen (campo `schengen`).
- **Prioridad**: círculos con el valor exacto de `PRIORITY`, de −3 a +3
  (incluido 0). Solo se marca uno; volver a pulsarlo lo quita.
- **CALLSIGN**: filtra los stands cuya lista `callsign` contiene un elemento que
  coincide con el texto o patrón, sin distinguir mayúsculas. Funciona igual que
  el filtro de designador: admite comodines (`AE*`, `*A`, `AE**`) y varias
  alternativas separadas por comas (por ejemplo `AEA,VLG` muestra los stands de
  AEA o VLG). Vacío o solo espacios no filtra.
- **NOTADEP**: igual que CALLSIGN sobre la lista `notAdep` (por ejemplo `EG`,
  `L*` o `LE,EG`). Vacío o solo espacios no filtra.
- **USE**, **WTC** y **ENGINE TYPE**: letras marcables (`A`, `B`, `C`, `H`, `I`,
  `M`, `P`, `T`; `L`, `M`, `H`, `J`; `E`, `J`, `P`, `R`, `T`). Marcar una letra
  muestra los stands que la tienen asignada; con varias letras se muestran los
  stands que tienen alguna de ellas. Un campo vacío no coincide con ninguna letra
  marcada. Los tres grupos van en una misma fila si el ancho de la barra lateral
  lo permite; si no, se reparten en varias filas.

Los filtros se combinan entre sí y **Limpiar** los quita todos (incluido el de
designador). La selección múltiple y el modo masivo siguen funcionando con
filtros activos: el rectángulo solo selecciona los marcadores visibles.

En el mapa temático cada valor del tema tiene un color distinto. Los valores sin
datos (por ejemplo `WTC`, `USE` o `ENGINE TYPE` vacíos, o salida desconocida)
se muestran en gris. Los stands sin coordenadas no tienen marcador en el mapa.
Con zoom 16 o mayor, cada marcador muestra su designador al lado en negro con
contorno blanco.

### Edición masiva (Fase 4)

Pensada para aplicar los mismos valores a muchos stands a la vez:

- **Modo edición masiva** (botón interruptor de la barra superior): activa el
  dibujo de un rectángulo con Leaflet-Geoman sobre el mapa. Se puede **arrastrar**
  con el botón izquierdo o usar el clic-clic nativo de Geoman (primer clic en una
  esquina y segundo clic en la opuesta). Al soltar, se seleccionan y resaltan los
  marcadores visibles que quedan dentro del rectángulo y se abre el panel.
  Mientras el modo está activo el mapa no se arrastra para encuadrar; se sale
  pulsando otra vez el botón.
- **Selección múltiple en la lista y en el mapa**: clic normal selecciona uno;
  `Ctrl`/`Cmd` + clic añade o quita filas; `Mayús` + clic en la lista selecciona
  el rango entre el ancla y la fila pulsada (en el orden y con los filtros
  actuales) y `Mayús` + clic en el mapa añade el marcador a la selección. La
  selección se sincroniza entre lista y mapa y el botón **Editar selección (N)**
  de la cabecera de la lista abre el panel para los stands marcados.
- **Menú contextual (botón derecho)**: con el botón derecho sobre un stand del
  mapa o de la lista se abre un menú con **Editar stand(s) seleccionados**, que
  abre el mismo panel de edición masiva. Si el stand pulsado no estaba
  seleccionado, se selecciona solo; si ya estaba, se conserva toda la selección
  múltiple.
- **Panel de campos comunes**: tiene el mismo ancho, la misma estructura en
  secciones y los mismos campos que el editor individual (Identificación y
  posición, Restricciones de asignación, Tipo y tamaño de aeronave, Rutas y
  observaciones, BLOCKS con umbral y LIMITS, y Geometría poligonal COORD). Los
  campos que no se pueden cambiar en masa (designador, latitud, longitud,
  COORD, BLOCKS y LIMITS) se ven deshabilitados en su misma sección. Solo se
  aplican los campos con su casilla marcada; los demás se conservan: `USE`, `WTC`, `NOTWTC`, `ENGINETYPE`,
  `NOTENGINETYPE`, `PRIORITY`, `CODE mínimo`, `CODE máximo`, `CALLSIGN`,
  `NOTCALLSIGN`, Schengen (`schengen` en el modelo), `ATYP`, `NOTATYP`, `ADEP`,
  `NOTADEP`, `VIA`, `NOTVIA`, `WINGSPAN mínimo`, `WINGSPAN máximo`, `LENGTH
  mínimo`, `LENGTH máximo`, `HEIGHT mínimo`, `HEIGHT máximo`, `MTOW mínimo`,
  `MTOW máximo`, `Radio`, `Salida`, `Máx. aeronave`, `Rampa`,
  `Incompatibilidades`, `HEADING` (grados y tolerancia), `MANUAL`, `AREA`,
  `REMARKS` y `NOTREMARKS`. `USE`, `WTC`, `NOTWTC`, `ENGINETYPE`,
  `NOTENGINETYPE`, `PRIORITY`, `CODE mínimo` y `CODE máximo` usan los mismos
  **botones circulares con leyenda** que el editor individual: `USE`, `WTC`,
  `NOTWTC`, `ENGINETYPE` y `NOTENGINETYPE` admiten varias letras (sin ninguna =
  vacío), `PRIORITY` una sola opción de −3 a +3 y `CODE mínimo`/`CODE máximo`
  una letra A–F o «—» (sin código); si los stands seleccionados tienen valores
  distintos, no hay ninguna marcada hasta elegir. Los círculos están
  deshabilitados hasta marcar la casilla del campo; al marcarla se habilitan y
  se aplica solo lo marcado. La leyenda de cada caso queda justo debajo de su
  fila. No son editables en modo masivo: **designador, latitud, longitud,
  geometría COORD, BLOCKS con umbral ni LIMITS**; se muestran deshabilitados
  con el valor común para conservar la misma estructura que el editor
  individual.
  El botón inferior indica **«Aplicar a N stands seleccionados»**.
- **Validación y guardado**: las mismas reglas que la edición individual (letras
  de `USE`/`WTC`/`NOTWTC`/`ENGINETYPE`/`NOTENGINETYPE`, `PRIORITY` entero de
  −3 a 3, radio y límites de 0 a 999.9 m, MTOW de 0 a 10000000 kg, listas sin
  `,` ni `:`, salida válida, `HEADING` de 0 a 360 grados y tolerancia de 0 a
  180, `REMARKS`/`NOTREMARKS` sin textos vacíos ni `:`, `CODE` coherente, `Máx.
  aeronave` solo con un código de la base de aeronaves o una medida en metros) más
  la coherencia de cada mínimo con su máximo en todos los stands seleccionados.
  Un mínimo o máximo vacío quita ese límite. `CODE` mínimo exige un máximo y el
  mínimo no puede ser mayor que el máximo. Si hay errores no se guarda nada y
  se listan en el panel; si todo es válido se escribe `stands.json` igual que
  en la edición individual y se conservan `id`, `origen`, `aipOriginal` y
  `grpluginOriginal`. La selección y el modo masivo se mantienen tras aplicar.
  Los campos se guardan con los nombres actuales del modelo (`schengen`,
  `notAdep`, `wingspanMax`, `lengthMax`, `codeMin`, `codeMax`).

Criterio de aceptación comprobado con LEMD: seleccionar 10 stands con el
rectángulo (o con `Mayús` + clic en la lista), marcar `USE`, escribir `H` y
pulsar «Aplicar a 10 stands seleccionados» deja 10 stands con `USE=H` en
`stands.json` y 403 sin cambios.

### Aeronave máxima, USE y WINGSPAN desde el AIP (Fase 4.7)

Al añadir un stand desde el AIP (primera carga o alta en una revisión):

- **Máx. aeronave**: en `MAX ACFT` / `MAX_ACFT` solo se admite un **código
  ICAO que exista en la base de aeronaves** (con alias y variantes) o una
  **medida en metros**. Se quitan las notas entre paréntesis
  (`30 m (4)` → `30 m`, `D = 23 m` → `23 m`, `EC-145 (4)` → `EC45`). Si el AIP
  da dos aeronaves (`B744/A346`, `B748/A388`, `B763/B412`, `E145, E45X`…) se
  elige la de **mayor tamaño** según la base FAA (envergadura, largo, alto y
  MTOW); los códigos que no están en la base se descartan. Cualquier otro
  texto (`(2)`, `HEL MAX LEN 19.50 m`, palabras o notas) se **omite**. Los
  ajustes se avisan en el registro, en `logs/{ICAO}-parseo.log`, en el resumen
  de la importación/revisión y en la comprobación masiva del AIP. La misma
  regla se aplica al editar `Máx. aeronave` a mano: si el texto no es un código
  de la base ni una medida en metros, se muestra un error y no se guarda.
- **Ancho, largo y alto del AIP**: se escriben en los campos GRPlugin
  `wingspanMax`, `lengthMax` y `heightMax` del stand. Si el AIP da metros
  explícitos se guardan en `aipOriginal.wingspanM`, `aipOriginal.lengthM` y
  `aipOriginal.heightM` y mandan sobre la tabla FAA:
  - **Envergadura (ancho)**: `MAX ACFT` en metros o `MAX SPAN`, `Max Span`,
    `MAX WINGSPAN`, `MAX DIM`, `ENVERGADURA MAX` o `D = … m` en las
    observaciones.
  - **Largo**: `MAX LEN`, `MAX LENGTH`, `LONGITUD MAX`, `LONITUD MAX` o `LARGO`
    en las observaciones.
  - **Alto**: `MAX HEIGHT`, `MAX HGT`, `ALTURA MAX` o `ALTO` en las
    observaciones.
  Si una medida no viene en metros, se busca el máximo en la base FAA para
  todos los códigos ICAO de `MAX ACFT`: envergadura mayor entre todos los
  códigos y entre con y sin winglets, longitud y altura de cola. Se aceptan
  códigos con guion y alias (`EC-145` → `EC45`, `S-70` → `H60`, `A-109` →
  `A109`). El resultado se guarda sin redondear; el redondeo al alza se aplica
  al exportar.
- **CODE máximo desde el MAX ACFT**: se deduce de la envergadura máxima del AIP
  (medidas explícitas o tabla FAA, con winglets) sin redondear: A < 15 m,
  B 15–<24 m, C 24–<36 m, D 36–<52 m, E 52–<65 m y F 65–80 m. Se escribe en
  `codeMax` al crear el stand desde el AIP, al recargar el AIP (prevalece el AIP
  y se avisa si cambia el código existente) y al abrir un aeropuerto guardado
  con `codeMax` vacío. Si no hay envergadura o supera 80 m, no se asigna.
  `CODE` mínimo no se modifica. Si se cambia **Máx. aeronave** en el editor, en
  la edición masiva o en la revisión del AIP, se recalcula `CODE` máximo con el
  nuevo valor; en el editor el cambio se ve en el formulario al momento. Si en
  la misma edición se elige otro `CODE` a mano, se conserva el elegido. Si el
  nuevo `MAX ACFT` no permite deducir envergadura, se conserva el `CODE` actual
  (salvo que fuera el deducido del `MAX ACFT` anterior).
- **Radio del stand desde el MAX ACFT**: es el radio del círculo que contiene la
  aeronave, calculado con la envergadura y la longitud máximas del `MAX ACFT` en
  la base FAA (o las medidas explícitas del AIP): mitad de la diagonal
  `√(envergadura² + longitud²) / 2`, redondeado al alza a metros enteros. Sin
  datos suficientes (p. ej. `30 m` sin largo, aeronave desconocida sin medidas
  guardadas o `MAX ACFT` vacío) se usa **32 m**. El radio de los ficheros
  GRPlugin se descarta. Se calcula al crear el stand desde el AIP, al recargar el
  AIP y al abrir aeropuertos guardados (si el radio era el de GRPlugin o el valor
  por defecto; un radio editado a mano se conserva). Si se cambia **Máx.
  aeronave** en el editor o en la revisión del AIP, se recalcula; en el editor,
  si también se cambia el radio en la misma edición, se conserva el elegido.
  Junto al campo **Radio** del editor, el botón **Copiar círculo** genera 24
  puntos del círculo con centro en la latitud y longitud del stand (el parking) y
  el radio indicado, y los copia al portapapeles en formato `COORD` de GRPlugin
  (una línea por punto, cada 15°).
- **USE desde las observaciones**: si el texto del stand contiene `HEL`,
  `HELICÓPTERO(S)` o `HELICOPTER(S)` se pone `H`; `GA`, `AVIACIÓN GENERAL` o
  `GENERAL AVIATION` → `P`. También se reconocen otros usos de la guía:
  `MILITAR`/`MILITARY`/`MIL` → `M`, helicópteros militares → `I`,
  `CARGA`/`CARGO` → `C`, aviación de negocios/corporativa → `B`, aviación
  comercial/airlines → `A` y cisternas/tankers → `T`. Si no aparece ninguno, el
  `USE` queda vacío (todas las categorías). El texto se busca en las
  observaciones completas y en el `MAX ACFT` válido.
- **Columnas de observaciones**: los parsers HTML y PDF reconocen `OBSERVACIONES`,
  `REMARKS` y `RMK` como cabecera de observaciones.

**Medidas comunes AIP y GRPlugin (ancho, largo y alto)**:

- Al **importar GRPlugin** sobre stands existentes (estrategias `fusionar` o
  `reemplazar`), o al **cargar AIP** sobre stands que ya tienen datos GRPlugin,
  se comparan `WINGSPAN`, `LENGTH` y `HEIGHT` del stand con los de la otra
  fuente para cada designador.
- Si las dos fuentes tienen valor y **difieren, prevalece el AIP** y se notifica
  la diferencia como **incongruencia**: en el diálogo de importación, en el
  registro del panel, en un aviso/toast de la importación y en
  `logs/{ICAO}-parseo.log` (`AVISO medidas` en GRPlugin; `AVISO` en AIP). El
  mensaje indica el stand, la medida y los dos valores. Si solo una fuente tiene
  la medida, se escribe sin aviso.
- El dato queda siempre en los campos GRPlugin del stand (`wingspanMax`,
  `lengthMax`, `heightMax`). En la carga de AIP que solo actualiza medidas sin
  cambios de campos AIP el estado sigue siendo «sin cambios» y se guarda
  `stands.json` igualmente. La estrategia `solo-nuevos` no toca stands existentes.
- `MTOW` no se deduce del AIP: sigue siendo un campo solo de GRPlugin.

Al **exportar a GRPlugin**, `WINGSPAN`, `LENGTH` y `HEIGHT` se escriben siempre
en metros:

1. Se toma el **valor mayor** entre el campo GRPlugin del stand y lo que aporta
   el AIP: sus metros explícitos (`MAX ACFT`, `MAX SPAN`/`LEN`/`HEIGHT`) o, si no
   los hay, la tabla FAA para todos los códigos ICAO de `MAX ACFT` (envergadura
   con y sin winglets, longitud y altura de cola).
2. Las medidas máximas se **redondean al alza a metros enteros** al exportar
   (`34.11 → 35`, `23.5 → 24`, `79.8 → 80`); los campos guardados conservan el
   valor sin redondear. Los mínimos (`WINGSPAN:Min`, etc.) no se redondean.
3. Si `MAX ACFT` se cambió en la app, una medida que era del AIP anterior se
   recalcula con el valor nuevo; un valor GRPlugin o manual se conserva si es
   mayor.
4. Sin base FAA local solo se pueden usar los metros explícitos del AIP; si no
   hay, no se escribe la medida. Si un código no está en la base se ignora.

Al exportar, si `CODE` máximo está vacío, se deduce del `MAX ACFT` del AIP antes
de escribir el fichero.

En LEMD los PDF actuales traen `MAX ACFT` como `–` en todos los stands, por lo
que no se generan medidas ni `CODE` máximo salvo que se editen los campos o se
importe de GRPlugin.

### Exportación GRPlugin

No hay carpeta de exportación por defecto. La primera vez que se exporta, la
app pide elegir una carpeta con el diálogo nativo y la guarda en
`data/configuracion.json`; si se cancela, no se exporta ni se guarda nada. La
barra de herramientas muestra la carpeta configurada y permite cambiarla cuando
se quiera. Cada exportación crea la subcarpeta `{ICAO}` dentro de la carpeta
elegida y escribe `{ICAO}-stands-YYYYMMDD-HHmmss.txt` y
`{ICAO}-stands-latest.txt` en ella. Los datos internos de la app siguen en
`userData/standdeck/data/`.

El fichero exportado contiene una cabecera en comentarios, los `GROUP` si los
hay, un bloque por stand (en el orden de la lista actual) y las `STANDLIST` del
aeropuerto al final. `WINGSPAN`, `LENGTH` y `HEIGHT` se calculan en metros con
el valor mayor entre AIP y GRPlugin y se redondean al alza como se describe en
«Aeronave máxima, USE y WINGSPAN desde el AIP». Formato canónico: coordenadas
GRPlugin con 3 decimales en los segundos (`DD.MM.SS.sss`; redondeo ±0,0005 s ≈
0,015 m), radio entero y números sin ceros sobrantes. Los segundos decimales del AIP se pasan tal cual:
`402738.99N 0033400.45W` → `N040.27.38.990 W003.34.00.450`. Las líneas con
valores por defecto (`USE`/`WTC` vacíos, `PRIORITY:0`,
sin rangos, etc.) se omiten; `HEADING` se escribe con tolerancia explícita. Las
comillas de cierre del radio, los `BLOCKS` huérfanos y los comentarios del
original no se exportan. Las incompatibilidades se exportan como `BLOCKS:Stands`
(sin umbral) y cada bloqueo condicional como
`BLOCKS:Stands:EnvergaduraOCódigo[:Longitud]`; un `BLOCKS` con umbral sin
envergadura o código es un error de exportación. La exportación individual y la
conjunta lanzan un error si dos stands activos comparten designador (aunque
tengan rampas distintas); GRPlugin nunca recibe parking con el mismo designador.
Probado con round-trip completo de los 245 stands de LEBL y los 410 de LEMD.

### Exportación conjunta de varios aeropuertos (Fase 7)

El botón **Exportar varios…** abre un diálogo para generar **un único fichero
GRPlugin** con varios aeropuertos:

- **Selección**: una casilla por FIR (`LECB` Barcelona, `LECM` Madrid, `GCCC`
  Canarias y cualquier otra FIR escrita a mano que use algún aeropuerto) y una
  casilla por aeropuerto existente con datos guardados. Marcar una FIR selecciona sus
  aeropuertos con datos; desmarcar un aeropuerto dentro de una FIR deja esa FIR
  parcial (la casilla de la FIR queda sin marcar y el resumen cuenta los
  aeropuertos reales). Los aeropuertos sin datos aparecen deshabilitados. El
  diálogo muestra siempre cuántos aeropuertos y stands se van a exportar y
  deshabilita **Aceptar** si no hay ninguno.
- **Archivo**: se escribe en la **raíz de la carpeta de exportación elegida**
  (no en subcarpetas por ICAO): `GRpluginStands-YYYYMMDD-HHmmss.txt` y la copia
  `GRpluginStands-latest.txt` con el mismo contenido. Si no hay carpeta
  configurada se pide con el diálogo nativo, igual que la exportación
  individual.
- **Contenido**: una sola cabecera con la lista de aeropuertos y sus counts,
  los `GROUP` de todos los aeropuertos unidos por nombre y sin elementos
  duplicados, los stands agrupados por aeropuerto (en orden de ICAO) con las
  `STANDLIST` de cada aeropuerto justo después de sus stands. Las reglas de
  formato, medidas y omisión de valores por defecto son las mismas que en la
  exportación individual.
- **Validación**: antes de escribir se ejecuta **Salud** de todos los
  aeropuertos elegidos; si alguno tiene errores, no se escribe nada y el error
  indica el aeropuerto (el diálogo de salud del aeropuerto se abre al revisarlo
  en su pestaña). También se comprueba que cada stand pertenece al aeropuerto
  indicado, que no hay aeropuertos repetidos y que **ningún aeropuerto tiene dos
  stands activos con el mismo designador** (aunque tengan rampas distintas):
  GRPlugin nunca recibe parking con el mismo designador. Un duplicado
  desactivado no se exporta y no bloquea. La exportación conjunta queda anotada
  en `logs/{ICAO}-parseo.log` de cada aeropuerto incluido.
- La exportación individual (`{carpeta}/{ICAO}/{ICAO}-stands-*.txt`) no cambia.

### Comprobación de cambios del AIP de todos los aeropuertos (Fase 8)

El botón **Comprobar AIP de todos** lanza una comprobación de solo lectura de
todos los aeropuertos con stands guardados (del catálogo o importados):

- Si el aeropuerto tiene URL del AIP recordada (`data/urls-aip.json`) o es del
  catálogo (se usan sus cartas PDC de ENAIRE), descarga y parsea sus documentos
  con el mismo parser y calcula la revisión con
  `calcularRevisionAip`, igual que una recarga normal, pero **sin guardar nada**
  (no escribe `stands.json`, `aip-original.json` ni la caché de pendientes).
- Cada aeropuerto queda en uno de estos estados: **Con cambios** (con el
  recuento de campos, altas y bajas), **Sin cambios**, **Sin URL** (no hay URL
  recordada), **Sin datos** (tiene URL pero no stands) o **Error** (fallo de
  descarga, HTTP, parseo o fichero dañado, con el mensaje). El detalle añade
  cuántos textos condicionales no descifrables se omiten, si los hay.
- El diálogo muestra un resumen con los cinco recuentos y la lista de
  aeropuertos con su FIR, stands guardados y detalle. Solo los aeropuertos con
  cambios tienen botón **Revisar**: al pulsarlo se selecciona ese aeropuerto y
  se ejecuta su recarga normal desde la URL recordada, que abre el diálogo de
  revisión para aplicar o descartar los cambios.
- La comprobación deja constancia en `logs/{ICAO}-parseo.log` de los
  aeropuertos con cambios, sin cambios o error; no toca los datos.

### Resumen de la importación inicial

La primera carga de un AIP (sin `stands.json`) no guarda directamente: abre el
**Resumen de la importación** con todos los stands como altas. Cada fila del
resumen permite editar `rampa`, `máx. aeronave` (solo un código ICAO de la base
de aeronaves o una medida en metros; muestra sugerencias al escribir),
`salida`, `incompatibilidades`, `lat` y `lon`, y desmarcar los stands que no se
quieran importar. Las altas sin coordenadas muestran el botón
**Seleccionar en mapa**: el resumen se oculta, se elige el punto en el mapa y
vuelve con Lat y Lon rellenas, conservando el resto de cambios. También se
pueden escribir a mano; dejarlas vacías importa el stand sin coordenadas. Al
pulsar **Importar seleccionados** se guardan `stands.json` y
`aip-original.json` con los datos editados, se borra el pendiente de la caché y
se actualiza el aeropuerto. **Cancelar** no importa nada. Si `máx. aeronave` no
es válido, se muestra un error y no se importa. Los ajustes de `MAX ACFT` y los
textos condicionales no descifrables se muestran en el mismo resumen.

### Revisión de cambios del AIP (Fase 3.5)

Al recargar el AIP de un aeropuerto que ya tiene `stands.json` se compara el
AIP nuevo con el estado actual y con el último `aip-original.json`:

- **Emparejamiento con rampa**: los stands se emparejan por designador teniendo
  en cuenta la **rampa** cuando viene especificada. Primero se busca el mismo
  designador y la misma rampa; si un stand no tiene rampa (datos de GRPlugin) o
  el AIP cambia la rampa, se elige la posición más cercana entre los candidatos
  con ese designador. El mismo designador en rampas distintas (por ejemplo en
  LEZL) son stands distintos: no se pisan ni crean duplicados.
- **Campos modificados** (todas las diferencias con el AIP nuevo): `rampa`,
  `máx. aeronave`, `salida`, `incompatibilidades` y `posición` (lat/lon, con
  tolerancia ~0,1 m). Se listan todos los campos cuyo valor actual difiere del
  AIP nuevo, aunque el AIP no haya cambiado ese campo respecto al AIP anterior:
  así se ven y se pueden aceptar o rechazar las ediciones manuales o automáticas
  previas. El valor AIP nuevo de cada campo es editable en el propio diálogo
  (rampa, máx. aeronave, salida, incompatibilidades, lat y lon); solo se envían
  los valores cambiados de los campos marcados. Si el valor actual coincide con
  el del AIP anterior (o con el valor por defecto del AIP cuando no hay AIP
  anterior), la casilla llega marcada. Si no coincide, es un **conflicto**: se
  marca «editado en la app», la fila se resalta y la casilla llega sin marcar
  para no pisar la edición; aun así se puede marcar para aceptar el AIP o dejar
  desmarcada para conservar el valor actual. Un stand que solo venía de
  GRPlugin no es un conflicto: el AIP prevalece y sus cambios llegan marcados.
  - Si la **posición** difiere en **más de 25 m**, la revisión muestra el aviso
    «Posición a más de 25 m: verificar» y la casilla de posición llega
    **desmarcada** por defecto para verificarla manualmente. Si difiere en 25 m
    o menos, la casilla llega marcada (salvo el conflicto anterior).
  - La **posición de un parking sin coordenadas en el AIP** se lista con lat y
    lon vacías para poder introducirlas antes de aplicar. Si el stand ya tiene
    coordenadas en la app, la casilla llega desmarcada (conflicto) para no
    borrarlas.
  - `máx. aeronave` muestra las mismas sugerencias de aeronaves que el editor y
    se valida contra la base: solo un código de la base o una medida en metros.
  - Los campos GRPlugin (USE, WTC, PRIORITY, BLOCKS...) no se comparan ni se
    tocan, salvo las medidas comunes de ancho, largo y alto, que se actualizan con
    el valor del AIP y aviso de diferencia (ver «Medidas comunes AIP y GRPlugin»).
- **Incongruencias entre el AIP y el GRPlugin**: el diálogo lista las diferencias
  con el GRPlugin guardado (posición, incompatibilidades, `WINGSPAN`/`LENGTH`/
  `HEIGHT` y stands que solo existen en GRPlugin). Al aplicar prevalece el AIP;
  los stands que solo existen en GRPlugin se conservan.
- **Nuevos en el AIP**: stands que no existían en el estado ni en el AIP anterior.
  Se muestran en una tabla editable (`rampa`, `máx. aeronave` con sugerencias y
  validación contra la base, `salida`, `incompatibilidades`, `lat` y `lon`); si
  se marcan se añaden con los valores editados y los valores GRPlugin por
  defecto. Si el AIP no trae coordenadas, `lat` y `lon` quedan vacías para poder
  escribirlas.
- **Desaparecen del AIP**: stands con `origen` `aip` o `mixto` que ya no están en
  el documento. Si se marcan se eliminan; si no, se conservan. Los stands que
  solo vienen de GRPlugin nunca se proponen como baja.
- **Omitidos**: stands eliminados en la app que siguen en el AIP. No se vuelven a
  añadir.
- **Texto condicional no descifrable**: el AIP tiene texto condicional que el
  parser no puede descifrar. El texto se omite; los designadores de la lista se
  importan igualmente como incompatibles. El diálogo lo lista con el stand y el
  texto original marcado como «no legible o descifrable», sin casilla.
- **Ajustes de MAX ACFT**: el diálogo lista los valores de `MAX ACFT` que se
  han omitido o normalizado (por ejemplo `B744/A346` → aeronave mayor o
  `(2)` → omitido) y el resumen indica cuántos hay. Solo se admite un código
  ICAO que exista en la base de aeronaves o una medida en metros; con dos
  aeronaves se elige la mayor y los códigos desconocidos se descartan.

El diálogo muestra una fila por stand; cada cambio indica el valor actual de la
app y el del AIP nuevo con etiquetas   «App» y «AIP» (prevalece el AIP). El valor
AIP nuevo se puede editar antes de aplicar y, si se cambia, se usa el valor
editado. En las altas, la clave de cada fila incluye la rampa para distinguir
el mismo designador en rampas distintas. Permite marcar/desmarcar cada cambio y editar los datos de los stands
nuevos antes de importarlos, «Marcar todo» y «Desmarcar todo», y muestra cuántos
cambios hay marcados. «Aplicar seleccionados» guarda
`stands.json` y `aip-original.json` (el `aipOriginal` de cada stand pasa a ser
el del AIP nuevo), borra el pendiente de la caché y escribe una línea JSONL en
`logs/cambios.log` con los campos aplicados, altas, bajas y descartados. Si la
escritura de `stands.json` falla se restaura `aip-original.json` y no se cambia
nada en memoria.

«Cancelar» o Esc descartan la revisión: no se modifica `stands.json` ni
`aip-original.json`, se borra el documento pendiente y se anota en el log. Si
al recargar el mismo AIP no hay ningún cambio, se actualiza `aip-original.json`
y se avisa («El AIP de X no tiene cambios»).

Probado con LEPA (HTML: 164 stands → AIP modificado con 6 campos, 1 alta, 2
bajas), con LEMD (PDF PDC 1 → PDC 2: 192 altas y 221 bajas) y con un campo
editado en la app que el AIP cambia o no cambia (conflicto visible en los dos
casos). La carga conjunta de las dos PDC de LEMD (413 stands) se compara con el
estado existente sin bajas falsas.

### Mejoras de edición y revisión (Fase 4.5)

- **Seleccionar visibles y edición masiva**: el botón **Seleccionar visibles (N)**
  de la cabecera de la lista selecciona todos los stands filtrados/visibles y
  sincroniza lista y mapa; **Editar selección (N)** abre el panel masivo para
  ellos.
- **Historial, copias y deshacer**: antes de cada guardado con cambios se guarda
  una copia del `stands.json` anterior en `data/{ICAO}/historial/*.json` (máximo
  20 copias, las más antiguas se podan). **Historial (N)** lista las copias con
  fecha y motivo; **Restaurar** consume esa copia y respalda antes el estado
  actual con motivo «Antes de restaurar…». **Deshacer** (o `Ctrl/Cmd+Z` fuera de
  los diálogos y de los campos de texto) consume la copia más reciente, por lo
  que se puede ir deshaciendo hacia atrás. El diálogo de historial muestra
  además los **movimientos** (guardados, deshechos y restauraciones) de
  `data/{ICAO}/historial-movimientos.json` (máximo 200). **Eliminar historial**
  (en el diálogo de historial, con confirmación) borra las copias y los
  movimientos del aeropuerto sin modificar ni revertir los stands actuales. El
  reset del aeropuerto borra el historial y los movimientos; eliminar el
  aeropuerto borra todo.
- **Tabla a la izquierda y redimensionable**: la tabla de stands queda a la
  izquierda del mapa (ancho inicial 540 px). El divisor entre ambos se arrastra
  para cambiar el ancho de la tabla y del mapa (mínimo 340 px de tabla y 320 px
  de mapa); con el divisor enfocado, las flechas lo mueven (Mayús = 64 px) y el
  doble clic restablece 540 px. El ancho elegido se recuerda en el
  almacenamiento local.
- **Salud del aeropuerto**: botón **Salud (N)** (en rojo si hay errores) con el
  resumen de errores y avisos. Los errores (rangos mínimos/máximos incoherentes,
  `PRIORITY` fuera de rango, coordenadas o radio inválidos, `BLOCKS`/`LIMITS`
  incoherentes, **código de Máx. aeronave que no existe en la base de datos de
  aeronaves**, **stands duplicados**: dos o más stands con el mismo designador,
  aunque tengan rampas distintas, etc.) **bloquean la exportación**: al pulsar
  Exportar se abre este panel y no se escribe nada. El mensaje de stand
  duplicado indica cuántos lo comparten, la rampa de cada uno y que GRPlugin no
  admite designadores repetidos. Los avisos (referencias
  a stands inexistentes, conflictos de listas, posición duplicada, etc.) se
  muestran para revisarlos. Cada problema tiene un botón **Editar stand**.
  Avisos añadidos en la Fase 9 (no bloquean la exportación): **`BLOCKS` no
  recíprocos** (A bloquea a B pero B no bloquea a A; solo si B existe y no es
  A), **`LIMITS` contradictorios** (envergadura limitada en metros o código
  A–F menor que el mínimo del otro stand, o longitud limitada menor que su
  mínimo) y **`LIMITS` mutuos** (A y B se limitan entre sí; se avisa una vez).
  No se miden solapes geométricos. El botón **Corregir bloqueos (N)**, junto a
  **Salud**, corrige los avisos de `BLOCKS` no recíprocos: pide confirmación y
  añade en el otro sentido el bloqueo que falta (la misma incompatibilidad o el
  mismo `BLOCKS` con umbral).
- **Filas marcadas en la lista**: los stands con problemas de salud se marcan
  con un borde y un degradado suave desde la izquierda de la fila: **rojo** si
  tienen un error o les faltan coordenadas, y **amarillo** si solo tienen
  avisos. Si coinciden error y aviso, prevalece el rojo.
- **Recordar URL del AIP y recargar**: al cargar el AIP desde URL se guardan las
  URL en `data/urls-aip.json` por aeropuerto. El diálogo de URL se abre con ellas
  (también al escribir el ICAO) y **Recargar AIP** vuelve a cargarlas con un clic.
  Si no hay URL guardadas, se usan las cartas PDC de ENAIRE incluidas en los
  datos de la aplicación para ese aeropuerto (36 aeropuertos; PDC 1 en todos y
  PDC 2 en LEMD, LEVC y LEBB). Las URL guardadas tienen prioridad. El reset y la
  eliminación del aeropuerto conservan estas URL.
- **Restaurar originales AIP/GRPlugin**: el editor muestra los campos que
  difieren del original, agrupados por fuente (AIP y GRPlugin), con
  **Restaurar** por campo o por fuente. En la barra superior, **Restaurar
  originales** restaura en masa los stands visibles/filtrados (según las casillas
  AIP/GRPlugin). Si hay designador duplicado se bloquea toda la restauración. En
  stands mixtos, la posición y las incompatibilidades se comparan/restauran solo
  desde el AIP; el resto de campos GRPlugin se conserva al restaurar el AIP. El
  listado **Cambios respecto al original** está minimizado por defecto; se abre
  y se cierra al hacer clic en su cabecera.
- **Geometría en el mapa**: selecciona un único stand y pulsa **Geometría** (o
  «Geometría» en su popup). El centro se mueve con un marcador arrastrable y el
  radio con un tirador al este, un círculo o el campo **Radio**; también se puede
  **Dibujar COORD** con un polígono Leaflet-Geoman (clic en los vértices y clic en
  el primero o doble clic para cerrar), editar sus vértices y **Usar círculo**
  para volver al área circular. **Aplicar geometría** valida y guarda con
  historial. **Cancelar** o salir del modo descarta los cambios.
- **Filtro de designador con comodines**: el buscador superior es un filtro más
  de la lista y del mapa (`*A`, `3*`, `3**`, `T`, comas para alternativas).
  `Enter` selecciona y centra el primer stand visible y `Ctrl/Cmd+F` enfoca el
  filtro.
- **Mapa temático y leyenda dinámica**: el selector de la leyenda permite
  `Según filtro activo` (automático: Schengen → prioridad → WTC → USE →
  ENGINE TYPE → CODE mínimo → CODE máximo → salida) o un tema explícito (salida,
  Schengen, prioridad, WTC, USE, ENGINE TYPE, CODE mínimo, CODE máximo). Los
  marcadores se colorean por ese campo (WTC, USE, ENGINE TYPE, CODE mínimo y
  CODE máximo se calculan con todos los stands para no cambiar al filtrar) y la
  leyenda solo muestra las categorías visibles.
- **Agrupar por valores comunes**: el selector de tema del mapa incluye las
  opciones **Indicativos** (`CALLSIGN`), **ADEP** y **NOTCALLSIGN**, que agrupan
  los stands visibles con el mismo conjunto de valores del campo (sin
  distinguir mayúsculas, orden ni repetidos). Cada grupo tiene su color en los
  marcadores y en la leyenda. Además, se dibuja un polígono con borde azul
  discontinuo alrededor de los stands más cercanos de cada grupo (los que están a
  200 m o menos entre sí); los stands del mismo grupo que quedan lejos no entran
  en ese polígono. En la esquina inferior derecha del polígono se muestran los
  valores comunes. Los stands sin valores en el campo elegido se ven en gris. Al
  pulsar una entrada de la leyenda se seleccionan todos los stands del aeropuerto
  con esos valores en ese campo, aunque un filtro los oculte, y se abre la
  edición masiva. La etiqueta de cada polígono del mapa hace lo mismo al
  pulsarla; al pasar el ratón por ella se resalta su polígono.

### Base de datos de aeronaves (FAA Aircraft Characteristics Database)

La app incorpora una base local con las características de aeronaves que publica
la FAA en su Aircraft Characteristics Database (dominio público):
`https://www.faa.gov/airports/engineering/aircraft_char_database`.

- **Descarga y parser** (`src/main/aircraft-db.ts`): descarga el libro Excel y lo
  parsea con SheetJS (`xlsx`). La página oficial enlaza el libro en
  `/airports/engineering/aircraft_char_database/aircraft_data`, que la FAA sirve
  como `.xlsx` aunque no tenga extensión; el enlace se descubre desde la página
  y el patrón antiguo `.../media/FAA-Aircraft-Char-Database-v2-201810.xlsx` queda
  como respaldo. Se lee la hoja `Aircraft Database` (o `ACD_Data` en la versión
  actual, o cualquier hoja con columna `ICAO Code`). Las columnas se localizan
  por el texto de la cabecera (sin distinguir mayúsculas ni tildes), no por
  posición: `ICAO Code`, `Manufacturer`, `Model` (prefiere `Model_FAA`),
  `Wingspan` (sin/con winglets), `Length`, `Tail Height`, `ICAO WTC`, `FAA WTC`
  (o `FAA_Weight`), `MTOW` y `Approach Speed`. Si falta una columna opcional el
  campo queda `null` y se registra un aviso; si falta `ICAO Code` se lanza un
  error controlado.
- **Conversión y normalización**: pies → metros (× 0,3048, 2 decimales) y
  libras → kg (× 0,453592, entero); `ICAO WTC` se normaliza a `L`/`M`/`H`/`J`
  (`Light`/`Medium`/`Heavy`/`Super`); valores ambiguos como `Light/Medium`
  quedan `null` con aviso. Se ignoran filas vacías o sin código ICAO; si un
  código se repite se conserva la última fila y se registra un aviso. El modelo
  resultante está indexado por código ICAO (`B738`, `A320`, `A388`…). En la
  versión actual de la FAA, `B738` queda con `wingspanM = 34.32` (112,6 ft sin
  winglets), `wingspanWithWingletsM = 35.78` (117,4 ft con winglets),
  `lengthM = 39.47`, `wtcIcao = M` y `mtowKg = 79016`.
- **Suplemento único de aeronaves**: todo lo que la ACD de la FAA no incluye
  está en `src/shared/aeronaves-especiales.ts`, un solo módulo con helicópteros,
  aviones anfibios y el resto de designadores ICAO:
  - **Helicópteros (67 con medidas completas)**: la ACD solo trae aviones de ala
    fija, algunos anfibios y el tiltrotor V-22. Se añaden 64 códigos de la tabla
    pública «Helicopter Data» de la FAA (AC 150/5390-2D «Heliport Design»,
    5-ene-2023, y `Heliport-Dimensions-Tool_3.xlsx`) más tres modelos
    adicionales: H160 y H175/EC75 (datos de EASA y Airbus) y Westland WG30
    (datos del fabricante e ICAO). De la tabla FAA se toman el diámetro del
    rotor como `wingspanM`, el largo total como `lengthM`, el alto total como
    `tailHeightM` y el MTOW lb→kg; `wtcIcao` se deduce del MTOW (L ≤ 7000 kg,
    M < 136000 kg) y `wtcFaa` de la clase de peso de la FAA (Small ≤ 41000 lb,
    Large por encima); `approachSpeedKt` queda `null`. Cuando un designador ICAO
    agrupa varios modelos de la tabla (A109, A119, B06, H500, H269, entre otros)
    se conserva el mayor valor de cada medida. El V-22 no se duplica porque ya
    está en la ACD.
  - **Aviones anfibios de extinción (2)**: la ACD tampoco incluye los Canadair
    CL-215 ni CL-415. El módulo añade `CL2T` (CL-215/CL-215T Scooper) y `CL4T`
    (CL-415 Super Scooper). El CL2T usa el TCDS EASA.IM.A.643 (edición 02,
    15-12-2024, validación del certificado de tipo canadiense de Transport
    Canada): envergadura 28,6 m, largo 19,82 m, alto 8,9 m y MTOM en tierra
    19.731 kg (43.500 lb). El CL4T usa las fichas de Viking Air/De Havilland
    Canada: envergadura 28,6 m, largo 20,4 m con radomo, alto 8,98 m y MTOW en
    tierra 19.890 kg (43.850 lb). En ambos `wtcIcao = M`, `wtcFaa = Large`,
    `wingspanWithWingletsM = null` y `approachSpeedKt = null`.
  - **Resto de designadores ICAO Doc 8643 (2161)**: se añaden los designadores
    del documento ICAO «Aircraft Type Designators» que faltaban en la ACD y en
    los dos suplementos anteriores, incluidos los helicópteros que no estaban en
    la lista de 67 (por ejemplo NH90 o Mi-8) y tipos como B3XM, CRJX o F28.
    Fuente: base pública `https://doc8643.icao.int/external/aircrafttypes`,
    copia de 2026-11-13 (`sourceVersion = 2026-11-13`). Se guardan fabricante,
    modelo principal y `wtcIcao` del documento ICAO; el documento no da
    dimensiones, MTOW ni velocidad de aproximación, así que esos campos quedan
    `null` y `wtcFaa` queda `null`. El WTC ambiguo `L/M` queda `null`. El
    documento ICAO no incluye algunos códigos genéricos o antiguos que usan
    algunos AIP (por ejemplo A330, B747, B757, B767 o PA28).
- **Fusión de los suplementos y alias**: el suplemento completo se añade con
  `completarAeronavesConSuplemento` al archivo único de la base cuando faltan
  sus códigos (primera carga, migración desde el formato anterior o actualización
  de la app), sin pisar los códigos que ya existan ni volver a añadir los
  eliminados por el usuario; con la base de la FAA actual (388 aviones) la barra
  muestra 2618 aeronaves (388 de la FAA, 67 helicópteros, 2 aviones anfibios y
  2161 designadores ICAO Doc 8643). Para el
  AIP se aceptan códigos con guion y alias (`EC-145`/`H145`/`UH-72` → `EC45`,
  `S-70`/`UH-60` → `H60`, `A-109`/`AW109` → `A109`, `AW139` → `A139`,
  `AW101`/`EH101` → `EH10`, `CL215`/`CL-215` → `CL2T`, etc.). El buscador de
  aeronaves también encuentra `CL2T` al escribir `CL215` o `CL-215`.
- **Almacenamiento en un solo archivo**: `data/aircraft-db.json` guarda todo:
  `formato` (2), `version` (fecha `Last updated` de la FAA, URL, `ETag` y
  `Last-Modified`), `pospuesta`, `aeronaves` activas, `eliminadas` (se
  conservan) y `revisiones` pendientes de la FAA. La escritura es atómica
  (`*.tmp` + `rename`) y la base se mantiene en memoria en el proceso principal.
  Al leer un archivo del formato anterior (base indexada por ICAO más
  `aircraft-db.version.json`, `aircraft-db.postponed.json` y
  `aircraft-db.local.json`), la app lo migra al archivo único y borra los
  archivos antiguos.
- **Al arrancar** (no bloqueante): si no hay base local se descarga y guarda en
  silencio (sin pop-up). Si ya hay base local se consulta la página oficial y se
  hace `HEAD` al libro para leer `ETag`/`Last-Modified` (timeout total de 5 s, un
  intento; se compara por fecha ISO y, si coincide, por `ETag`). Si la FAA tiene
  una fecha más reciente aparece el pop-up modal «Nueva versión de la base de
  datos de aeronaves» con las dos fechas, **Actualizar ahora** (indicador de
  progreso, descarga, parsea e integra la descarga en el archivo único y muestra
  el toast «Base de datos de aeronaves actualizada»; si falla muestra el error y
  permite reintentar o cancelar) y **Más tarde** (no vuelve a preguntar en la misma
  sesión). La casilla «No volver a avisar hasta la próxima versión» guarda la
  versión pospuesta para no preguntar por ella en próximos arranques. Sin
  conexión o con error HTTP la app arranca igualmente, sin errores al usuario, y
  anota el aviso en `logs/aircraft-db.log`.
- **Barra de herramientas**: debajo de las acciones de la cabecera, la barra
  `Base de aeronaves FAA` muestra la fecha de la versión y el número de
  aeronaves de la base local (`07/01/2025 · 2618 aeronaves`: 388 de la FAA, 67
  helicópteros, 2 aviones anfibios y 2161 designadores ICAO Doc 8643 del
  suplemento), o «Sin base local». La
  insignia refleja el estado: «Descargando…» mientras llega la base
  inicial, «Comprobando…», «Al día», «Nueva versión disponible» (con la fecha
  FAA en el título), «Actualizada», «Sin conexión» si falla la comprobación o
  la descarga inicial, «Actualizando…» mientras se fuerza la descarga y «Error al
  actualizar» si falla. El botón **Actualizar base de aeronaves** (o **Descargar
  base de aeronaves** si no hay base local) deshabilita el botón, muestra el
  indicador de progreso y llama a `aircraftDb.update()` para descargar, parsear
  e integrar la base aunque ya exista; al terminar actualiza fecha, número y
  estado, muestra el toast «Base de aeronaves actualizada», avisa si hay datos
  de la FAA pendientes de revisar y lo anota en el registro. Si la actualización
  se lanza desde el pop-up, la barra también se actualiza al recibir el evento
  del proceso principal.
- **Integración de la descarga FAA**: cada actualización se integra por código
  ICAO. Si el código no existe, se añade automáticamente. Si ya existe y los
  datos de la FAA son distintos, no se pisan: la aeronave queda marcada como
  **Revisar** y se guarda la propuesta de la FAA en `revisiones` hasta que el
  usuario decida. Si los datos son iguales, solo se actualiza la versión de
  origen. Los códigos que la FAA ya no incluye y los eliminados por el usuario
  se conservan en la base del programa.
- **Consulta de la base de aeronaves**: el botón **Consultar base…** abre un
  diálogo que busca por código ICAO o por nombre (fabricante y modelo) con la
  misma búsqueda que el campo **Máx. aeronave**. Muestra la lista de resultados
  y, al seleccionar una aeronave, todos sus datos: ICAO, fabricante, modelo,
  envergadura sin/con winglets, longitud, altura de cola, WTC ICAO, WTC FAA,
  MTOW, velocidad de aproximación y versión de origen. Los botones **Editar** y
  **Eliminar** actúan sobre la aeronave seleccionada; **Eliminar** pide
  confirmación y la pasa a `eliminadas` dentro del archivo único, así que no
  reaparece al actualizar la FAA. Las ediciones se guardan en el mismo archivo.
  Si hay aeronaves con datos distintos de la FAA, el diálogo muestra un aviso
  con el número y el botón **Revisar datos FAA…**. Cada revisión compara la base
  actual con la propuesta de la FAA campo a campo y permite **Aplicar datos
  FAA** o **Descartar datos FAA**.
- **Exportar la base de aeronaves**: el botón **Exportar base…** del diálogo de
  consulta abre el diálogo nativo de guardado y escribe el archivo único
  completo (formato, versión, aeronaves activas, eliminadas y revisiones
  pendientes). El nombre propuesto es `StandDeck-aeronaves-YYYY-MM-DD.json`; la
  carpeta inicial es la de exportación configurada o, si no hay, Documentos. Si
  un usuario aporta ese archivo al proyecto, sus datos nuevos o corregidos se
  integran en el suplemento `src/shared/aeronaves-especiales.ts` (tabla
  `AERONAVES_ICAO_DOC8643` o entradas de `HELICOPTEROS_ADICIONALES` y
  `AERONAVES_ESPECIALES`); el archivo local `data/aircraft-db.json` es la base
  que cada instalación actualiza desde la FAA.
- **API e IPC**: canales `aircraft-db:get`, `aircraft-db:estado`,
  `aircraft-db:check-update`, `aircraft-db:update`, `aircraft-db:editar`,
  `aircraft-db:eliminar`, `aircraft-db:revisiones`, `aircraft-db:revisar`,
  `aircraft-db:exportar` y `aircraft-db:postpone`; el
  preload los expone en `window.standdeck.aircraftDb` y en el alias
  `window.api.aircraftDb`. El proceso principal avisa al renderer con los
  eventos `aircraft-db:update-available` (nueva versión) y `aircraft-db:estado`
  (resultado de la comprobación de arranque, descarga inicial o actualización),
  y guarda el último estado para responder a `aircraftDb.estado()` si la ventana
  se recarga.
- **Log**: `logs/aircraft-db.log` (JSONL) con una línea por evento
  (`descarga-inicial`, `comprobacion-version`, `actualizacion`, `migracion`,
  `edicion-local`, `borrado-local`, `revision-faa`, `exportacion`, `posposicion`,
  `warning` y `error`).
- **Uso de la base**: el buscador de **Máx. aeronave** y el cálculo de
  `WINGSPAN`, `LENGTH` y `HEIGHT` (Fases 4.7 y 4.10) ya usan esta base. Rellenar
  automáticamente el `wtc` de los stands con la base FAA está previsto para la
  Fase 6; por ahora `wtc` se edita a mano.

### Dónde están los datos

Todo vive en `userData/standdeck/` (`%APPDATA%/StandDeck/`
en Windows; la ruta exacta se ve en «Abrir carpeta de datos»). En la **versión
portable de Windows**, `userData` es la subcarpeta `Datos` junto al `.exe`: los
datos quedan en `Datos\standdeck\` (la aplicación guarda ahí también
la caché de Chromium: `Cache`, `Local Storage`, etc.). Si `Datos` no se puede
crear, se usa `%APPDATA%\StandDeck\standdeck`.

Al arrancar, si existe la carpeta antigua `parking-aip-grplugin` y no la nueva
`standdeck`, la aplicación la renombra a `standdeck` (en el portable:
`Datos\parking-aip-grplugin` → `Datos\standdeck`). También migra los datos de
la versión anterior (`%APPDATA%\Parking AIP GRPlugin\parking-aip-grplugin` en
Windows, o la carpeta equivalente de macOS/Linux) a la carpeta nueva. Así
cualquier instancia de la aplicación conserva sus datos. Si ya hay datos en la
carpeta nueva, no se toca la antigua.

```
standdeck/
  data/
    aircraft-db.json         archivo único de la base de aeronaves: versión FAA, pospuesta, activas, eliminadas y revisiones
    configuracion.json       configuración global: carpeta de exportación y últimas carpetas de GRPlugin y AIP
    aeropuertos.json         nombre, FIR y alta manual de los aeropuertos ({ICAO}: {{ nombre?, fir?, anadido? }})
    urls-aip.json            últimas URL del AIP por aeropuerto (se conservan al eliminar el aeropuerto)
    {ICAO}/
      stands.json            estado actual (editado)
      aip-original.json      último parseo AIP (solo lectura)
      grplugin-original.json último GRPlugin importado por designador
      grplugin-global.json   GROUP y STANDLIST del GRPlugin importado
      historial/             copias automáticas previas a cada guardado (*.json, máx. 20)
      historial-movimientos.json  histórico de guardados, deshechos y restauraciones (máx. 200)
  cache/
    {ICAO}-aip-raw.html      último HTML cargado (con -1, -2... si fueron varios)
    {ICAO}-aip-raw.pdf       último PDF cargado (con -1, -2... si fueron varios)
    {ICAO}-aip-pendiente.pdf documentos de una recarga pendiente de revisión
                             (con -1, -2... si fueron varios)
  logs/
    {ICAO}-parseo.log        cargas, importaciones, ediciones, exportaciones, revisiones del AIP, borrados, avisos y errores
    cambios.log              JSONL con cada revisión del AIP aplicada (campos, altas, bajas y descartados)
    aircraft-db.log          JSONL de descargas, comprobaciones, actualizaciones, migraciones, ediciones, borrados, revisiones FAA, exportaciones, posposiciones y errores
```

Las escrituras son atómicas (fichero `*.tmp` + `rename`). Los errores de
escritura se registran en `logs/{ICAO}-parseo.log` y se muestran en la interfaz.

## Ejemplo de carga con datos reales

1. Deja seleccionado **LEMD — Adolfo Suárez Madrid-Barajas**.
2. Pulsa **Cargar AIP (URL)** y pega:

   ```
   https://aip.enaire.es/AIP/contenido_AIP/AD/AD2/LEMD/LE_AD_2_LEMD_PDC_1_en.pdf
   ```

   Resultado esperado: «221 stands parseados, 0 warnings, 0 errores», 221 filas
   y 221 marcadores (68 autónomas, 148 remolcadas, 5 ambas). Para cargar
   LEMD completo, pega las URL de PDC 1 y PDC 2 (una por línea): 413 stands.
3. El AIP de LEPA se publica en HTML (164 stands):

   ```
   https://aip.enaire.es/AIP/contenido_AIP/AD/AD2/LEPA_LESJ/LE_AD_2_LEPA_LESJ_PDC_1_es.html
   ```

4. Para probar la importación GRPlugin: **Importar GRPlugin (.txt)** →
   `GRPlugin/LECB/GRpluginStands.txt`, marca solo `LEPA`, estrategia *Fusionar*.
   Resultado: «0 nuevos, 164 actualizados, 0 ignorados»; los campos AIP se
   conservan y los GRPlugin pasan a los stands (`origen = 'mixto'`).
5. Para editar: selecciona un stand y pulsa ✎ (o doble clic). Cambia, por
   ejemplo, `PRIORITY`, `WTC`, `ADEP` y añade una incompatibilidad (`BLOCKS` sin
   umbral) o un `BLOCKS` con umbral; pulsa **Guardar cambios**.
6. Para exportar: pulsa **Exportar GRPlugin**. La primera vez elige la carpeta
   de exportación; después se crea `{carpetaElegida}/LEPA/LEPA-stands-YYYYMMDD-HHmmss.txt`
   y `LEPA-stands-latest.txt`. La carpeta se puede cambiar en la barra de
   herramientas.
7. Para eliminar un stand: selecciónalo y pulsa **Supr** (o la ✕ de la fila) y
   confirma. **Reset aeropuerto** borra los stands y los originales GRPlugin;
   **Eliminar aeropuerto** borra todos los datos del aeropuerto.

## Empaquetado y distribución (Fase 5)

La aplicación se empaqueta con `electron-builder` (configuración `build` de
`package.json`). El proceso principal, el renderer y todas las librerías
(Cheerio, pdfjs-dist, SheetJS, Leaflet…) van compilados por esbuild dentro de
`dist/`, por lo que las librerías están en `devDependencies` y el paquete final
solo contiene `dist/` (sin mapas de código) y `package.json` dentro de
`app.asar`. El icono (`build/icon.png`, 512×512) se usa para generar los iconos
de cada plataforma.

| Comando | Plataforma | Salida en `release/` |
| --- | --- | --- |
| `npm run empaquetar` | La actual | Carpeta ejecutable (`win-unpacked/`, `mac/`, `linux-unpacked/`) sin archivo final |
| `npm run dist` | La actual | Paquete de la plataforma actual (en Windows, el portable) |
| `npm run dist:win` | Windows | `StandDeck <versión> Portable.exe` (portable, x64) |
| `npm run dist:mac` | macOS | DMG y ZIP (x64 y arm64) |
| `npm run dist:linux` | Linux | AppImage y deb (x64) |

- Windows: solo se genera la **versión portable** (`build.win.target` =
  `portable`, x64), un único `.exe` sin instalación (ver «Versión portable
  (Fase 11)»).
- macOS: `hardenedRuntime` activado; sin certificados de firma, los paquetes
  salen sin firmar y sin notarizar (macOS pide abrirlos con clic derecho →
  Abrir).
- Linux: `category: Utility`, `maintainer` y `synopsis` definidos para el deb.
- Los paquetes no se firman: no hay certificado configurado. Para firmar en
  Windows/macOS hay que definir las variables de entorno de electron-builder
  (`CSC_LINK`, `CSC_KEY_PASSWORD`, etc.) o configurar la firma en el CI.
- macOS y Linux se compilan en su propio sistema operativo. El flujo de trabajo
  `.github/workflows/empaquetar.yml` (GitHub Actions) compila y sube los
  artefactos de las tres plataformas a mano (`workflow_dispatch`) o al publicar
  un tag `v*`. En los tags, el flujo comprueba que el tag coincide con `VERSION`
  (`v` + versión) y, si todo pasa, crea una Release de GitHub con nota generada
  automáticamente, el portable de Windows y los paquetes de macOS y Linux.
- Comprobado en Windows: `npm run empaquetar` y `npm run dist:win` terminan
  correctamente; el ejecutable empaquetado
  (`release/win-unpacked/StandDeck.exe`) arranca en modo diagnóstico,
  carga el AIP de ejemplo, exporta a la carpeta indicada y genera
  `LEMD-stands-*.txt` y `LEMD-stands-latest.txt`. El portable
  `StandDeck 0.2.0 Portable.exe`, copiado a una carpeta temporal y
  ejecutado en modo diagnóstico con `STANDDECK_DIAGNOSTICO_PORTABLE=1`, crea
  `Datos\standdeck\` junto al `.exe`, carga el AIP de ejemplo y
  exporta. macOS y Linux no se han podido compilar en este equipo (se compilan
  en CI o en su sistema).

### Versión portable (Fase 11)

- **Compilación**: `npm run dist:win` genera el único ejecutable de Windows,
  `StandDeck <versión> Portable.exe`. En `package.json`,
  `build.win.target` tiene solo el objetivo `portable` (x64) y
  `build.portable.artifactName` fija el nombre del archivo. No se genera
  instalador.
- **Sin instalación**: es un único `.exe`. Al abrirlo se descomprime en una
  carpeta temporal y arranca; no crea accesos directos ni entrada de
  desinstalación. El inicio tarda más porque se descomprime en cada arranque.
- **Datos junto al ejecutable**: cuando la aplicación se ejecuta como portable
  (`PORTABLE_EXECUTABLE_DIR`, que define el lanzador de electron-builder),
  `src/main/main.ts` crea la carpeta `Datos` junto al `.exe` y redirige
  `userData` a ella antes de arrancar. Todos los datos quedan en
  `Datos\standdeck\` (stands, AIP, originales, historial, logs,
  configuración y caché de Chromium). Para llevar la aplicación y sus datos a
  otro equipo, copia el `.exe` y la carpeta `Datos`. La ruta se calcula en
  `src/main/portable.ts` (`carpetaDatosPortable`).
- **Carpeta sin permisos de escritura**: si `Datos` no se puede crear, la
  aplicación muestra un aviso al arrancar y usa la carpeta normal del usuario
  (`%APPDATA%\StandDeck\standdeck`).
- **Otras plataformas**: macOS (DMG/ZIP con la `.app`) y Linux (AppImage/deb)
  siguen igual; sus datos van a la carpeta de usuario de cada sistema.
- **CI y Release**: el flujo de GitHub Actions sube el portable como artefacto
  de Windows (`release/*.exe`) y lo incluye en la Release del tag, junto con
  los paquetes de macOS y Linux. Los paquetes salen sin firmar.
- **Diagnóstico**: `STANDDECK_DIAGNOSTICO=1 STANDDECK_DIAGNOSTICO_PORTABLE=1` usa
  `Datos` junto al `.exe` portable en lugar de la carpeta temporal, para probar
  el portable sin abrir ventana.

### Versiones y publicación en GitHub (Fase 10)

El proceso paso a paso para compilar y publicar una versión nueva está en
[`COMPILAR_VERSION.md`](COMPILAR_VERSION.md), que incluye cómo se compila y
publica la versión portable de Windows.

- **Fuente única**: el archivo `VERSION` de la raíz contiene la versión
  (`X.Y.Z`, con sufijo opcional como `-beta.1`). Para cambiar la versión se
  edita solo ese archivo.
- **Sincronización**: `scripts/version.mjs` (`npm run sincronizar-version`)
  valida el formato y copia la versión a `package.json` y `package-lock.json`
  (cabecera y `packages[""]`). `npm run build` (y por tanto `npm start`,
  `npm run empaquetar` y `npm run dist*`, que compilan antes) lo ejecuta antes
  de compilar, así que los paquetes de electron-builder y la app usan
  siempre la misma versión.
- **Al compilar**: esbuild inyecta `__VERSION_APP__` (declarada en
  `src/types/globals.d.ts`) en el bundle del renderer, que la muestra en la
  cabecera (`#version-app`, `v0.2.0`) y en el registro inicial
  (`Iniciando aplicación (v0.2.0).`).
- **Publicar una versión en GitHub** (sin firma de código ni
  auto-actualización):
  1. Cambia `VERSION` (por ejemplo a `0.3.0`) y sube el cambio a la rama
     principal.
  2. Crea y publica el tag: `git tag v0.3.0 && git push origin v0.3.0`.
  3. El flujo `.github/workflows/empaquetar.yml` comprueba que el tag es
     `v` + `VERSION`, ejecuta typecheck y tests en las tres plataformas,
     empaqueta y crea la Release `v0.3.0` con el portable de Windows y los
     paquetes de macOS y Linux en la página de Releases del repositorio.
  Si el tag no coincide con `VERSION`, el flujo falla antes de empaquetar.
  Lanzado a mano (`workflow_dispatch`), solo sube los artefactos, sin Release.
- `npm test` no sincroniza `package.json`; si cambias `VERSION`, ejecuta antes
  `npm run build` o `npm run sincronizar-version` (el CI lo hace siempre).

### Limpieza de código (Fase 5)

Se eliminaron restos de fases anteriores que ya no se usaban:

- Carga de AIP de un solo documento por HTML o PDF (`cargarAipDesdeHtml`,
  `cargarAipDesdePdf`), sustituida por la carga de varios documentos.
- Lectura de la caché HTML (`cargarHTMLRaw`), sin uso.
- El envoltorio `parsearAIP` (se usa `parsearAIPDetallado`).
- `resolverWingspanAip` y `calcularWingspanFaa`, sustituidas por
  `calcularDimensionesFaa` y `redondearMetrosAlAlza`.
- Las constantes `GRPLUGIN_DEFAULTS` y `COLOR_SALIDA` y el tipo
  `CamposGrPluginValores` de `defaults.ts`.
- Reexportaciones sin uso: `copiarStandGRPlugin` en `fusion.ts`, y `VersionInfo`
  y `AvisoActualizacionAircraftDb` en `main/aircraft-db.ts`.

Los tests se ajustaron a la API vigente y siguen pasando (172 tests).

## Tests

`npm test` compila `src/**/*.test.ts` con esbuild y los ejecuta con `node --test`
(172 tests):

- `src/shared/coords.test.ts`: formatos AIP y GRPlugin, round-trips, entradas
  inválidas.
- `src/shared/fusion.test.ts`: precedencia AIP/GRPlugin, estrategias de fusión
  (con `reemplazar` conservando los datos y stands del AIP), medidas comunes
  (ancho, largo y alto, con prevalece el AIP si difieren), avisos e
  incongruencias.
- `src/shared/parser-grplugin.test.ts`: todas las líneas de la guía 3.6, COPY,
  GROUP, STANDLIST, STAND con COORD, errores y avisos con línea e ICAO, y los
  ficheros reales `GRPlugin/LECB` y `GRPlugin/LECM`.
- `src/shared/exportar-grplugin.test.ts`: exportación canónica, round-trip
  completo de un stand con todos los campos y de los stands reales de LEBL y
  LEMD, GROUP/STANDLIST, COORD, errores de exportación y exportación conjunta
  de varios aeropuertos (unión de GROUP sin duplicados, stands y STANDLIST
  agrupados por aeropuerto, lista vacía, aeropuerto repetido y stand de otro
  aeropuerto).
- `src/shared/edicion.test.ts`: migración desde el formato de la Fase 2,
  validación de la edición individual y catálogos de opciones circulares del
  editor (letras y prioridades con su leyenda).
- `src/shared/filtros.test.ts`: filtros por AIP (rampa, máx. aeronave, salida)
  y GRPlugin (Schengen, prioridad incluida 0, WTC y USE según las categorías que
  admite cada stand, CALLSIGN y NOTADEP por texto y combinaciones de todos).
- `src/shared/edicion-masiva.test.ts`: edición masiva (aplicar `USE=H` a 10 de
  12 stands, todos los campos comunes, vaciados, normalización de `USE`/`WTC`,
  validaciones y conflictos con mínimos existentes).
- `src/shared/diff-aip.test.ts`: revisión de cambios del AIP (campos, conflictos
  por edición del usuario, altas, bajas, omitidos, tolerancia de posición,
  resumen y aplicación parcial de la selección).
- `src/main/parser-aip.test.ts`: HTML de ejemplo, HTML reales `LEPA` (164
  stands) y `LEBB` PDC 2 (cabecera `COOR`), errores controlados y utilidades;
  `MAX ACFT` con metros, columna `REMARKS`, `USE` desde `HEL`/`GA`/`AVIACIÓN
  GENERAL`, envergadura desde `MAX SPAN`/`MAX DIM` y largo desde `MAX LEN` (sin
  confundirlo con la envergadura).
- `src/main/parser-aip-pdf.test.ts`: PDF reales `LEMD` PDC 1 (221 stands) y
  PDC 2 (192 stands), unión de ambas PDC (413 stands únicos), columnas
  desplazadas por página, notas al pie, observaciones en varias líneas, PDF sin
  tabla y PDF dañado.
- `src/main/portable.test.ts`: resolución de la carpeta de datos portable
  (`PORTABLE_EXECUTABLE_DIR` ausente, vacío o válido → carpeta `Datos` junto al
  ejecutable).
- `src/main/migracion-datos.test.ts`: migración de la carpeta antigua
  `parking-aip-grplugin` a `standdeck` y de los datos de `Parking AIP GRPlugin`
  a `StandDeck`, sin pisar datos nuevos ni fallar si no hay carpeta antigua.
- `src/shared/combinar-aip.test.ts`: unión de resultados de varios documentos,
  avisos con nombre de archivo y designadores duplicados entre documentos.
- `src/shared/urls-aip.test.ts`: separación de varias URL (líneas o espacios),
  sin duplicados, y validación http/https.
- `src/shared/capas-osm.test.ts`: catálogo de capas de aeropuerto de OSM,
  normalización, recuadro del aeropuerto, consulta Overpass y conversión de
  nodos, líneas, polígonos y relaciones con huecos.
- `src/shared/coherencia.test.ts`: detección del aeropuerto en títulos, cabeceras
  y nombres, y error si el documento es de otro aeropuerto.
- `src/shared/salud.test.ts`: errores que bloquean la exportación, avisos,
  avisos de `BLOCKS` no recíprocos, `LIMITS` contradictorios (envergadura en
  metros o código A–F y longitud) y `LIMITS` mutuos, resumen y orden de los
  problemas.
- `src/shared/aeropuertos.test.ts`: FIR de cada aeropuerto del catálogo y
  coherencia con los ficheros reales `GRPlugin/LECB` y `GRPlugin/LECM`.
- `src/shared/originales.test.ts`: diferencias por campo y fuente, restauración
  individual/en masa, designadores duplicados y stands mixtos.
- `src/shared/busqueda.test.ts`: filtros con comodines y alternativas para
  designador, CALLSIGN y NOTADEP (`*A` termina en A, `3*` empieza por 3, `3**`
  exige dos caracteres más, `T` contiene T y comas para alternativas).
- `src/shared/importacion.test.ts`: incongruencias entre AIP y GRPlugin
  (posición, incompatibilidades y medidas, con prevalece el AIP) y etiquetas de
  campos cambiados.
- `src/shared/tema-mapa.test.ts`: resolución del tema automático/manual,
  categorías, colores y leyenda solo con categorías visibles.
- `src/shared/grupos-indicativos.test.ts`: agrupación por indicativos
  `CALLSIGN` comunes, polígonos solo con los stands más cercanos del grupo,
  etiqueta en la esquina inferior derecha y colores estables al filtrar.
- `src/shared/aircraft-db.test.ts`: conversiones ft→m y lb→kg, parser tolerante
  de la FAA (cabeceras modernas y antiguas, sin/con winglets, columnas ausentes,
  filas vacías, duplicados, WTC y unidades), fecha «Last updated»,
  descubrimiento del enlace de descarga y comparación de versiones por fecha/ETag;
  `USE` desde observaciones, ancho, largo y alto en metros del AIP (con
  `MAX SPAN`/`MAX LEN`/`MAX HEIGHT`), medidas FAA con y sin winglets, combinación
  con prevalece el AIP al importar (valor mayor sin AIP) y avisos de diferencia,
  búsqueda por ICAO/nombre y
  preparación de stands para exportar con redondeo al alza (AIP, FAA, edición
  manual, GRPlugin y sin base), resumen de la base local (registros y fecha FAA),
  suplemento de helicópteros (67 códigos, medidas, WTC y fusión sin pisar la
  ACD), suplemento de aviones anfibios (`CL2T`, `CL4T`, medidas, WTC y fusión
  sin pisar la ACD), alias con guion (`EC-145`, `H-145`, `S-70`, `A-109`,
  archivo único (validación y migración de ajustes), integración FAA (altas
  automáticas, revisión de códigos existentes con datos distintos, bajas
  conservadas y aplicación o descarte de revisiones), y
  `AW-139`, `CL-215` → `CL2T`).

Fixtures en `tests/fixtures/`: `LEPA-pdc-1.html`, `LEBB-pdc-2.html`,
`aip-ejemplo.html`, `LEMD-pdc-1.pdf` y `LEMD-pdc-2.pdf` (documentos reales del
AIP de ENAIRE).

## Variables de entorno útiles

- `STANDDECK_DEVTOOLS=1 npm start`: abre las herramientas de desarrollo.
- `STANDDECK_DIAGNOSTICO=1 npx electron .`: ejecuta la app con ventana oculta,
  usa una carpeta de datos temporal, vuelca el estado de la interfaz y cierra.
  Opciones (solo en modo diagnóstico):
  - `STANDDECK_DIAGNOSTICO_USER_DATA=<carpeta>`: carpeta de datos a usar.
  - `STANDDECK_DIAGNOSTICO_PORTABLE=1`: usa la carpeta de datos portable (`Datos`
    junto al `.exe`; requiere `PORTABLE_EXECUTABLE_DIR`, que define el lanzador
    portable de Windows) en lugar de la carpeta temporal. Tiene prioridad
    `STANDDECK_DIAGNOSTICO_USER_DATA` si se indica.
  - `STANDDECK_DIAGNOSTICO_AEROPUERTO=LEPA`: aeropuerto seleccionado al inicio.
  - `STANDDECK_DIAGNOSTICO_AIP=<ruta.html|pdf>[;<ruta>...]`: simula «Cargar AIP (archivo)»;
    separa varias rutas con `;` para simular la carga de varios archivos.
  - `STANDDECK_DIAGNOSTICO_AIP_URL=<url>[ <url>...]`: simula «Cargar AIP (URL)»;
    separa varias URL con espacios (se pegan una por línea en el diálogo).
  - `STANDDECK_DIAGNOSTICO_GRPLUGIN=<ruta.txt>`: simula «Importar GRPlugin».
  - `STANDDECK_DIAGNOSTICO_ICAOS=LEPA,LEBB` y
    `STANDDECK_DIAGNOSTICO_ESTRATEGIA=fusionar`: selección del diálogo de importación.
  - `STANDDECK_DIAGNOSTICO_EDITAR_STAND=1`: abre el editor del stand de la fila 3,
    cambia varios campos y guarda.
  - `STANDDECK_DIAGNOSTICO_ELIMINAR_STAND=1`: pulsa Supr sobre una fila y confirma.
  - `STANDDECK_DIAGNOSTICO_MASIVO=lista|rectangulo|ambos`: selecciona 10 filas
    (con `Mayús` + clic) o arrastra un rectángulo sobre 10 marcadores, abre el
    panel, aplica `USE=H` y resume los `USE` guardados en `stands.json`.
  - `STANDDECK_DIAGNOSTICO_FILTROS=1`: aplica filtros de prioridad, WTC, USE,
    Schengen, CALLSIGN y NOTADEP, comprueba filas y marcadores visibles y pulsa
    «Limpiar».
  - `STANDDECK_DIAGNOSTICO_REVISION=aplicar|cancelar|marcar-todo`: si al cargar el
    AIP se abre el diálogo de revisión, aplica lo marcado por defecto, cancela
    (descarta) o marca todo y aplica.
  - `STANDDECK_DIAGNOSTICO_MEJORAS=1`: prueba selección de visibles, búsqueda,
    mapa temático, salud, editor de originales, historial/deshacer/restaurar
    versión, geometría con radio y polígono COORD (con ratón real) y deja el
    estado como estaba.
  - `STANDDECK_DIAGNOSTICO_EDITOR=1`: comprueba que la tabla está a la izquierda y
    que el divisor redimensiona tabla y mapa; prueba Deshacer y `Ctrl+Z` en el
    editor, guarda una edición, la deshace con `Ctrl+Z` y verifica que el
    movimiento «Deshecho» aparece en el historial.
  - `STANDDECK_DIAGNOSTICO_RECARGAR_URL=1`: tras cargar el AIP por URL comprueba la
    URL recordada y pulsa «Recargar AIP».
  - `STANDDECK_DIAGNOSTICO_SALUD_ERROR=1`: crea un error de salud temporal,
    comprueba que Exportar queda bloqueado y abre el panel de salud, y deshace el
    cambio al terminar.
  - `STANDDECK_DIAGNOSTICO_AIRCRAFT_DB=1`: espera la descarga inicial de la base
    FAA, resume la base local, prueba el pop-up (Más tarde, casilla de no volver
    a avisar, Actualizar ahora con progreso y toast, y error sin red), la barra
    de herramientas (estado tras actualizar y actualización forzada con su botón)
    y la posposición de versión.
  - `STANDDECK_DIAGNOSTICO_EXPORTAR=1`: pulsa «Exportar GRPlugin». En modo
    diagnóstico no se abre el diálogo de carpeta: si no hay carpeta configurada
    se usa `STANDDECK_DIAGNOSTICO_CARPETA_EXPORTACION` (que se guarda como
    configuración) o una carpeta temporal dentro de `userData`.
  - `STANDDECK_DIAGNOSTICO_EXPORTAR_VARIOS=LEPA,LEMD` y/o
    `STANDDECK_DIAGNOSTICO_EXPORTAR_FIRS=LECB`: abre «Exportar varios…», deja
    marcados solo los aeropuertos y FIR indicados (solo los que tienen datos),
    pulsa Aceptar y vuelca el resultado.
    `STANDDECK_DIAGNOSTICO_CARPETA_EXPORTACION` decide la carpeta (igual que en la
    exportación individual).
  - `STANDDECK_DIAGNOSTICO_COMPROBAR_AIP=1`: pulsa «Comprobar AIP de todos» y
    vuelca el diálogo con sus resultados; con
    `STANDDECK_DIAGNOSTICO_REVISAR_AIP=LEPA` pulsa además «Revisar» en ese
    aeropuerto (abre su revisión normal) y la descarta.
  - `STANDDECK_DIAGNOSTICO_RESET=1`: pulsa «Reset aeropuerto» y confirma.
  - `STANDDECK_DIAGNOSTICO_ELIMINAR_AEROPUERTO=1`: pulsa «Eliminar aeropuerto» y confirma.

## Estructura

```
src/
  main/
    main.ts             ventana Electron y modo diagnóstico
    ipc.ts              canales IPC
    preload.ts          API window.standdeck y alias window.api.aircraftDb
    persistencia.ts     carpetas, JSON atómico, configuración, caché, logs, reset y borrado
    configuracion.ts    configuración global y selección de la carpeta de exportación
    osm.ts              capas de aeropuerto de OpenStreetMap: consulta a Overpass API y caché
    portable.ts         carpeta de datos de la versión portable (PORTABLE_EXECUTABLE_DIR)
    aircraft-db.ts      base de aeronaves: descarga Excel, parser, archivo único, integración FAA con revisión, caché y versión
    diagnostico-aircraft-db.ts  diagnóstico de la base FAA y su pop-up de versión
    parser-aip.ts       parser del HTML del AIP (Cheerio)
    parser-aip-pdf.ts   parser de PDF del AIP (pdfjs-dist)
    carga-aip.ts        descarga/lectura, coherencia, parseo (varios archivos), primera carga y diff del AIP
    comprobacion-aip.ts comprobación de cambios del AIP de todos los aeropuertos (sin modificar datos)
    revision-aip.ts     revisión pendiente del AIP: aplicar o descartar la selección
    parser-grplugin.ts  parser de GRpluginStands.txt (guía 3.6)
    importar-grplugin.ts análisis GRPlugin y fusión con reintento/rollback
    exportar-grplugin.ts exportación de uno o varios aeropuertos a GRpluginStands.txt
    diagnostico.ts      ganchos del modo diagnóstico
    diagnostico-masiva.ts  diagnóstico de la edición masiva (lista y rectángulo)
    diagnostico-mejoras.ts diagnóstico de las mejoras (selección, historial, salud, geometría…)
  renderer/
    index.html
    app.ts              estado, carga, importación, edición, exportación, reset y eliminación
    editor.ts           diálogo de edición individual del stand, cambios frente a originales y leyenda
    buscador-aeronaves.ts  autocompletado de aeronaves (ICAO o nombre) para Máx. aeronave
    campos-opciones.ts  botones circulares con leyenda reutilizables (editor y edición masiva)
    masiva.ts           diálogo de edición masiva (campos comunes)
    revision.ts         diálogo de revisión de cambios del AIP (diff por campo)
    exportar-varios.ts  diálogo de exportación conjunta (FIR y aeropuertos)
    comprobacion-aip.ts diálogo de comprobación de cambios del AIP de todos los aeropuertos
    paneles.ts          diálogos de historial, salud y restauración de originales
    map.ts              mapa Leaflet, marcadores, popup, rectángulo de selección, tema y geometría (Leaflet-Geoman)
    list.ts             tabla, orden, selección múltiple y botones de editar/eliminar por fila
    log.ts              panel de registro
    modales.ts          diálogos de URL, importación GRPlugin y confirmación
    aircraft-db-update-popup.ts  pop-up de nueva versión de la base de aeronaves
    barra-aeronaves.ts  barra de herramientas: estado de la base FAA y actualización forzada
    toast.ts            avisos flotantes
    util.ts             utilidades (escape HTML, mensajes de error)
    env.d.ts            tipado de window.standdeck
    styles.css
  shared/
    types.ts            modelo Stand, StandAIP, StandGRPlugin y tipos IPC
    defaults.ts         valores por defecto de la guía y catálogos de letras
    coords.ts           coordenadas AIP/GRPlugin ↔ decimal
    coherencia.ts       aeropuerto del documento ↔ aeropuerto seleccionado
    combinar-aip.ts     unión de stands y avisos de varios documentos del AIP
    urls-aip.ts         separación y validación de las URL del AIP
    capas-osm.ts        capas de aeropuerto de OpenStreetMap (catálogo, consulta y geometrías)
    fusion.ts           creación y fusión de stands (reglas puras)
    grplugin.ts         migración de datos guardados y exportación GRPlugin
    edicion.ts          validación de la edición individual
    edicion-masiva.ts   aplicación y validación de cambios masivos (reglas puras)
    filtros.ts          filtros de la lista y del mapa (reglas puras)
    diff-aip.ts         cálculo del diff del AIP y aplicación de la selección
    salud.ts            errores y avisos antes de exportar (reglas puras)
    originales.ts       comparación y restauración de valores originales AIP/GRPlugin
    busqueda.ts         búsqueda rápida por designador
    tema-mapa.ts        tema del mapa y leyenda dinámica
    grupos-indicativos.ts  agrupación por CALLSIGN común, polígonos de stands cercanos y etiquetas
    aeropuertos.ts      catálogo de aeropuertos del selector con su FIR (LECB, LECM, GCCC)
    aircraft-db.ts      modelo de aeronaves, parser de filas, conversiones, versiones, archivo único, integración FAA con revisión, USE y medidas comunes AIP/GRPlugin (ancho, largo, alto) con redondeo al exportar
    aeronaves-especiales.ts  suplemento único: helicópteros (tabla FAA AC 150/5390-2D, H160, H175), Canadair CL2T/CL4T, designadores ICAO Doc 8643 que faltan y fusión con la base; destino de los datos aportados por usuarios
  types/
    pdfjs-dist-legacy.d.ts  tipos mínimos de pdfjs-dist
    globals.d.ts        declaración de __VERSION_APP__ inyectada al compilar
VERSION                 versión de la aplicación (única fuente; X.Y.Z o X.Y.Z-pre)
scripts/
  version.mjs           valida VERSION y sincroniza package.json y package-lock.json
  build.mjs             build con esbuild (main/preload CJS, renderer IIFE + CSS) e inyección de __VERSION_APP__
  test.mjs              compilación y ejecución de tests
build/icon.png          icono de la aplicación (512×512) para electron-builder
.github/workflows/empaquetar.yml  CI: portable de Windows, paquetes de macOS y Linux, y Release en tags v*
MANUAL.md               manual de funcionamiento para el usuario final
COMPILAR_VERSION.md     guía para compilar y publicar una nueva versión (y portabilidad)
datos/                  (ignorada por Git) datos incluidos en la app, como urls-aip.json con las URL PDC
tests/fixtures/         HTML y PDF reales del AIP usados por los tests
GRPlugin/               guía de GRPlugin y ficheros de ejemplo (LECB, LECM)
release/                salida de electron-builder (ignorada por git)
```

## Hoja de ruta

| Fase | Contenido | Estado |
| ---- | --------- | ------ |
| 1 | Scaffolding Electron + mapa + lista | Hecha |
| 2 | Parsers AIP (HTML y PDF) y GRPlugin, carga, importación con fusión, caché y eliminación | Hecha |
| 3 | Edición individual, persistencia y exportación GRPlugin (todas las líneas del apartado 3.6) | Hecha |
| 3.5 | Revisión de cambios al recargar el AIP (diff por campo, altas y bajas, selección de qué aplicar) | Hecha |
| 4 | Edición masiva con rectángulo (Leaflet-Geoman) y selección múltiple | Hecha |
| 4.5 | Seleccionar visibles, historial/deshacer, salud, URL recordada, restaurar originales, geometría en mapa, búsqueda y mapa temático | Hecha |
| 4.6 | Base de datos FAA Aircraft Characteristics: descarga, parser, almacenamiento local y aviso de versión | Hecha |
| 4.7 | Aeronave máxima del AIP, buscador FAA en la edición, USE desde HEL/GA, WINGSPAN en metros al exportar y leyenda de letras | Hecha |
| 4.8 | Barra de herramientas con estado de la base FAA y actualización forzada; mapa oscuro con menos contraste | Hecha |
| 4.9 | Editor individual y edición masiva con botones circulares seleccionables y leyenda bajo cada campo (USE, WTC, NOTWTC, ENGINETYPE, NOTENGINETYPE, CODE y PRIORITY) | Hecha |
| 4.10 | Medidas comunes AIP/GRPlugin de ancho, largo y alto: valor mayor, aviso de diferencias al importar y redondeo al alza al exportar | Hecha |
| 4.11 | Carpeta de exportación elegible y persistente (sin valor por defecto), subcarpeta por ICAO y barra de herramientas de configuración | Hecha |
| 5 | Empaquetado con electron-builder (Windows/macOS/Linux), limpieza de código inservible, README y manual de funcionamiento | Hecha |
| 6 | Rellenar `wtc` de los stands con la base FAA (ancho, largo y alto ya se rellenan desde el AIP y la base FAA) | Pendiente |
| 7 | Exportación conjunta: varios aeropuertos en un archivo único, seleccionando FIR y/o aeropuertos individuales | Hecha |
| 8 | Comprobación de cambios del AIP de todos los aeropuertos a la vez, sin modificar datos | Hecha |
| 9 | Salud ampliada: avisos de `BLOCKS` no recíprocos, `LIMITS` contradictorios y `LIMITS` mutuos (sin medir solapes) | Hecha |
| 10 | Versiones de aplicación con archivo `VERSION`, sincronización al compilar y publicación de Releases en GitHub al publicar un tag `v*` | Hecha |
| 11 | Versión portable de Windows: ejecutable único sin instalación con los datos en `Datos` junto al `.exe`, incluido en CI y en la Release | Hecha |
