# Manual de funcionamiento — StandDeck

Guía de uso de la aplicación para extraer los stands de estacionamiento del AIP
de ENAIRE, revisarlos y editarlos sobre un mapa y exportarlos en formato
GRPlugin (Ground Radar Plugin de EuroScope).

## 1. Qué hace la aplicación

- Carga cartas del AIP de ENAIRE en HTML o PDF, desde URL o desde archivo.
- Compara el AIP nuevo con el estado guardado y propone los cambios (revisión).
- Importa ficheros `GRpluginStands.txt` y fusiona sus datos con los del AIP.
- Muestra los stands en una tabla y en un mapa, con filtros, búsqueda y temas de
  color.
- Permite editar un stand, editar muchos a la vez y editar la geometría en el
  mapa.
- Comprueba la salud de los datos antes de exportar.
- Guarda historial de cambios (deshacer y restaurar versiones).
- Exporta el resultado a un fichero GRPlugin, en una carpeta elegida por ti y
  con una subcarpeta por aeropuerto.
- Exporta varios aeropuertos en un único fichero GRPlugin, eligiendo FIR y/o
  aeropuertos individuales.
- Comprueba si el AIP ha cambiado en todos los aeropuertos a la vez, sin
  modificar tus datos.
- Incluye una versión portable de Windows que no necesita instalación y que
  guarda sus datos en la carpeta `Datos` junto al ejecutable.
- Descarga y mantiene al día la base de características de aeronaves de la FAA
  (FAA Aircraft Characteristics Database), que se usa para calcular las medidas
  de ancho, largo y alto. La app añade además un suplemento de helicópteros (la
  base de la FAA solo trae aviones): la tabla de la FAA AC 150/5390-2D y los
  modelos H160 y H175.

La aplicación no tiene servidor propio ni telemetría. Solo se conecta a
internet para cargar el AIP desde URL, descargar las teselas de OpenStreetMap,
consultar Overpass API si se activan las capas de aeropuerto de OpenStreetMap y
consultar la base de la FAA.

## 2. Instalación

### Windows

La versión de Windows es **portable**: un único archivo
`StandDeck <versión> Portable.exe` que no necesita instalación.

1. Copia el `.exe` (de la carpeta `release/` o de la Release de GitHub) a una
   carpeta con permisos de escritura, por ejemplo Mis documentos o una memoria
   USB.
