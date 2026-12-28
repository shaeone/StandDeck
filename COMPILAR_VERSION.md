# Guía: compilar y publicar una nueva versión

Esta guía explica cómo cambiar la versión de StandDeck, cómo
compilarla y cómo publicar una Release en GitHub para que otros la descarguen.

La versión de Windows es **solo portable**: un único archivo `.exe` que no se
instala y que guarda sus datos en la carpeta `Datos` junto al ejecutable. En
macOS se generan DMG y ZIP, y en Linux AppImage y deb.

## 1. Qué necesitas

- Node.js 22 o superior y npm. En Windows, si `npm` no funciona en tu terminal,
  usa `npm.cmd`.
- Las dependencias instaladas: `npm ci` (la primera vez o si cambia
  `package-lock.json`).
- Para compilar en tu equipo: Windows para el portable, macOS para los paquetes
  de macOS y Linux para los de Linux. GitHub Actions compila las tres
  plataformas por ti.
- Para publicar la Release: el proyecto subido a GitHub, con Actions activado.

Los paquetes no se firman y la aplicación no se actualiza sola.

## 2. La versión se cambia en un solo archivo

La versión está en el archivo `VERSION`, en la raíz del proyecto. Escribe solo
el número, por ejemplo `0.3.0` o `0.3.0-beta.1`. No escribas la `v` delante.

Al compilar, la versión se copia sola a estos sitios:

| Sitio | Qué pasa |
| --- | --- |
| `package.json` y `package-lock.json` | `scripts/version.mjs` copia `VERSION` en el campo `version`. |
| Aplicación | `scripts/build.mjs` la inyecta como `__VERSION_APP__`; se ve en la cabecera (`v0.3.0`) y en el registro inicial. |
| Paquetes (`dist:*`) | electron-builder usa la versión de `package.json`; el portable se llama `StandDeck 0.3.0 Portable.exe`. |
| Release de GitHub | El flujo comprueba que el tag es `v` + `VERSION`. |

No cambies `version` a mano en `package.json` ni en `package-lock.json`: se
sincronizan en cada build. Si quieres hacerlo sin compilar, ejecuta
`npm run sincronizar-version`.

## 3. Compilar en local (paso a paso)

Ejemplo con la versión `0.3.0`:

1. Actualiza el proyecto:

   ```bash
   git pull
   ```

2. Abre `VERSION` y escribe la versión nueva:

   ```text
   0.3.0
   ```

3. Instala las dependencias si hace falta:

   ```bash
   npm ci
   ```

4. Sincroniza la versión (opcional: el build también lo hace):

   ```bash
   npm run sincronizar-version
   ```

   Debe mostrar: `Versión sincronizada: 0.3.0`.

5. Comprueba tipos y tests:

   ```bash
   npm run typecheck
   npm test
   ```

   Los dos comandos deben terminar sin errores. `npm test` no sincroniza la
   versión. Si no ejecutaste el paso 4, ejecuta antes `npm run build`.

6. Compila la aplicación:

   ```bash
   npm run build
   ```

   Debe mostrar `Versión de la aplicación (VERSION): 0.3.0` y
   `Build completado (versión 0.3.0)`.

7. Genera el portable de Windows (o el paquete de tu sistema):

   ```bash
   npm run dist:win
   ```

   Crea `release/StandDeck 0.3.0 Portable.exe`. Cada script `dist*`
   ejecuta antes el build, así que la versión ya queda sincronizada.

   | Comando | Resultado en `release/` |
   | --- | --- |
   | `npm run empaquetar` | Carpeta ejecutable (`win-unpacked/`, `mac/` o `linux-unpacked/`), sin archivo final |
   | `npm run dist:win` | `StandDeck <versión> Portable.exe` (Windows, x64) |
   | `npm run dist:mac` | DMG y ZIP (macOS, x64 y arm64; necesita macOS) |
   | `npm run dist:linux` | AppImage y deb (Linux, x64; necesita Linux) |
   | `npm run dist` | El paquete de la plataforma en la que estás |

8. Prueba la aplicación antes de publicar:

   - `npm start` abre la aplicación desde el código. La cabecera debe mostrar
     `v0.3.0`.
   - Abre `release/StandDeck 0.3.0 Portable.exe`. En el primer
     arranque crea la carpeta `Datos` a su lado. Todos los datos quedan en
     `Datos/standdeck/`. Si la carpeta del `.exe` no permite
     escritura, la aplicación avisa y usa `%APPDATA%`.

