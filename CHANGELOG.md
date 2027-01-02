# Changelog

Cambios de StandDeck desde la versión anterior. La versión está en `VERSION`.

## 0.1.3 — 2027-01-02

### Mapa
- Agrupación del mapa por `CALLSIGN`, `ADEP` y `NOTCALLSIGN` en el desplegable de tema del mapa. Sustituye las casillas de agrupación; solo se agrupa por un campo a la vez.
- Logo de la aplicación en la cabecera.

### Salud
- Nuevo error de salud si el código de `Máx. aeronave` no existe en la base de datos de aeronaves. Bloquea la exportación.
- Nuevo botón **Corregir bloqueos** junto a **Salud**. Corrige los `BLOCKS` no recíprocos: si un stand bloquea a otro y el otro no lo bloquea a él, añade en el otro sentido la incompatibilidad o el `BLOCKS` con el mismo umbral. Pide confirmación y el cambio se puede deshacer.

### Documentación
- `README.md` y `MANUAL.md` actualizados con la agrupación del mapa, el error de aeronave desconocida y la corrección de bloqueos no recíprocos.

## 0.1.2 — 2026-12-31

### Importador de AIP y revisión
- `Máx. aeronave` se valida contra la base de aeronaves en la importación de AIP (HTML y PDF), la revisión del AIP, el editor individual y la edición masiva. Solo se aceptan códigos de la base o medidas en metros.
- El campo `Máx. aeronave` del importador muestra sugerencias de aeronaves al escribir, igual que el editor de stands.
- Al recargar el AIP se listan todas las diferencias entre los datos actuales y el AIP nuevo, incluidas las ediciones manuales o automáticas previas. Cada diferencia se puede aceptar o rechazar.
- Nuevo emparejamiento de stands por designador y rampa. La revisión permite editar campos y posición, admite coordenadas en altas y avisa de posiciones a más de 25 m.
- La carga del AIP escribe medidas (`WINGSPAN`, `LENGTH`, `HEIGHT`), `CODE` máximo y radio desde `MAX ACFT`, y avisa de incongruencias con GRPlugin.

### Base de aeronaves
- Toda la base local está en un archivo único, con suplemento de helicópteros, anfibios y códigos ICAO que faltan en la FAA.
- Nuevo diálogo «Consultar base…» con búsqueda, detalle, edición y borrado de aeronaves, y revisión de cambios de la FAA.
- La actualización FAA añade códigos nuevos y deja los cambios de códigos existentes para revisar.

### Edición, mapa y salud
- Edición masiva completa con casillas por campo. Se aplican solo los campos marcados y se valida cada campo.
- Stands nuevos sin coordenadas, activación y desactivación de stands y selección de posición en el mapa.
- Cálculo del radio desde `MAX ACFT` y botón «Copiar círculo».
- Nuevos filtros (CODE mínimo y máximo, prioridad, USE, WTC y ENGINE TYPE), temas del mapa, etiquetas por zoom y agrupación por indicativos.
- Salud ampliada, bloqueo de la exportación con designadores duplicados y exclusión de stands desactivados o sin coordenadas.
- Capas de aeropuerto de OpenStreetMap (Overpass) y URLs de PDC como datos incluidos.

### GRPlugin
- Importación con vista previa de cambios e incongruencias. Las medidas del AIP prevalecen y se avisan las diferencias.
- Emparejamiento por rampa al importar.