2. Ábrelo. En el primer arranque se crea la carpeta `Datos` junto al ejecutable.
   Ahí guarda todos los datos (`Datos\standdeck\`), la caché, los
   registros y la configuración. Si mueves el `.exe` a otro equipo, copia
   también la carpeta `Datos` para llevar tus datos.
3. La carpeta donde esté el `.exe` debe permitir escritura. Si `Datos` no se
   puede crear, la aplicación avisa al arrancar y usa la carpeta normal del
   usuario (`%APPDATA%`).
4. Al no estar firmado, SmartScreen puede avisar la primera vez: pulsa **Más
   información** y **Ejecutar de todas formas**. El arranque tarda algo más
   porque se descomprime en una carpeta temporal en cada inicio.

### macOS

1. Abre el `.dmg` y arrastra la aplicación a **Aplicaciones**, o descomprime el
   `.zip`.
2. Los paquetes no están firmados ni notarizados. Si macOS bloquea la apertura,
   haz clic derecho en la aplicación → **Abrir**, o autorízala en **Ajustes del
   sistema → Privacidad y seguridad**.

### Linux

- **AppImage**: dale permiso de ejecución (`chmod +x StandDeck*.AppImage`) y
  ejecútalo.
- **deb**: instálalo con `sudo apt install ./standdeck_<versión>_amd64.deb`
  o con `sudo dpkg -i` (instala antes las dependencias que falten).

### Desde el código (desarrollo)

```bash
npm install
npm start          # compila y abre la aplicación
npm run build      # compila a dist/
npm test           # ejecuta los tests
npm run typecheck  # comprobación de tipos
npm run empaquetar # carpeta ejecutable en release/ (sin archivo final)
npm run dist       # paquete de la plataforma actual (en Windows, el portable)
npm run dist:win   # ejecutable portable de Windows
npm run dist:mac   # DMG y ZIP de macOS (x64 y arm64; requiere macOS)
npm run dist:linux # AppImage y deb de Linux (requiere Linux)
```

Los paquetes se generan en `release/`. El empaquetado de macOS y Linux se
hace en su propio sistema o con el flujo de trabajo de GitHub Actions incluido
(`.github/workflows/empaquetar.yml`).

### Versiones y publicación (GitHub)

El proceso completo, paso a paso, está en [`COMPILAR_VERSION.md`](COMPILAR_VERSION.md).

- La versión de la aplicación está en el archivo `VERSION` de la raíz (formato
  `X.Y.Z`, por ejemplo `0.3.0`, o con sufijo como `0.3.0-beta.1`). Para cambiarla
  edita ese archivo y ejecuta `npm run build` o `npm start`: la versión se copia
  a `package.json`/`package-lock.json` y se muestra en la cabecera
  (`v0.2.0`) y en el registro inicial.
- `npm run sincronizar-version` copia `VERSION` a `package.json` y
  `package-lock.json` sin compilar.
- Para publicar una versión en GitHub: sube el cambio de `VERSION` a la rama
  principal y publica el tag `git tag v0.3.0 && git push origin v0.3.0` (el tag
  debe ser `v` + `VERSION`). GitHub Actions prueba y empaqueta Windows, macOS y
  Linux, y crea la Release con el ejecutable portable de Windows y los paquetes
  de macOS y Linux. Si el tag no coincide con `VERSION`, el flujo falla. Los
  paquetes no se firman y la app no se actualiza sola.

## 3. La pantalla principal

De arriba abajo:

- **Cabecera**: nombre de la aplicación con su **versión** (`v0.2.0`), selector
  de aeropuerto (solo aparecen los aeropuertos que existen, ordenados por
  nombre), botones **Añadir aeropuerto…** y **Editar aeropuerto…**, insignia de
  sus datos (número de stands guardados, o «Sin datos») y **barra de acciones**.
- **Añadir aeropuerto…**: crea un aeropuerto a mano con su ICAO (4 letras),
  nombre y FIR opcionales. **Editar aeropuerto…** cambia el nombre visible y el
  FIR (se escribe a mano; las sugerencias incluyen las FIR conocidas y las que
  ya usan otros aeropuertos). **Eliminar aeropuerto** borra el aeropuerto del
  listado y todos sus datos. Un aeropuerto también se crea al cargar su AIP o al
  importar un GRPlugin que lo incluya.
- **Barra de acciones**:
  - **Cargar AIP (URL)** y **Cargar AIP (archivo)**: cargan una o varias cartas.
  - **Recargar AIP**: vuelve a cargar las últimas URL usadas en ese aeropuerto
    o, si no hay, las cartas PDC de ENAIRE incluidas en la aplicación.
  - **Importar GRPlugin (.txt)**: importa un fichero de stands de GRPlugin.
  - **Exportar GRPlugin**: exporta los stands del aeropuerto.
  - **Exportar varios…**: genera un archivo único con los aeropuertos y/o FIR
    que elijas.
  - **Comprobar AIP de todos**: revisa si el AIP ha cambiado en todos los
    aeropuertos con URL recordada o del catálogo, sin modificar datos.
  - **Salud**: errores y avisos de los datos.
  - **Modo edición masiva**: activa el rectángulo de selección en el mapa.
  - **Restaurar originales**: devuelve los valores originales del AIP o
    GRPlugin a los stands visibles.
  - **Abrir carpeta de datos**: abre la carpeta de datos del aeropuerto (o la
    raíz si aún no tiene datos).
  - **Historial** y **Deshacer**.
  - **Reset aeropuerto** y **Eliminar aeropuerto**.
  - **Centrar mapa**.
- **Barra de herramientas**: muestra la **carpeta de exportación** elegida
  (con el botón **Elegir carpeta…** / **Cambiar carpeta…**) y el estado de la
  **base de aeronaves FAA** (fecha, número de aeronaves, insignia y botón
  **Actualizar base de aeronaves**).
- **Panel izquierdo**: filtros, buscador de designador, botones de selección y
  la tabla de stands.
- **Panel derecho**: mapa de Leaflet con los marcadores de los stands.
- **Panel inferior**: registro de operaciones (se puede plegar).
- El divisor entre la tabla y el mapa se puede arrastrar para cambiar el ancho
  de ambos.

## 4. Flujo de trabajo recomendado

1. Elige el aeropuerto en el selector. Si aún no existe, pulsa **Añadir
   aeropuerto…** o escribe su ICAO en el diálogo de **Cargar AIP**: al cargarlo
   se crea el aeropuerto.
2. Carga su AIP (URL o archivo). En la primera carga se abre el **Resumen de
   la importación** para revisar y editar los stands antes de importarlos.
3. Importa `GRpluginStands.txt` si ya tienes datos de GRPlugin para ese
   aeropuerto y elige la estrategia de fusión.
4. Revisa la tabla y el mapa; usa filtros y el buscador para encontrar stands.
5. Edita lo que haga falta (individual, en masa, geometría o restaurando
   originales).
6. Pulsa **Salud** para revisar errores y avisos.
7. Si quieres revisar varios aeropuertos a la vez, pulsa **Comprobar AIP de
   todos** y usa **Revisar** en los que tengan cambios.
8. Pulsa **Exportar GRPlugin**. La primera vez te pedirá la carpeta de
   exportación; después se guarda en `{carpeta}/{ICAO}/`. Para varios
   aeropuertos en un solo archivo, usa **Exportar varios…**.
9. Copia el fichero o ficheros generados a la carpeta de GRPlugin de EuroScope.

## 5. Cargar el AIP

### Desde URL

1. Pulsa **Cargar AIP (URL)**.
2. Escribe el ICAO del aeropuerto destino (viene relleno con el aeropuerto
   seleccionado; si no existe, se crea al cargar el AIP).
3. Pega una o varias URL (una por línea). Solo se admiten `http://` y
   `https://`.
4. Si ya hay URL recordadas para el aeropuerto, el diálogo se abre con ellas.
   Si no las hay, se rellenan las URL de las cartas PDC publicadas por ENAIRE
   para los aeropuertos del catálogo (LEMD, LEVC y LEBB tienen PDC 1 y PDC 2;
   el resto tiene PDC 1). Puedes editar las URL antes de cargar.
5. Pulsa **Cargar**. Cada descarga tiene un máximo de 30 s y 25 MB.

### Desde archivo

1. Pulsa **Cargar AIP (archivo)**.
2. Escribe el ICAO del aeropuerto destino (si no existe, se crea al cargar el
   AIP) y pulsa **Elegir archivos…**.
3. Selecciona uno o varios archivos HTML o PDF. El tipo se reconoce por el
   contenido, no por la extensión.
4. Se pueden seleccionar a la vez, por ejemplo, las dos cartas PDC de LEMD.

En ambos casos:

- Si el documento no corresponde al aeropuerto seleccionado, o no se puede
  parsear, se muestra un error y **no se guarda nada**.
- Si se cargan varios documentos, sus stands se unen sin duplicar designadores
  y los avisos indican el archivo al que pertenecen.
- Las filas incompletas, con coordenadas inválidas, sin designador o duplicadas
  se avisan y se ignoran sin romper la carga.
- En las observaciones `INCOMP.` solo se importan los **designadores de stands
  que se pueden leer**. Las notas de medidas (`MAX SPAN`, `MAX DIM`…) se
  ignoran. Las **incompatibilidades condicionales** que no se pueden escribir
  como lista de stands (por ejemplo «entrada si PRKG 4 está ocupado» o «con
  operaciones simultáneas en H2, salvo Bell 212 y EC-225») se **omiten** y se
  avisan como **no legibles o descifrables**, con el stand y el texto. El resto
  de datos del stand sí se importa.

### Primera carga

Si el aeropuerto no tiene `stands.json`, no se guarda directamente: se abre el
**Resumen de la importación** con todos los stands como altas. Cada fila permite
editar la rampa, el máx. aeronave (solo código ICAO o medida en metros), la
salida, las incompatibilidades y las coordenadas, y desmarcar los stands que no
quieras importar. Al pulsar **Importar seleccionados** se crean los stands con
los datos editados y los valores por defecto de GRPlugin, y se guardan
`stands.json` y `aip-original.json`. **Cancelar** (o Esc) no importa nada.

El parser deduce además:

- `USE` a partir de las observaciones (`HEL`/helicóptero → `H`, `GA`/aviación
  general → `P`, militar → `M`, helicóptero militar → `I`, carga → `C`,
  negocios → `B`, aerolíneas → `A`, cisternas → `T`).
- Ancho, largo y alto (`WINGSPAN`, `LENGTH`, `HEIGHT`) a partir de los metros
  explícitos del AIP o, si no los hay, de la base FAA para los códigos de
  `MAX ACFT`.
- En `MAX ACFT` solo se admite un código ICAO o una medida en metros. Se quitan
  las notas entre paréntesis y, si hay dos aeronaves (`B744/A346`), se elige la
  de mayor tamaño según la base FAA; el resto de textos se omiten. Los ajustes
  se avisan en el registro, en el resumen de la importación y en el log de
  parseo.

### Recarga y revisión de cambios

Si el aeropuerto ya tiene `stands.json`, una carga nueva **nunca sobrescribe
nada directamente**:

- Se calcula una revisión con los **campos modificados** (rampa, máx. aeronave,
  salida, incompatibilidades y posición), los **stands nuevos**, los stands que
  **desaparecen del AIP** y los stands **omitidos** (eliminados por ti que
  siguen en el AIP: no se vuelven a añadir).
- Si el AIP trae **incompatibilidades condicionales no descifrables**, se
  omiten y el diálogo las muestra como «no legible o descifrable», con el stand
  y el texto original. Solo se importan los designadores que sí se pueden leer.
- Los **ajustes de MAX ACFT** (valores omitidos o elección de la aeronave mayor)
  se listan en el diálogo y se resumen en la cabecera.
- Los **stands nuevos** aparecen en una tabla editable: puedes cambiar rampa,
  máx. aeronave, salida, incompatibilidades y coordenadas antes de importarlos.
- Se abre el diálogo de revisión. Cada fila muestra el valor actual de la app y
  el valor del AIP nuevo, con etiquetas «App» y «AIP». El valor AIP nuevo es
  editable (rampa, máx. aeronave, salida, incompatibilidades, lat y lon) antes
  de aplicar; si lo cambias, se guarda el valor editado.
- Si un campo lo habías editado tú, aparece como **conflicto**: la casilla llega
  desmarcada para no pisar tu edición. Si el stand solo venía de GRPlugin no es
  un conflicto: el AIP prevalece y los cambios llegan marcados.
- Los campos GRPlugin (USE, WTC, PRIORITY, BLOCKS…) no se comparan ni se
  tocan. Las medidas comunes de ancho, largo y alto sí se actualizan con el
  valor del AIP y un aviso si difieren.
- Las **incongruencias** con el GRPlugin guardado (posición, incompatibilidades,
  medidas y stands que solo existen en GRPlugin) se listan en el diálogo. Al
  aplicar prevalece el AIP; los stands que solo existen en GRPlugin se conservan.
- Marca o desmarca los cambios, usa **Marcar todo** / **Desmarcar todo** y
  pulsa **Aplicar seleccionados**. **Cancelar** (o Esc) descarta la revisión.
- Si no hay cambios, se actualiza `aip-original.json` y se avisa.

La revisión aplicada queda anotada en `logs/cambios.log`. **Recargar AIP**
vuelve a cargar las últimas URL válidas guardadas para el aeropuerto.

## 6. Importar GRPlugin

1. Pulsa **Importar GRPlugin (.txt)** y elige un fichero `GRpluginStands.txt`.
2. La aplicación lo analiza y muestra los aeropuertos que contiene, con el
   número de bloques de cada uno.
3. Marca los aeropuertos que quieras importar y elige la estrategia:
   - **Fusionar**: actualiza los stands existentes y añade los nuevos.
   - **Reemplazar**: sustituye los datos GRPlugin de los stands por los del
     fichero y añade los nuevos. Conserva los stands y datos del AIP.
   - **Solo añadir nuevos**: añade los que no existían y no toca los demás.
4. El diálogo muestra el **listado de cambios** por stand (nuevos,
   actualizados con sus campos, ignorados y eliminados) y las **incongruencias**
   con el AIP guardado, si las hay. Al importar prevalece siempre el AIP.
5. Pulsa **Importar**. Si hay errores o avisos, se listan con su línea e ICAO.

Detalles importantes:

- Los campos ausentes en el bloque no sobrescriben los valores existentes.
- `BLOCKS` sin umbral se guardan como **Incompatibilidades**. `BLOCKS` con
  umbral y `LIMITS` se guardan aparte, en sus listas del editor. Si el AIP tiene
  incompatibilidades, prevalecen las del AIP.
- `GROUP` y `STANDLIST` se guardan por aeropuerto y se vuelven a escribir al
  exportar.
- Al importar sobre datos existentes se comparan `WINGSPAN`, `LENGTH` y
  `HEIGHT`: si las dos fuentes tienen valor y difieren, **prevalece el AIP** y
  se avisa como incongruencia en el diálogo, en el registro, en un aviso
  flotante y en el log.
- Si la importación falla a mitad, se revierte lo ya escrito.

## 7. Consultar, filtrar y buscar

- **Filtros de la cabecera de la lista**: designador (buscador de la cabecera),
  rampa, máx. aeronave, salida, Schengen, admite WTC, admite USE, prioridad
  exacta, CALLSIGN y NOTADEP. Afectan a la vez a la tabla y al mapa.
  **Limpiar** los quita todos.
- **Designador, CALLSIGN y NOTADEP con comodines**: sin `*` buscan los que
  contienen el texto (por ejemplo `T`). Con `*` el patrón cubre el valor
  completo: `*A` muestra los terminados en A, `3*` los que empiezan por 3
  (3x–3xx) y cada `*` extra exige un carácter más, así que `3**` muestra solo
  los `3xx`. Las comas separan alternativas (por ejemplo `AEA,VLG`). En
  CALLSIGN y NOTADEP el patrón se compara con cada elemento de la lista.
- **Buscador de designador**: es un filtro más; `Enter` selecciona y centra el
  primer stand visible y `Ctrl/Cmd+F` enfoca el filtro.
- **Mapa temático**: el selector de la leyenda permite «Según filtro activo» o
  un tema explícito (salida, Schengen, prioridad, WTC, USE). Los marcadores se
  colorean por ese campo y la leyenda solo muestra las categorías visibles.
- **Tipo de mapa**: el selector de la leyenda cambia el mapa base entre
  **OpenStreetMap** (por defecto), **Google Maps** y **Satélite**. La elección
  se guarda y se recupera al volver a abrir la aplicación. El filtro oscuro de
  las teselas solo se aplica con OpenStreetMap; Google Maps y Satélite se ven
  con sus colores originales.
- **Capas de aeropuerto de OpenStreetMap**: cuando el mapa base es
  **OpenStreetMap** aparece el selector **Capas OSM** junto a los selectores de
  la leyenda. Al abrirlo se pueden marcar varias capas: Puestos de
  estacionamiento (`parking_position`), Plataformas, Calles de rodaje, Pistas,
  Terminales, Puertas de embarque, Pasarelas, Hangares, Torre de control y
  Puntos de espera. Las capas marcadas se dibujan sobre el mapa y se recuerdan
  al volver a abrir la aplicación (`capasOsm` en `data/configuracion.json`).
  Solo se muestran con OpenStreetMap. Los datos se piden a Overpass API para la
  zona del aeropuerto y son de OpenStreetMap (ODbL).
- **Selección**: clic normal selecciona uno; `Ctrl/Cmd` + clic añade o quita;
  `Mayús` + clic en la lista selecciona el rango y `Mayús` + clic en el mapa
  añade el marcador a la selección. La selección se sincroniza entre lista y
  mapa. **Seleccionar visibles** marca todos los stands filtrados. Con el botón
  derecho sobre un stand seleccionado (en el mapa o en la lista) se abre
  **Editar seleccionados** para abrir la edición masiva; si el stand pulsado no
  estaba seleccionado, se selecciona solo.
- En el mapa, el popup de un marcador permite **Editar stand**, **Eliminar
  stand** y **Geometría**.

## 8. Editar

### Editar un stand

Pulsa ✎ en la fila, haz doble clic en la fila o en el marcador, o usa **Editar
stand** en el popup. Se abre el editor con todos los campos:

- **AIP y posición**: designador, rampa, máx. aeronave, salida, radio, latitud
  y longitud, e incompatibilidades.
- **GRPlugin**: `USE`, `WTC`, `NOTWTC`, `ENGINETYPE`, `NOTENGINETYPE`,
  `PRIORITY`, `CODE` mínimo y máximo, Schengen, `HEADING`, `MANUAL`, `AREA`,
  `ATYP`, `NOTATYP`, `WINGSPAN`/`LENGTH`/`HEIGHT`/`MTOW` mínimos y máximos,
  `CALLSIGN`, `NOTCALLSIGN`, `ADEP`, `NOTADEP`, `VIA`, `NOTVIA`, `REMARKS`,
  `NOTREMARKS`, filas de `BLOCKS` con umbral, `LIMITS` y vértices `COORD`.

Los campos de opciones (`USE`, `WTC`, `NOTWTC`, `ENGINETYPE`, `NOTENGINETYPE`,
`CODE` y `PRIORITY`) se editan con **botones circulares**. Debajo de cada uno
aparece su leyenda con el significado de cada letra o valor. `USE`, `WTC` y los
motores admiten varias letras; `PRIORITY` y `CODE` admiten una sola opción.

El campo **Máx. aeronave** acepta texto libre y tiene **buscador de aeronaves**:
al enfocarlo o escribir muestra sugerencias de la base FAA por código ICAO,
fabricante o modelo (por ejemplo `A320`, `Airbus`, `737`). Se navega con
flechas, `Enter` elige y `Esc` cierra; el texto libre nunca se bloquea.

**Deshacer** (o `Ctrl/Cmd+Z` dentro del editor) revierte el último cambio del
formulario. **Guardar cambios** valida los valores y escribe `stands.json` al
momento; si falla la escritura, no se cambia nada. **Restaurar** (en la sección
de originales) devuelve un campo o todos los de una fuente (AIP o GRPlugin) a su
valor original.

### Geometría en el mapa

Selecciona un único stand y pulsa **Geometría** (o «Geometría» en su popup):

- Arrastra el marcador central para mover el stand.
- Arrastra el tirador del este o escribe el **Radio** para cambiar el área
  circular.
- Pulsa **Dibujar COORD** para trazar un polígono (clic en los vértices y clic
  en el primero o doble clic para cerrar), edita sus vértices y usa **Usar
  círculo** para volver al área circular.
- **Aplicar geometría** valida y guarda con historial. **Cancelar** o salir del
  modo descarta los cambios.

### Eliminar un stand

Pulsa ✕ en la fila, **Eliminar stand** en el popup, o selecciona una fila y
pulsa `Supr`. Se pide confirmación (más fuerte si el stand viene del AIP) y se
guarda `stands.json`.

## 9. Edición masiva

1. Pulsa **Modo edición masiva** y dibuja un rectángulo sobre el mapa: puedes
   arrastrar con el botón izquierdo o hacer clic en una esquina y clic en la
   opuesta. También puedes seleccionar filas con `Ctrl/Cmd` + clic o `Mayús` +
   clic, o marcadores del mapa con `Mayús` + clic, y pulsar **Editar selección
   (N)**. Con el botón derecho sobre un stand seleccionado (mapa o lista) se
   abre **Editar stand(s) seleccionados**, que abre este mismo panel.
2. Se abre el panel de **campos comunes**: `USE`, `WTC`, `PRIORITY`, `CALLSIGN`,
   Schengen, `NOTADEP`, `WINGSPAN máximo`, `LENGTH máximo`, `Radio`, `Salida` y
   `Máx. aeronave`.
3. Marca la casilla de cada campo que quieras aplicar. Solo se aplican los
   campos marcados; los demás se conservan. Los círculos de `USE`, `WTC` y
   `PRIORITY` se habilitan al marcar su casilla.
4. Pulsa **Aplicar a N stands seleccionados**. Si hay errores, se listan y no
   se guarda nada.

No se pueden editar en masa el designador, la latitud, la longitud, las
incompatibilidades ni el resto de campos que no están en el panel. La selección
y el modo masivo se mantienen tras aplicar.

## 10. Historial, salud, restaurar y borrar

- **Historial (N)**: lista las copias automáticas guardadas antes de cada
  cambio (fecha y motivo; máximo 20). **Restaurar** una copia consume esa copia
  y antes respalda el estado actual. El diálogo muestra también los
  **movimientos** (guardados, deshechos y restauraciones; máximo 200).
- **Deshacer** (o `Ctrl/Cmd+Z` fuera de los diálogos y de los campos de texto):
  restaura la copia más reciente. Se puede pulsar varias veces para retroceder
  en la historia.
- **Salud**: muestra errores y avisos. Los **errores** (por ejemplo, rangos
  mínimos/máximos incoherentes, `PRIORITY` fuera de rango, coordenadas o radio
  inválidos, `BLOCKS`/`LIMITS` incoherentes, designador duplicado) **bloquean la
  exportación**. Los **avisos** (referencias a stands inexistentes, conflictos
  de listas, posiciones duplicadas…) se muestran para que los revises. Cada
  problema tiene un botón **Editar stand**. También se avisa, sin bloquear la
  exportación, de los `BLOCKS` no recíprocos (un stand bloquea a otro y el otro
  no lo bloquea a él), de los `LIMITS` contradictorios (limitan la envergadura
  o la longitud por debajo del mínimo que admite el otro stand) y de los
  `LIMITS` mutuos (dos stands se limitan entre sí). La aplicación no mide
  solapes entre stands.
- **Restaurar originales**: en la barra superior, restaura en masa los stands
  visibles los campos originales del AIP o de GRPlugin que elijas. En stands
  mixtos, la posición y las incompatibilidades se restauran solo desde el AIP.
- **Reset aeropuerto**: borra `stands.json`, los originales de GRPlugin y el
  historial. Conserva `aip-original.json`, la caché del AIP, las URL recordadas
  y las exportaciones.
- **Eliminar aeropuerto**: borra todos los datos del aeropuerto (incluida su
  caché del AIP). El registro de log se conserva. Las exportaciones guardadas
  en tu carpeta de exportación no se tocan.

## 11. Base de datos de aeronaves (FAA)

- Al arrancar, si no hay base local, la app la descarga y la guarda en silencio.
- Si ya hay base local, comprueba si la FAA ha publicado una versión nueva. Si
  la hay, muestra un aviso con la fecha local y la remota:
  - **Actualizar ahora**: descarga, analiza y sustituye la base local.
  - **Más tarde**: no vuelve a preguntar en esta sesión.
  - **No volver a avisar hasta la próxima versión**: guarda la versión
    pospuesta.
- Sin conexión la aplicación arranca igualmente y lo anota en
  `logs/aircraft-db.log`.
- En la barra de herramientas puedes forzar la descarga con **Actualizar base
  de aeronaves** (o **Descargar base de aeronaves** si no hay base local).
- La base se usa para el buscador de **Máx. aeronave** y para calcular
  `WINGSPAN`, `LENGTH` y `HEIGHT` cuando el AIP no da metros explícitos.
- La base de la FAA no incluye helicópteros. La app añade un suplemento de 67
  códigos ICAO: 64 modelos de la tabla «Helicopter Data» de la FAA AC
  150/5390-2D (diámetro del rotor, largo, alto, MTOW y WTC), los modernos H160
  y H175 (EC75) y el Westland WG30 (WG30: rotor 13,31 m, largo 15,91 m, alto
  4,74 m, MTOW 5.818 kg). Se fusiona al cargar la base local y después de cada
  actualización de la FAA, sin pisar los datos de la FAA; las bases locales
  antiguas también reciben los helicópteros sin volver a descargar.
- En `MAX ACFT` solo se importa un código ICAO o una medida en metros. Se
  aceptan códigos con guion y alias habituales (`EC-145`, `H145` o `UH-72` →
  `EC45`; `S-70` o `UH-60` → `H60`; `A-109` o `AW109` → `A109`; `AW139` →
  `A139`; `AW101` o `EH101` → `EH10`). Si el AIP da dos aeronaves, se elige la
  de mayor tamaño según la base; el resto de textos se omite con aviso.
- Rellenar automáticamente el `WTC` de los stands con esta base está previsto
  para una fase posterior; mientras tanto se puede editar a mano.

## 12. Exportar a GRPlugin

### Elegir la carpeta de exportación

No hay carpeta por defecto. La primera vez que pulsas **Exportar GRPlugin**, la
app abre el selector nativo de carpetas. La carpeta que elijas se guarda en
`data/configuracion.json` y se usa en adelante. Si cancelas el selector, no se
exporta nada.

Puedes ver y cambiar la carpeta en cualquier momento en la **barra de
herramientas**:

- Muestra la ruta actual, o «Sin carpeta seleccionada».
- **Elegir carpeta…** / **Cambiar carpeta…** abre el selector. El cambio se
  guarda al momento.

### Qué se genera

Cada exportación crea (o reutiliza) la subcarpeta `{ICAO}` dentro de la carpeta
elegida y escribe dos ficheros:

```
{carpetaElegida}/{ICAO}/{ICAO}-stands-YYYYMMDD-HHmmss.txt
{carpetaElegida}/{ICAO}/{ICAO}-stands-latest.txt
```

El fichero contiene:

- Una cabecera en comentarios.
- Las líneas `GROUP` guardadas, si las hay.
- Un bloque por stand, en el orden de la lista actual.
- Las líneas `STANDLIST` del aeropuerto al final.

Reglas de exportación:

- Antes de exportar se ejecuta la comprobación de **Salud**. Si hay errores, la
  exportación se detiene y se abre el panel de salud.
- `WINGSPAN`, `LENGTH` y `HEIGHT` se escriben en metros con el **valor mayor**
  entre el campo GRPlugin y lo que aporta el AIP (metros explícitos o tabla
  FAA), **redondeados al alza a metros enteros**. Los mínimos no se redondean.
- Se omiten las líneas con valores por defecto (`USE`/`WTC` vacíos,
  `PRIORITY:0`, sin rangos, etc.).
- Las incompatibilidades se exportan como `BLOCKS:Stands` y los bloqueos con
  umbral como `BLOCKS:Stands:EnvergaduraOCódigo[:Longitud]`.
- Las coordenadas se escriben con 3 decimales en los segundos y el radio como
  entero.
- Un `BLOCKS` con umbral sin envergadura o código es un error de exportación.

### Exportar varios aeropuertos en un archivo único

1. Pulsa **Exportar varios…** en la barra de acciones.
2. Marca una o varias **FIR** (`LECB` Barcelona, `LECM` Madrid, `GCCC` Canarias)
   y/o **aeropuertos** individuales. Marcar una FIR marca todos sus aeropuertos
   con datos; también puedes marcar un aeropuerto suelto. Los aeropuertos sin
   datos aparecen deshabilitados. El resumen indica cuántos aeropuertos y stands
   se exportarán.
3. Pulsa **Aceptar**. Si no hay carpeta de exportación configurada, se pide con
   el selector nativo. Se escriben dos archivos en la **raíz** de la carpeta de
   exportación (no en subcarpetas por ICAO):

   ```
   {carpetaElegida}/GRpluginStands-YYYYMMDD-HHmmss.txt
   {carpetaElegida}/GRpluginStands-latest.txt
   ```

4. El archivo lleva una cabecera con los aeropuertos incluidos, los `GROUP` de
   todos los aeropuertos unidos sin duplicar, y los stands de cada aeropuerto
   seguidos de sus `STANDLIST`.
5. Si algún aeropuerto elegido tiene errores de salud, no se escribe nada y el
   mensaje indica el aeropuerto afectado. Los aeropuertos sin stands o
   repetidos tampoco se pueden exportar.

### Comprobar cambios del AIP de todos los aeropuertos

1. Pulsa **Comprobar AIP de todos** en la barra de acciones.
2. La app descarga el AIP de cada aeropuerto que tiene stands guardados y URL
   recordada o del catálogo (sus cartas PDC incluidas en la aplicación), lo
   compara con lo guardado y **no modifica nada**.
3. El resultado muestra cada aeropuerto como **Con cambios** (con el recuento de
   campos, altas y bajas), **Sin cambios**, **Sin URL** (solo en aeropuertos
   importados sin URL recordada; carga su AIP desde URL una vez para recordarla),
   **Sin datos** o **Error**, con el detalle. Si el AIP tiene incompatibilidades
   condicionales no descifrables, el detalle indica cuántas se omiten.
4. En los aeropuertos con cambios, pulsa **Revisar**: se selecciona ese
   aeropuerto y se abre su diálogo de revisión normal para aplicar o descartar
   los cambios.

## 13. Dónde están los datos y copias de seguridad

Todo vive en la carpeta de datos de la aplicación:

- Windows: `Datos\standdeck` junto a
  `StandDeck <versión> Portable.exe`. La carpeta `Datos` se crea en el
  primer arranque; si mueves el `.exe`, mueve también `Datos` para conservar los
  datos. La aplicación guarda también ahí su caché (`Cache`, `Local Storage`…).
  Si `Datos` no se puede crear, usa `%APPDATA%\StandDeck\standdeck`.
- macOS: `~/Library/Application Support/StandDeck/standdeck`
- Linux: `~/.config/StandDeck/standdeck`

Al arrancar, si existe la carpeta antigua `parking-aip-grplugin` y no la nueva
`standdeck`, la aplicación la renombra a `standdeck`. Así conservas los datos de
versiones anteriores en cualquier instancia de la aplicación (portable o
instalada). Si ya hay datos nuevos, la carpeta antigua no se toca.

El botón **Abrir carpeta de datos** abre la carpeta del aeropuerto si existe o
la raíz de datos.

```
standdeck/
  data/
    aircraft-db.json            base FAA de características de aeronaves
    aircraft-db.version.json    versión local de la base FAA
    aircraft-db.postponed.json  versión pospuesta (no volver a avisar)
    configuracion.json          carpeta de exportación y últimas carpetas de GRPlugin y AIP
    urls-aip.json               últimas URL del AIP por aeropuerto (se conservan al eliminar)
    {ICAO}/
      stands.json               estado actual (editado)
      aip-original.json         último AIP parseado
      grplugin-original.json    último GRPlugin importado
      grplugin-global.json      GROUP y STANDLIST del GRPlugin
      historial/                copias anteriores (*.json, máximo 20)
      historial-movimientos.json  guardados, deshechos y restauraciones (máx. 200)
  cache/                        documentos del AIP descargados o pendientes
  logs/
    {ICAO}-parseo.log           cargas, importaciones, ediciones, avisos y errores
    cambios.log                 revisiones del AIP aplicadas (JSONL)
    aircraft-db.log             eventos de la base FAA (JSONL)
```

Las escrituras son atómicas (fichero temporal + renombrado). Para hacer una
copia de seguridad, copia la carpeta `standdeck` completa (o al menos
`data/`) con la aplicación cerrada. En la versión portable de Windows, copia la
carpeta `Datos` completa que está junto al `.exe`. Las exportaciones están fuera
de esa carpeta, en la carpeta que hayas elegido, dentro de una subcarpeta por
ICAO. La exportación conjunta (`GRpluginStands-*.txt` y
`GRpluginStands-latest.txt`) se guarda en la raíz de la carpeta de exportación.

## 14. Atajos y gestos

| Acción | Cómo |
| ------ | ---- |
| Editar un stand | Doble clic en la fila o en el marcador, o ✎ en la fila |
| Seleccionar varios | `Ctrl/Cmd` + clic (añade o quita) o `Mayús` + clic (rango) |
| Eliminar el stand seleccionado | `Supr` |
| Deshacer el último cambio guardado | `Ctrl/Cmd+Z` fuera de diálogos y campos de texto |
| Deshacer un cambio del formulario | `Ctrl/Cmd+Z` dentro del editor |
| Enfocar el filtro de designador | `Ctrl/Cmd+F` |
| Seleccionar y centrar el primer stand visible del filtro | `Enter` |
| Ancho de la tabla | Arrastra el divisor, o fléchas / `Inicio` / `Fin` con el divisor enfocado (`Mayús` = 64 px); doble clic restablece 540 px |
| Sugerencias de aeronave | Flechas arriba/abajo, `Enter` para elegir, `Esc` para cerrar |
| Confirmar diálogos | `Enter` en el botón activo; `Esc` cancela |

## 15. Problemas frecuentes

| Síntoma | Causa probable y solución |
| ------- | ------------------------- |
| «No se pudo descargar el AIP» | Sin conexión, URL incorrecta o el servidor no responde. Revisa la URL y vuelve a intentarlo; si el AIP es accesible solo en local, usa **Cargar AIP (archivo)**. |
| «El documento no corresponde al aeropuerto seleccionado» | Has elegido otro aeropuerto en el selector. Selecciona el correcto y vuelve a cargar. |
| El AIP no contiene ningún stand válido | El documento no tiene la tabla PRKG esperada o sus filas no son válidas. Revisa los avisos del registro. |
| Exportar no hace nada y se abre «Salud» | Hay errores que bloquean la exportación (rangos incoherentes, coordenadas, duplicados…). Corrige los que indica el panel con **Editar stand**. |
| «No se pudo exportar… EPERM / EACCES» | La carpeta elegida no admite escritura (permisos, unidad de solo lectura, carpeta bloqueada). Cambia la carpeta en la barra de herramientas. |
| «Exportar varios…» no exporta y muestra un error | Algún aeropuerto elegido tiene errores de salud o sus datos no se pueden leer. Selecciona el aeropuerto que indica el mensaje y revisa **Salud**. |
| «Comprobar AIP de todos» muestra «Sin URL» | Ese aeropuerto no está en el catálogo y no tiene URL del AIP recordada. Selecciónalo y carga su AIP desde URL una vez. |
| «No se pudieron cargar las capas de OpenStreetMap» | Sin conexión o servidor de Overpass ocupado. Vuelve a marcar una capa o cambia de mapa y vuelve a OpenStreetMap para reintentar. |
| La versión de la cabecera no cambia tras editar `VERSION` | La versión se lee al compilar: ejecuta `npm start`, `npm run build` o vuelve a empaquetar la aplicación. |
| El selector de carpeta no aparece dos veces | La carpeta ya está guardada en `data/configuracion.json`. Cámbiala con **Cambiar carpeta…**. |
| La base FAA no se actualiza | Sin conexión o la FAA no responde. La app sigue funcionando con la base local; vuelve a intentarlo con **Actualizar base de aeronaves**. |
| La app se abre sin la base FAA | Es la primera ejecución o la descarga inicial falló. Pulsa **Descargar base de aeronaves** en la barra de herramientas. |
| Windows o macOS avisa de que la app no está firmada | Los paquetes no tienen firma de código. En Windows: **Más información → Ejecutar de todas las formas**; en macOS: clic derecho → **Abrir**. |
| En Windows aparece el aviso «No se pueden guardar los datos junto al ejecutable portable» | La carpeta del `.exe` no admite escritura. Copia el `.exe` a una carpeta con permisos de escritura (por ejemplo, una memoria USB o Mis documentos). Mientras tanto, la app usa la carpeta normal de datos del usuario (`%APPDATA%`). |
| Windows no muestra tus datos al cambiar de equipo | Los datos están en la carpeta `Datos` junto al `.exe`. Copia también esa carpeta; no se guardan en `%APPDATA%`. |
| Un stand aparece como «conflicto» al recargar el AIP | Lo editaste en la app. La casilla llega desmarcada para no pisar tu cambio; márcala solo si quieres aplicar el valor del AIP. |
| Falta un stand tras recargar el AIP | Lo eliminaste en la app y sigue en el AIP: se omite y no se vuelve a añadir. Cárgalo desde el editor o restaura una versión del historial si fue un error. |
| «No hay cambios anteriores para deshacer» | No hay copias en el historial. Los cambios guardados con cambios crean una copia antes de guardar. |
| «El fichero … está dañado» | Un JSON de datos no se puede leer. Restaura una copia de seguridad de la carpeta de datos o elimina el aeropuerto afectado desde la app. |

## 16. Glosario de campos GRPlugin

- **USE**: categorías de aeronave que pueden usar el stand. `A` aerolíneas,
  `B` aviación de negocios, `C` carga, `H` helicópteros, `I` helicópteros
  militares, `M` militares, `P` aviación privada, `T` cisternas. Vacío = todas.
- **WTC / NOTWTC**: categorías de estela permitidas / prohibidas: `L` ligero,
  `M` medio, `H` pesado, `J` super. Vacío en `WTC` = todas.
- **ENGINETYPE / NOTENGINETYPE**: tipos de motor permitidos / prohibidos:
  `E` eléctrico, `J` reactor, `P` pistón, `R` cohete, `T` turbohélice.
- **PRIORITY**: prioridad de asignación de −3 (mínima) a +3 (máxima); 0 es
  neutra.
- **CODE**: código de referencia OACI por envergadura, de `A` (hasta 15 m) a
  `F` (65 a menos de 80 m).
- **WINGSPAN / LENGTH / HEIGHT / MTOW**: límites de envergadura, longitud,
  altura y peso máximo al despegue; en el fichero, `Max` o `Min:Max`.
- **BLOCKS**: stands incompatibles. Sin umbral: siempre incompatibles. Con
  umbral: incompatibles solo si la aeronave supera esa envergadura o código (y
  la longitud, si se indica).
- **LIMITS**: límites de tamaño que este stand impone a otros.
- **SCHENGEN / NON-SCHENGEN**: restricción por zona Schengen.
- **ATYP / NOTATYP, CALLSIGN / NOTCALLSIGN, ADEP / NOTADEP, VIA / NOTVIA**:
  listas de tipos de aeronave, indicativos, aeropuertos de origen y rutas
  permitidos o prohibidos.
- **REMARKS / NOTREMARKS**: textos que deben aparecer o no en la aeronave.
- **HEADING**: rumbo en grados y tolerancia (20 por defecto).
- **MANUAL / AREA**: marcas del área del stand.
- **COORD**: vértices del polígono del área; sin vértices se usa el círculo
  (latitud, longitud y radio).
- **GROUP / STANDLIST**: líneas globales del fichero GRPlugin. Se guardan por
  aeropuerto y se reescriben al exportar.
- **COPY**: el siguiente bloque hereda los campos del anterior (según la guía).

## 17. Modo diagnóstico (avanzado)

Para pruebas automáticas sin tocar los datos reales existe
`STANDDECK_DIAGNOSTICO=1`, que usa una carpeta temporal, oculta la ventana, realiza
las acciones indicadas por variables de entorno y vuelca el estado. La lista
completa de variables está en el `README.md`.