9. Prepara el commit de la versión. Deben ir juntos `VERSION`,
   `package.json` y `package-lock.json` (los modifica el build):

   ```bash
   git status
   git add VERSION package.json package-lock.json
   git commit -m "Versión 0.3.0"
   ```

   Si la versión incluye otros cambios de código o documentación, inclúyelos en
   el mismo commit o en commits anteriores. La carpeta `release/` no se sube
   (está en `.gitignore`).

## 4. Publicar una Release en GitHub (paso a paso)

Una Release es la página de descargas de una versión. Se crea sola cuando subes
un tag (una etiqueta de git) con el formato `v` + `VERSION`. El tag debe ser
exactamente `v0.3.0` (no `0.3.0` ni `v0.3.0.0`).

1. Sube el commit de la versión a la rama principal:

   ```bash
   git push
   ```

2. Crea el tag en ese commit y súbelo a GitHub:

   ```bash
   git tag v0.3.0
   git push origin v0.3.0
   ```

   Al subir el tag empieza solo el flujo **Empaquetar y publicar**
   (`.github/workflows/empaquetar.yml`).

3. Mira el progreso en GitHub: pestaña **Actions** → **Empaquetar y publicar**
   → ejecución del tag `v0.3.0`.
   - Job **empaquetar** (Windows, macOS y Linux): comprueba que el tag es
     `v0.3.0`, ejecuta tipos y tests, ejecuta `dist:win`, `dist:mac` o
     `dist:linux` y guarda los archivos de cada plataforma.
   - Job **publicar**: solo se ejecuta en tags. Descarga los archivos y crea la
     Release `v0.3.0` con el título `StandDeck v0.3.0`, notas
     automáticas y todos los archivos.

4. Abre la pestaña **Releases** del repositorio y comprueba que la Release
   `v0.3.0` existe y contiene:
   - `StandDeck 0.3.0 Portable.exe` (Windows).
   - DMG y ZIP (macOS).
   - AppImage y deb (Linux).

5. Comparte la página de la Release con los usuarios. El enlace de descarga del
   portable es el archivo `.exe` de la Release.

Notas importantes:

- **Si el tag no coincide con `VERSION`**, el job `empaquetar` falla con
  `El tag vX.Y.Z no coincide con VERSION (vA.B.C)`. Corrige `VERSION`, haz
  commit, sube el commit y publica un tag nuevo. Si el tag aún no se ha subido,
  bórralo en local con `git tag -d vX.Y.Z`. Si ya está subido, no lo reutilices:
  sube una versión nueva (por ejemplo `0.3.1`) y publica `v0.3.1`.
- **Si lanzas el flujo a mano** (`Actions → Empaquetar y publicar → Run
  workflow`), solo se generan los artefactos de esa ejecución. No se crea
  Release.
- **Versiones preliminares** (`0.3.0-beta.1`): el tag es `v0.3.0-beta.1`. El
  flujo crea una Release normal; si quieres marcarla como preliminar, edita la
  Release en GitHub y marca **Set as a pre-release**.
- **Si falla un empaquetado después de publicar el tag**: corrige el fallo, sube
  una versión nueva (por ejemplo `0.3.1`) y publica un tag nuevo. No reutilices
  un tag que ya tiene Release.
- **Si falla un test o el typecheck**: no se crea Release. Corrige el fallo en la
  rama principal y publica un tag nuevo cuando esté corregido.

## 5. Lista de comprobación

- [ ] `VERSION` tiene la versión nueva (`X.Y.Z` o `X.Y.Z-pre`, sin `v`).
- [ ] `npm run typecheck` y `npm test` terminan sin errores.
- [ ] `npm run build` muestra la versión nueva.
- [ ] `npm start` muestra `v` + la versión nueva en la cabecera.
- [ ] `npm run dist:win` crea `StandDeck <versión> Portable.exe` y
      arranca.
- [ ] `package.json` y `package-lock.json` tienen la misma versión que
      `VERSION`.
