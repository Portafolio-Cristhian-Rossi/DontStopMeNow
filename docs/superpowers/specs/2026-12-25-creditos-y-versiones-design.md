# Créditos, versiones y artistas bien agrupados — diseño

Fecha: 2026-12-25. Primer proyecto de la tanda de mejoras. Después vienen estadísticas, ajustes y uso diario,
y auriculares (cada uno con su propio diseño).

## Para qué

Al bajar de YouTube se cuelan remixes, covers, "sped up", etc. hechos por otros. Además, el artista queda mal
(el canal que subió el video en vez del artista real), así que un mismo artista termina repartido en varios
y la pantalla de artista deja de servir. El usuario quiere:

- que las versiones de otros **no entren sin querer**;
- que si entran a propósito, queden **bajo el artista original y marcadas** (remix, en vivo, etc.);
- que un **cover tenga dos artistas**, quien lo canta y el autor original, porque muchos covers valen la
  pena (traducciones). Desde la página de cualquiera de los dos se tiene que poder llegar a la canción;
- poder **arreglar lo que ya bajó**.

## Objetivos

1. Créditos por canción: artista principal más artista original, remixer e invitados ("feat.").
2. Marcas de versión visibles y versiones de otros desmarcadas por defecto en la vista previa de descarga.
   Los resultados oficiales se marcan como "Oficial".
3. Buscar en YouTube desde la web, con los resultados oficiales primero.
4. Arreglar la biblioteca: editar los datos de una o varias canciones (título, artista, álbum, créditos) y
   unir artistas repetidos.
5. La página de artista, en la web y en la app, muestra las canciones propias, sus remixes, las versiones de
   otros y en qué aparece como invitado o como remixer.
6. Empezar a registrar las escuchas (sin pantalla todavía), para que las estadísticas del proyecto 2 tengan
   datos.
7. Volver a probar lo de "no puedo crear listas en la web" (no se reprodujo: Listas → Nueva lista funciona;
   falta probar el diálogo "Agregar a lista…").

## Fuera de alcance

- Pantalla de estadísticas, ajustes nuevos, listas inteligentes, auriculares (proyectos siguientes).
- Escribir los créditos dentro de los archivos de audio.
- Reconocer canciones por el sonido (huella acústica).

## Anti-objetivos

- Tocar los archivos de música del usuario: ni los de YouTube ni los propios se reescriben.
- Que el usuario pierda arreglos hechos a mano porque se volvió a escanear, se movió un archivo o se volvió a
  bajar la canción.
- Que la detección automática esconda canciones: puede desmarcar, nunca descartar.

## Caminos considerados

- **A. Créditos en la biblioteca del programa (elegido).** Una capa de datos en la base del servidor por
  encima de lo que dicen las etiquetas del archivo. La descarga la completa sola, el usuario la corrige y la
  app la recibe al sincronizar. Pierde contra B en que otro reproductor no ve los créditos, y en que si se
  pierde la base se pierden (por eso la exportación, más abajo).
- **B. Dentro de cada archivo (campo "artista original").** Descartado: hay que reescribir archivos en cada
  edición, cada formato lo soporta distinto y casi ningún reproductor lo muestra.
- **Mixto (archivo al bajar, base al editar).** Descartado: dos fuentes que se contradicen.

## Diseño

### Modelo de datos (servidor)

Migración nueva en `apps/server/src/db/schema.ts`. Todo va **por huella (fingerprint)**, igual que
`favorites`, para sobrevivir a mover, volver a escanear o volver a agregar el archivo.

- `track_edits (fingerprint PK, title, album, album_artist, updated_at)`: datos corregidos a mano. Cada campo
  es NULL si queda el de la etiqueta.
- `track_credits (fingerprint, name, role, position)`, con `role` en `main | original | remixer | featured`.
  Si una canción no tiene filas, sus créditos salen de la etiqueta (`artist` como `main`), igual que hoy.
- `track_version (fingerprint PK, tags)`: marcas de versión ("remix", "cover", "live", …) guardadas al bajar
  o puestas a mano. Si no hay fila, se calculan del título con `parseSongTitle`.
- `artist_aliases (alias PK, artist)`: "7clouds Rock" → "Soda Stereo". Se aplica a todo nombre que salga de
  etiquetas o créditos, antes de agrupar.

**Datos efectivos de una canción:** etiqueta, más edición, más alias. Los calcula un solo lugar del servidor
(catálogo). `refreshAlbums` y el id del álbum (`albumId(albumArtist, album)`) usan los datos efectivos, así que
corregir un álbum o unir artistas reagrupa los álbumes. Ojo: eso cambia el id del álbum, y la app guarda
qué álbumes están marcados para el celular por id. Al cambiar un id, lo marcado tiene que seguir al álbum
nuevo, por ejemplo con un mapa id viejo → id nuevo que el servidor manda en el catálogo, o resolviendo la
selección por canciones.

### Contrato compartido (`packages/shared/src/schemas.ts`)

`TrackSchema` suma, como campos opcionales para no romper servidores ni apps viejas:

- `credits?: { name: string; role: 'main' | 'original' | 'remixer' | 'featured' }[]`
- `versionTags?: string[]`

`artist` sigue existiendo: son los nombres `main` unidos con ", ". La agrupación por artista
(`buildArtists` en la app, el equivalente en la web) pasa a una función pura compartida que reparte cada
canción en secciones:

| Sección en la página del artista | Qué entra                                                |
| -------------------------------- | -------------------------------------------------------- |
| Canciones                        | es `main` y la canción no tiene marca `remix` ni `cover` |
| Remixes                          | es `main` u `original` de una canción con marca `remix`  |
| Versiones de otros               | es `original` de una canción con marca `cover`           |
| Covers                           | es `main` de una canción con marca `cover`               |
| Aparece en                       | es `featured` o `remixer`                                |

Una sección vacía no se muestra. "Reproducir" y "Aleatorio" del artista usan Canciones más Covers. Las otras
secciones tienen su propio botón de reproducir.

### Descarga

**Detección** (función pura en `packages/shared`, ampliando `parseSongTitle`; con tests):

- Artista principal, en este orden:
  1. metadatos de YouTube Music (`artists`/`artist`) cuando vienen;
  2. "Artista - Canción" en el título;
  3. canal sin " - Topic" / "VEVO" / "Official".
- "Oficial": canal "… - Topic", canal que coincide con el artista detectado, o metadatos de YouTube Music.
- Remix: "(X Remix)" pone a X como `remixer`; el artista del título queda `main`.
- Cover: "(X cover)", "cover de X" o "X cover" ponen a X como `original`; quien lo canta (título o canal)
  queda `main`. Si el título dice "cover" sin nombre, el `original` queda vacío para completar.
- "feat./ft. Y" pone a Y como `featured`.
- Se mantienen las marcas que ya existen (`VERSION_TAGS`: live, sped up, nightcore, slowed, etc.).

**Vista previa** (web, `PreviewTable`):

- Cada fila muestra las marcas ("Remix", "Cover", "Sped up"…) y "Oficial".
- Lo que tiene marca de versión viene **desmarcado** por defecto. El usuario lo marca si lo quiere.
- Cada fila deja ver y corregir los créditos detectados antes de bajar (artista, original del cover, etc.).

**Al terminar** cada canción, el servidor guarda créditos y marcas para la huella del archivo bajado (vía
`yt_items.file_path` → canción escaneada). Como el escaneo llega después de la descarga, los créditos quedan
pendientes por ruta hasta que el escaneo registra el archivo y les asigna la huella. Las etiquetas del archivo
se siguen escribiendo como hoy.

### Búsqueda en YouTube (web)

- En la pantalla de descargas, al lado del campo del link, un campo "Buscar en YouTube".
- Usa `ytsearchN:` de yt-dlp con `--flat-playlist`, unos 20 resultados.
- Los resultados se muestran con la misma tabla de vista previa: marcas, "Oficial" y "ya lo tenés". Los
  oficiales van primero y las versiones de otros vienen desmarcadas.
- Se bajan como videos sueltos con la receta de siempre.

### Arreglar la biblioteca (web)

- **Editar datos:** en la tabla de canciones, seleccionar una o varias y elegir "Editar datos…". El diálogo
  tiene título (solo si es una), artista principal, álbum, artista del álbum, marcas de versión y créditos
  extra. Con varias, solo cambian los campos que se tocan. Sirve también para agrupar las "Sin álbum" en un
  álbum.
- **Unir artistas:** en la página de un artista, "Unir con…" y elegir el artista correcto. Crea el alias. Se
  puede deshacer desde la misma página ("Separar").
- **Exportar/Importar arreglos:** en Ajustes, un archivo JSON con ediciones, créditos, marcas y alias, para
  no perderlos si se pierde la base.

### App del celular

- Recibe `credits` y `versionTags` en el catálogo y usa la agrupación compartida.
- La página de artista muestra las mismas secciones. Las filas muestran la marca ("Remix", "Cover de Soda
  Stereo").
- No edita: los arreglos se hacen en la web.

### Registro de escuchas (base para el proyecto 2)

- Tabla `plays (id, fingerprint, played_at, ms_played, source)`, con `source` en `web | device:<id>`.
- Una escucha cuenta si se escuchó al menos 30 segundos o la mitad de la canción, lo que sea menor.
- **Web:** el reproductor avisa al servidor.
- **App:** guarda en su base local y manda lo pendiente al sincronizar, con un endpoint nuevo con
  autenticación del dispositivo. Las escuchas sin conexión se suben después, con la hora real.
- La vista previa de 30 s no cuenta como escucha.

### Bug de listas

Probar el flujo completo de "Agregar a lista… → Nueva lista" en la web y, si falla, arreglarlo (con test).
Si no falla, se le pregunta al usuario por el paso exacto.

## Restricciones

- Servidores y apps viejas tienen que seguir funcionando: campos opcionales y migración aditiva.
- No usar la biblioteca real del usuario para probar: servidor de prueba en el puerto 4848 con datos aparte.
- Convenciones del repo: textos y comentarios en español, Prettier (comillas simples, 110 columnas), vitest,
  lint y typecheck limpios.
- La app necesita un APK nuevo para mostrar las secciones. La web se actualiza con el programa.

## Lo que decidí yo (para revisar)

- Las versiones de otros, incluidos los covers, vienen **desmarcadas** por defecto. Se marcan con un clic.
- El arreglo se guarda por huella. Si se vuelve a bajar la misma canción en otro archivo, la huella cambia y
  el arreglo no la sigue. Los alias, en cambio, siguen valiendo porque van por nombre.
- "En vivo", "acústico", etc. son marcas, pero la canción queda en "Canciones" del artista (es suya). Solo
  remix y cover cambian de sección.
- Editar y unir se hace solo desde la web.

## Lo que queda al implementador

- Forma exacta de los endpoints y del diálogo de edición.
- Cómo se ven las marcas (chips) en web y app, siguiendo los estilos actuales.
- Detalles de la expresión que detecta cover/remix/feat, con tests sobre títulos reales.