- [ ] El commit de la versión está subido antes que el tag.
- [ ] El tag es `v` + `VERSION` exactamente.
- [ ] En GitHub, los tres jobs de `empaquetar` y el job `publicar` terminan en
      verde.
- [ ] La Release contiene el portable de Windows y los archivos de macOS y
      Linux.
- [ ] No se ha subido ningún dato real de usuario.

## 6. Problemas frecuentes

| Problema | Causa y solución |
| --- | --- |
| `VERSION no es una versión semántica válida` | El archivo `VERSION` está vacío o no tiene el formato `X.Y.Z` (sin `v`). Corrígelo y repite. |
| `No se pudo leer el archivo VERSION` | Ejecutas el comando fuera de la raíz del proyecto o falta `VERSION`. |
| `El tag v0.3.0 no coincide con VERSION (v0.2.0)` | El tag no es `v` + `VERSION`. Corrige `VERSION`, haz commit, sube el commit y publica el tag correcto. |
| `npm run dist:mac` o `dist:linux` falla en Windows | macOS y Linux se compilan en su sistema operativo. Usa GitHub Actions o un equipo con ese sistema. |
| La cabecera muestra la versión antigua | La versión se lee al compilar. Ejecuta `npm start`, `npm run build` o vuelve a ejecutar `dist:win`. |
| El job `publicar` falla con error de permisos | El job necesita `permissions: contents: write` en el YAML (ya está configurado). |
| No aparece la Release | Mira el log del job `publicar` en Actions. El job `empaquetar` debe terminar en verde en las tres plataformas. |
| El portable avisa «No se pueden guardar los datos junto al ejecutable portable» | La carpeta del `.exe` no permite escritura. Mueve el `.exe` a una carpeta con permisos de escritura (por ejemplo, una memoria USB). |
| Git rechaza `git push` | El repositorio remoto tiene cambios nuevos. Ejecuta `git pull` antes de subir. Si el tag ya existe en el remoto, no se puede subir otro con el mismo nombre: usa una versión nueva. |

## 7. La versión portable por dentro

- En `package.json`, `build.win.target` tiene solo el objetivo `portable` (x64)
  y `build.portable.artifactName` fija el nombre
  `StandDeck <versión> Portable.exe`. En Windows no se genera
  instalador.
- El `.exe` portable es un único archivo. Al abrirlo se descomprime en una
  carpeta temporal y arranca. El inicio tarda más porque se descomprime en cada
  arranque.
- electron-builder define `PORTABLE_EXECUTABLE_DIR` con la carpeta del `.exe`.
  Al arrancar, `src/main/main.ts` llama a `carpetaDatosPortable()` (en
  `src/main/portable.ts`), crea `<carpeta>/Datos` y redirige `userData` a esa
  carpeta.
- Los datos quedan en `Datos/standdeck/`: stands, AIP, originales,
  historial, logs, configuración y caché de Chromium. Para mover la aplicación
  a otro equipo, copia el `.exe` y la carpeta `Datos`.
- Si `Datos` no se puede crear, la aplicación muestra un aviso al arrancar y
  usa `%APPDATA%/StandDeck/standdeck`.
- Al arrancar, si existe la carpeta antigua `Datos/parking-aip-grplugin` y no
  `Datos/standdeck`, el portable la renombra a `Datos/standdeck` para conservar
  los datos de versiones anteriores. La versión normal también migra
  `%APPDATA%/Parking AIP GRPlugin/parking-aip-grplugin` a
  `%APPDATA%/StandDeck/standdeck`.
- Para probar el portable sin abrir ventana:
  `STANDDECK_DIAGNOSTICO=1 STANDDECK_DIAGNOSTICO_PORTABLE=1` (sin
  `STANDDECK_DIAGNOSTICO_USER_DATA`) usa `Datos` junto al `.exe` portable.
  `STANDDECK_DIAGNOSTICO_USER_DATA` tiene prioridad si se indica.
- `src/main/portable.test.ts` y `src/main/migracion-datos.test.ts` prueban la
  ruta portable y la migración de la carpeta antigua. En macOS (DMG/ZIP) y
  Linux (AppImage/deb) no cambia nada: los datos van a la carpeta de usuario del
  sistema.
- El flujo de CI sube el portable como artefacto de Windows (`release/*.exe`) y
  lo incluye en la Release junto con los paquetes de macOS y Linux.
