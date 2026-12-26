# Créditos, versiones y artistas bien agrupados — plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Cada canción tiene créditos (principal, original, remixer, invitado) y marcas de versión guardados en la
biblioteca. La descarga los detecta y desmarca las versiones de otros. La web permite buscar en YouTube, editar
datos y unir artistas. La página de artista (web y app) separa Canciones, Remixes, Versiones de otros, Covers y
Aparece en. Además se empiezan a registrar las escuchas.

**Architecture:** Una capa de datos en la base del servidor (`track_edits`, `track_credits`, `track_version`,
`artist_aliases`, todas por huella o por nombre) se aplica encima de las etiquetas en un solo lugar
(`library/overlay.ts`), que usan `refreshAlbums` y `buildCatalog`. El catálogo suma `credits` y `versionTags`
opcionales. La agrupación por artista es una función pura compartida que usan la web y la app. La detección de
créditos en títulos de YouTube es otra función pura compartida.

**Tech Stack:** TypeScript, zod (`packages/shared`), Fastify y `node:sqlite` (`apps/server`), React y react-query
(`apps/web`), Expo y expo-router (`apps/mobile`), vitest.

**Spec:** `docs/superpowers/specs/2026-12-25-creditos-y-versiones-design.md`

## Global Constraints

- Textos de interfaz, comentarios y nombres de dominio en español, igual que el resto del repo.
- Prettier con comillas simples y 110 columnas. Correrlo solo sobre los archivos tocados: `core.autocrlf=true`
  ensucia el resto con cambios de fin de línea.
- Migración **aditiva**: `MIGRATIONS[4]` en `apps/server/src/db/schema.ts`. No se tocan columnas existentes.
- Campos nuevos del contrato **opcionales**. Servidores y apps viejas siguen funcionando.
- No se reescribe ningún archivo de audio.
- Las pruebas a mano van contra el servidor de prueba (launch config `dsmn-server-prueba`, puerto 4848, datos en
  el scratchpad), **nunca** contra `C:\Users\PC\AppData\Roaming\DontStopMeNow`. La entrada en
  `.claude/launch.json` se agrega solo mientras se prueba y después se quita.
- Antes de cada commit: `npx vitest run` del workspace tocado, `npm run typecheck`, `npm run lint`.
- Mensajes de commit: `tipo: descripción` en minúsculas y en español, como `feat: …`, `fix: …` o `test: …`.

## Review Focus

1. **Un mismo artista escrito distinto** ("Soda Stereo", "SODA STEREO", "Soda Stereo - Topic") tiene que terminar
   en una sola página. Las claves se comparan con `normalizeKey`, el nombre que se muestra es el primero que
   aparece y los alias se resuelven sin distinguir mayúsculas. Test en la Task 3.
2. **Alias en cadena o en círculo** (A→B y B→A, o A→B→C). Se sigue la cadena hasta 10 pasos y un ciclo se
   corta, sin colgarse. `setAlias` rechaza crear un alias de un nombre hacia sí mismo. Tests en las Tasks 3 y 4.
3. **Editar varias canciones y que cambie el álbum.** Lo marcado para el celular sigue al álbum nuevo
   (`albumMoves`) y no queda colgado. Tests en las Tasks 4 y 10.
4. **Títulos raros al detectar créditos:** sin guion, solo con "cover" sin nombre, con "Remix" y "feat." juntos,
   en otro alfabeto. Nunca se pierde la canción ni el título queda vacío. Tests en la Task 1.
5. **Escuchas repetidas o fuera de orden:** la app reenvía tras un corte y el servidor no duplica, porque usa el
   `id` de la escucha. Una escucha de una canción que ya no existe se descarta sin trabar la cola. Tests en las
   Tasks 6 y 10.

---

### Task 1: Detección de créditos en títulos de YouTube (shared)

**Files:**

- Create: `packages/shared/src/credits.ts`
- Modify: `packages/shared/src/schemas.ts`, `packages/shared/src/index.ts`
- Test: `packages/shared/test/credits.test.ts`

**Interfaces:**

- Produces:
  - `CreditRoleSchema = z.enum(['main', 'original', 'remixer', 'featured'])`, `type CreditRole`
  - `CreditSchema = z.object({ name: z.string().trim().min(1).max(200), role: CreditRoleSchema })`,
    `type Credit`
  - `detectCredits(title: string, channel: string | null, ytArtists?: string[]): { credits: Credit[]; versionTags: string[]; official: boolean }`.
    `ytArtists` son los artistas que informa YouTube Music. Cuando vienen, el primero es `main`, los demás
    `featured`, y la canción cuenta como oficial salvo que tenga marca de remix, sped up, slowed o nightcore.
    Caso de test extra: `('Persiana Americana', 'Soda Stereo', ['Soda Stereo', 'Gustavo Cerati'])` da
    `[main Soda Stereo, featured Gustavo Cerati]` y `official: true`.
  - `PreviewEntrySchema` suma `artists: z.array(z.string()).optional()`. `toEntry` en
    `apps/server/src/downloads/ytdlp.ts` la llena con `e.artists` cuando yt-dlp la trae (`RawInfo.artists?: string[]`).
    En playlists planas no suele venir; en un video suelto sí.
  - `KNOWN_VERSION_TAGS: readonly string[]`: las etiquetas canónicas de `VERSION_TAGS` en `dedupe.ts`.
    Exportar esa lista desde ahí, sin duplicarla.
  - `TrackSchema` suma `credits: z.array(CreditSchema).optional()` y `versionTags: z.array(z.string()).optional()`.

- [ ] **Step 1: Write the failing test**

`describe('detectCredits')` con un `it` por caso. Se comparan `credits` (en este orden), `versionTags` y
`official`:

| title                                                 | channel               | credits                                        | versionTags   | official |
| ----------------------------------------------------- | --------------------- | ---------------------------------------------- | ------------- | -------- |
| `Soda Stereo - Persiana Americana (Official Video)`   | `SodaStereoVEVO`      | `[main Soda Stereo]`                           | `[]`          | true     |
| `Persiana Americana`                                  | `Soda Stereo - Topic` | `[main Soda Stereo]`                           | `[]`          | true     |
| `Soda Stereo - Persiana Americana (DJ Kolo Remix)`    | `Remixes Club`        | `[main Soda Stereo, remixer DJ Kolo]`          | `['remix']`   | false    |
| `Soda Stereo - Persiana Americana (Remix)`            | `Remixes Club`        | `[main Soda Stereo]`                           | `['remix']`   | false    |
| `Persiana Americana (Soda Stereo cover)`              | `Fulana`              | `[main Fulana, original Soda Stereo]`          | `['cover']`   | false    |
| `Fulana - De música ligera (cover de Soda Stereo)`    | `Fulana Music`        | `[main Fulana, original Soda Stereo]`          | `['cover']`   | false    |
| `Fulana - Zombie (Cover)`                             | `Fulana`              | `[main Fulana]`                                | `['cover']`   | true     |
| `Daft Punk - Get Lucky (feat. Pharrell Williams)`     | `Daft Punk`           | `[main Daft Punk, featured Pharrell Williams]` | `[]`          | true     |
| `Daft Punk - Get Lucky ft. Pharrell Williams (Remix)` | `x`                   | `[main Daft Punk, featured Pharrell Williams]` | `['remix']`   | false    |
| `Persiana Americana (sped up)`                        | `7clouds Rock`        | `[main 7clouds Rock]`                          | `['sped up']` | false    |
| `残酷な天使のテーゼ`                                  | null                  | `[]`                                           | `[]`          | false    |

Los nombres conservan mayúsculas y tildes tal como vienen en el título. No se usa el texto plegado de
`parseSongTitle`.

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run packages/shared/test/credits.test.ts`
Expected: FAIL, `detectCredits` no existe.

- [ ] **Step 3: Implement `detectCredits` in `packages/shared/src/credits.ts`**

`versionTags` sale de `parseSongTitle(title, channel).tags`, filtrado a `KNOWN_VERSION_TAGS`.

Artista principal:

1. "Artista - Canción" en el título;
2. si no, el canal sin " - Topic", "VEVO" ni " Official" (misma limpieza que `artistFromChannel`, pero sin
   plegar).

Créditos extra, buscados en los grupos `(…)` y `[…]` y en el resto del nombre:

- `(X Remix)`: X como remixer, si X no está vacío;
- `(X cover)`, `(cover de X)` o `(cover by X)`: X como original;
- `feat./ft./featuring Y`: Y como featured, cortando en `(` o al final.

`official`:

- canal que termina en " - Topic";
- o canal que termina en "VEVO";
- o canal (limpio) igual al principal según `normalizeKey`;
- y además `versionTags` no tiene `remix`, `sped up`, `slowed` ni `nightcore`.

Exportar todo desde `index.ts`.

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run packages/shared`
Expected: PASS, incluidos `dedupe.test.ts` y `schemas.test.ts` sin cambios.

- [ ] **Step 5: Commit**

```bash
git add packages/shared apps/server/src/downloads/ytdlp.ts
git commit -m "feat: detección de créditos y versiones en títulos de youtube"
```

---

### Task 2: Vista previa con créditos, "Oficial" y versiones desmarcadas (shared + server)

**Files:**

- Modify: `packages/shared/src/schemas.ts`, `packages/shared/src/dedupe.ts`
- Test: `packages/shared/test/dedupe.test.ts`, `apps/server/test/http/downloads.test.ts`

**Interfaces:**

- Consumes: `detectCredits`, `KNOWN_VERSION_TAGS` (Task 1).
- Produces:
  - `AnalyzedEntrySchema` suma `credits: z.array(CreditSchema).default([])` y
    `official: z.boolean().default(false)`.
  - En `EnqueueRequestSchema.items[]` se suman `credits: z.array(CreditSchema).optional()` y
    `versionTags: z.array(z.string()).optional()`.

- [ ] **Step 1: Write the failing tests**

En `dedupe.test.ts`:

- `analyzeEntries` con `Soda Stereo - Persiana Americana (DJ Kolo Remix)` da `selected === false`,
  `credits[1].role === 'remixer'` y `official === false`;
- con `Soda Stereo - Persiana Americana` (canal `Soda Stereo`) da `selected === true` y `official === true`;
- con una variante libre como `Ballad - p3r ver` sigue `selected === true`. Solo desmarcan las etiquetas
  conocidas.

En `downloads.test.ts`: el preview de una playlist falsa con un remix devuelve esa entrada con
`selected: false` y `credits` completos.

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run packages/shared/test/dedupe.test.ts apps/server/test/http/downloads.test.ts`
Expected: FAIL en las aserciones nuevas.

- [ ] **Step 3: Implement**

En `analyzeEntries`, cada entrada suma `credits` y `official` de `detectCredits(entry.title, entry.channel, entry.artists)`.
`selected` además exige que no haya ninguna etiqueta de `KNOWN_VERSION_TAGS`. `routes.ts` no cambia: ya
devuelve lo de `analyzeEntries`.

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run packages/shared apps/server/test/http/downloads.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/shared apps/server/test/http/downloads.test.ts
git commit -m "feat: la vista previa de descarga trae créditos y desmarca las versiones de otros"
```

---

### Task 3: Capa de arreglos en el servidor y catálogo con créditos

**Files:**

- Create: `apps/server/src/library/overlay.ts`
- Modify: `apps/server/src/db/schema.ts`, `apps/server/src/scan/reconcile.ts` (`refreshAlbums`),
  `apps/server/src/library/catalog.ts`, `packages/shared/src/schemas.ts`
- Test: `apps/server/test/library/overlay.test.ts`, `apps/server/test/library/catalog.test.ts`,
  `apps/server/test/db.test.ts`

**Interfaces:**

- Produces:
  - `MIGRATIONS[4]`:
    - `track_edits (fingerprint TEXT PRIMARY KEY, title TEXT, album TEXT, album_artist TEXT, updated_at INTEGER NOT NULL)`
    - `track_credits (fingerprint TEXT NOT NULL, position INTEGER NOT NULL, name TEXT NOT NULL, role TEXT NOT NULL CHECK (role IN ('main','original','remixer','featured')), PRIMARY KEY (fingerprint, position))`
    - `track_version (fingerprint TEXT PRIMARY KEY, tags TEXT NOT NULL)`: JSON de un arreglo de strings.
    - `artist_aliases (alias_key TEXT PRIMARY KEY, alias TEXT NOT NULL, artist TEXT NOT NULL)`: `alias_key`
      es `normalizeKey(alias)`.
    - `album_moves (old_id TEXT PRIMARY KEY, new_id TEXT NOT NULL, moved_at INTEGER NOT NULL)`
    - `plays (id TEXT PRIMARY KEY, fingerprint TEXT NOT NULL, played_at INTEGER NOT NULL, ms_played INTEGER NOT NULL, source TEXT NOT NULL)`
      con índice en `played_at`.
    - `ALTER TABLE yt_items ADD COLUMN credits TEXT` y `ALTER TABLE yt_items ADD COLUMN version_tags TEXT`.
  - `interface Overlay { edits: Map<string, TrackEdit>; credits: Map<string, Credit[]>; versions: Map<string, string[]>; aliases: Map<string, string> }`
  - `loadOverlay(db: DatabaseSync): Overlay`
  - `resolveArtist(name: string, overlay: Overlay): string`: sigue la cadena de alias por `normalizeKey`, como
    máximo 10 pasos, cortando ciclos.
  - `effectiveMeta(tag: { fingerprint: string; title: string; artist: string; album: string; albumArtist: string | null }, overlay: Overlay): { title: string; artist: string; album: string; albumArtist: string | null; credits: Credit[]; versionTags: string[] }`
    - `credits`: los guardados o `[{ name: tag.artist, role: 'main' }]`, con cada nombre pasado por
      `resolveArtist`.
    - `artist`: los `main` unidos con `', '`.
    - `versionTags`: los guardados o `parseSongTitle(title, null).tags` filtrado a `KNOWN_VERSION_TAGS`.
  - `CatalogSchema` suma `albumMoves: z.record(z.string(), z.string()).optional()`.

- [ ] **Step 1: Write the failing tests**

`overlay.test.ts`:

- `resolveArtist` con alias `7clouds Rock → Soda Stereo` resuelve `'7CLOUDS ROCK'` a `'Soda Stereo'`;
- con A→B y B→A devuelve uno de los dos sin colgarse;
- `effectiveMeta` sin arreglos devuelve los datos de la etiqueta y `credits: [{ name: artist, role: 'main' }]`;
- con `track_edits.album = 'Clásicos'` devuelve ese álbum.

`catalog.test.ts`:

- después de guardar créditos `[main Fulana, original Soda Stereo]` y la marca `['cover']` para la huella de
  una canción, `buildCatalog` devuelve esa canción con `artist: 'Fulana'`, los créditos y `versionTags`;
- con `track_edits.album` y `album_artist` puestos, después de `refreshAlbums` la canción tiene el `albumId`
  de `albumId(albumArtist, album)` y existe ese álbum.

`db.test.ts`: la migración 4 corre sobre una base con la versión 3 y conserva las filas de `yt_items`.

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run apps/server/test/library apps/server/test/db.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement**

`overlay.ts` con lo de arriba.

`refreshAlbums`:

- carga el overlay una vez;
- recalcula `tracks.album_id` de cada canción con `albumId(eff.albumArtist ?? eff.artist, eff.album)`
  (solo hace `UPDATE` si cambió);
- arma los álbumes con los datos efectivos.

`buildCatalog`:

- usa `effectiveMeta` para `title`, `artist`, `credits` y `versionTags`;
- manda `albumMoves` con las filas de `album_moves` de los últimos 90 días (`moved_at`).

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run apps/server`
Expected: PASS, todo el servidor.

- [ ] **Step 5: Commit**

```bash
git add apps/server/src apps/server/test packages/shared/src/schemas.ts
git commit -m "feat: créditos, marcas y arreglos de la biblioteca guardados aparte de los archivos"
```

---

### Task 4: Editar datos, unir artistas y exportar arreglos (server)

**Files:**

- Create: `apps/server/src/library/edits.ts`
- Modify: `apps/server/src/http/adminRoutes.ts`, `packages/shared/src/schemas.ts`
- Test: `apps/server/test/library/edits.test.ts`, `apps/server/test/http/admin.test.ts`

**Interfaces:**

- Consumes: `Overlay`, tablas de la Task 3, `refreshAlbums`, `bumpRevision(db, bus)`.
- Produces:
  - `EditTracksRequestSchema = z.object({ trackIds: z.array(z.string()).min(1), title: z.string().trim().min(1).optional(), album: z.string().trim().min(1).optional(), albumArtist: z.string().trim().min(1).nullable().optional(), credits: z.array(CreditSchema).min(1).optional(), versionTags: z.array(z.string()).optional() })`.
    `title` solo se acepta con un único `trackId` (si no, 400). `credits` tiene que tener al menos un `main`.
  - `editTracks(db, bus, req: EditTracksRequest): void`. Guarda por huella. Captura los `album_id` antes y
    después de `refreshAlbums`. Si **todas** las canciones de un álbum viejo pasaron a un mismo álbum nuevo,
    inserta `album_moves(old, new)`. Sube la revisión.
  - `setAlias(db, bus, alias: string, artist: string): void`. Si `normalizeKey` de los dos coincide, error 400.
  - `removeAlias(db, bus, alias: string): void`. Las dos funciones registran `album_moves` igual que
    `editTracks`.
  - `exportEdits(db): LibraryEditsFile` y `importEdits(db, bus, file: LibraryEditsFile): void`. El archivo es
    `{ version: 1, edits, credits, versions, aliases }` con su schema zod `LibraryEditsFileSchema`. Importar
    reemplaza por clave y no borra lo que no viene.
  - Rutas admin:
    - `PATCH /api/admin/tracks` (body `EditTracksRequest`) → 204
    - `PUT /api/admin/artists/aliases` (body `{ alias, artist }`) → 204
    - `DELETE /api/admin/artists/aliases/:alias` → 204
    - `GET /api/admin/library-edits` → `LibraryEditsFile`
    - `POST /api/admin/library-edits` (body `LibraryEditsFile`) → 204

- [ ] **Step 1: Write the failing tests**

`edits.test.ts`:

- editar el álbum de las dos canciones de un álbum crea una fila en `album_moves` del id viejo al nuevo;
- editar el álbum de una sola de dos canciones no crea ninguna;
- `setAlias('Soda Stereo', 'soda stereo')` tira error;
- exportar y después importar en una base vacía deja el mismo catálogo efectivo.

`admin.test.ts`: `PATCH /api/admin/tracks` con `title` y dos `trackIds` → 400; con un `trackId` → 204 y el
catálogo muestra el título nuevo.

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run apps/server/test/library/edits.test.ts apps/server/test/http/admin.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement** según las interfaces de arriba. Cada operación va en una transacción
      (`BEGIN`/`COMMIT`/`ROLLBACK`, como `reconcile`).

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run apps/server`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add apps/server packages/shared/src/schemas.ts
git commit -m "feat: editar datos de canciones, unir artistas y exportar los arreglos"
```

---

### Task 5: Créditos al bajar y búsqueda en YouTube (server)

**Files:**

- Modify: `apps/server/src/downloads/queue.ts`, `apps/server/src/downloads/store.ts`,
  `apps/server/src/downloads/routes.ts`, `apps/server/src/downloads/ytdlp.ts`, `packages/shared/src/schemas.ts`
- Test: `apps/server/test/downloads/queue.test.ts`, `apps/server/test/http/downloads.test.ts`

**Interfaces:**

- Consumes: `EnqueueRequest.items[].credits/versionTags` (Task 2), tablas `track_credits`/`track_version` y
  columnas `yt_items.credits/version_tags` (Task 3).
- Produces:
  - `insertJob` guarda `credits` y `version_tags` de cada ítem como JSON, o NULL.
  - Al final de `finish(job)`, después de `scanScopes`, por cada ítem `done` con `file_path` y créditos o
    marcas: busca la canción por ruta (raíz más `rel_path`, con la misma normalización de rutas que usa el
    escaneo) y guarda créditos y marcas para su huella, **solo si esa huella no tiene filas propias** (los
    arreglos a mano ganan). Después corre `refreshAlbums` y sube la revisión.
  - `YtDlp.search(query: string, limit: number): Promise<YtDlpPreview>`: `ytsearch${limit}:${query}` con
    `PREVIEW_ARGS`, `kind: 'video'`, `title: 'Búsqueda: ' + query`.
  - `SearchRequestSchema = z.object({ query: z.string().trim().min(1).max(200) })`.
    `POST /api/admin/downloads/search` → `Preview`. Usa `limit` 20. Las entradas pasan por `analyzeEntries` y
    se ordenan oficiales primero, de forma estable.
  - Un `EnqueueRequest` con `kind: 'video'` y varios ítems baja todos, sin argumentos de álbum.

- [ ] **Step 1: Write the failing tests**

`queue.test.ts`, con el yt-dlp falso de `test/helpers/fakeYtDlp.ts`:

- un trabajo con un ítem con `credits: [main Fulana, original Soda Stereo]` deja, al terminar, esas filas en
  `track_credits` para la huella del archivo escaneado;
- si esa huella ya tenía créditos, no los pisa;
- `kind: 'video'` con 2 ítems baja los 2.

`downloads.test.ts`: `POST /api/admin/downloads/search` con `{ query: 'persiana' }` devuelve primero la
entrada oficial del falso, y `{ query: '' }` → 400.

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run apps/server/test/downloads apps/server/test/http/downloads.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement** según las interfaces de arriba. Hay que agregar `search` al falso de
      `test/helpers/fakeYtDlp.ts`.

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run apps/server`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add apps/server packages/shared/src/schemas.ts
git commit -m "feat: créditos detectados al bajar y búsqueda en youtube"
```

---

### Task 6: Registro de escuchas (shared + server)

**Files:**

- Create: `packages/shared/src/plays.ts`, `apps/server/src/library/plays.ts`
- Modify: `apps/server/src/http/adminRoutes.ts`, `apps/server/src/http/deviceRoutes.ts`,
  `packages/shared/src/schemas.ts`, `packages/shared/src/index.ts`
- Test: `packages/shared/test/plays.test.ts`, `apps/server/test/http/device.test.ts`,
  `apps/server/test/http/admin.test.ts`

**Interfaces:**

- Produces:
  - `playThresholdMs(durationMs: number): number` = `Math.min(30_000, durationMs / 2)`. Con duración 0 da
    30 000.
  - `class PlayTracker { constructor(onPlay: (p: { trackId: string; playedAt: number; msPlayed: number }) => void); update(s: { trackId: string | null; playing: boolean; durationMs: number }, now: number): void; flush(now: number): void }`
    - Suma el tiempo real que pasó con `playing` en la misma canción.
    - Al cambiar de canción, o con `flush`, emite si lo sumado ≥ `playThresholdMs`.
    - `playedAt` es el momento en que empezó a sonar esa canción.
    - Emite una sola vez por cada vez que suena la canción.
  - `PlayRequestSchema = z.object({ id: z.string().min(1).max(64), trackId: z.string(), playedAt: z.number().int(), msPlayed: z.number().int().min(0) })`.
  - `recordPlay(db, req: PlayRequest, source: string): void`. Busca la huella por `trackId` (404 si no
    existe). Hace `INSERT OR IGNORE` por `id`. **No** sube la revisión: las escuchas no cambian el catálogo.
  - Rutas: `POST /api/plays` (dispositivo, `source = 'device:' + deviceId`) y `POST /api/admin/plays`
    (`source = 'web'`). Las dos → 204.

- [ ] **Step 1: Write the failing tests**

`plays.test.ts`:

- 31 s sonando de una canción de 200 s y después cambiar de canción emite una escucha con
  `msPlayed ≈ 31000`;
- 10 s sonando no emite nada;
- pausar 60 s no suma tiempo;
- en una canción de 40 s alcanza con 20 s.

`device.test.ts`: el mismo `POST /api/plays` dos veces deja una sola fila; con un `trackId` inexistente → 404.

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run packages/shared/test/plays.test.ts apps/server/test/http`
Expected: FAIL.

- [ ] **Step 3: Implement** según las interfaces de arriba.

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run packages/shared apps/server`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/shared apps/server
git commit -m "feat: registro de escuchas para las estadísticas"
```

---

### Task 7: Agrupación por artista compartida (shared)

**Files:**

- Create: `packages/shared/src/artists.ts`
- Modify: `packages/shared/src/index.ts`
- Test: `packages/shared/test/artists.test.ts`

**Interfaces:**

- Consumes: `Track.credits`, `Track.versionTags` (Task 1) y `VARIOUS_ARTISTS`.
- Produces:
  - `interface ArtistSections { songs: string[]; remixes: string[]; versions: string[]; covers: string[]; appearsIn: string[] }`
    (ids de canción, en el orden del catálogo).
  - `interface ArtistIndexEntry { name: string; albumIds: string[]; coverId: string | null; sections: ArtistSections; playIds: string[] }`,
    con `playIds = songs ∪ covers`.
  - `buildArtistIndex(catalog: Pick<Catalog, 'albums' | 'tracks'>): ArtistIndexEntry[]`, ordenado con
    `localeCompare(…, 'es')`.

**Reglas:**

- Créditos de una canción: `track.credits ?? [{ name: track.artist, role: 'main' }]`.
- Si el álbum no es de "Varios artistas", su artista también cuenta como `main` de cada canción.
- Secciones, según la tabla del spec:
  - songs: `main` sin `remix` ni `cover`;
  - remixes: `main` u `original` con `remix`;
  - versions: `original` con `cover`;
  - covers: `main` con `cover`;
  - appearsIn: `featured` o `remixer`.
- Las claves se comparan con `normalizeKey` y el nombre que se muestra es el primero que aparece.
- `albumIds` son los álbumes de las canciones de songs y covers.
- Un artista sin ninguna canción no aparece.

- [ ] **Step 1: Write the failing test**

Con el catálogo de ejemplo (Soda Stereo con dos canciones propias, un remix por DJ Kolo, un cover de Fulana con
original Soda Stereo y una canción de Daft Punk feat. Pharrell):

- Soda Stereo tiene `songs.length === 2`, `remixes.length === 1` y `versions.length === 1`;
- Fulana tiene `covers.length === 1`;
- DJ Kolo y Pharrell Williams solo tienen `appearsIn`;
- "SODA STEREO" en otra canción se suma a la misma entrada;
- en un álbum de "Varios artistas", "Varios artistas" no aparece como artista con canciones si todas tienen
  artista propio. Igual que hoy: cada canción cuenta para su artista.

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run packages/shared/test/artists.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement** según las reglas de arriba.

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run packages/shared`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/shared
git commit -m "feat: agrupación por artista con remixes, covers y apariciones"
```

---

### Task 8: Web — página de artista, unir artistas, editar datos y respaldo

**Files:**

- Create: `apps/web/src/pages/ArtistPage.tsx`, `apps/web/src/components/EditTracksDialog.tsx`,
  `apps/web/src/components/VersionBadges.tsx`
- Modify: `apps/web/src/App.tsx` (ruta `biblioteca/artistas/:name`), `apps/web/src/pages/ArtistsPage.tsx`,
  `apps/web/src/components/TrackTable.tsx`, `apps/web/src/components/TrackMenu.tsx`,
  `apps/web/src/pages/SettingsPage.tsx`, `apps/web/src/api/client.ts`, `apps/web/src/styles.css`
- Test: `apps/web/test/artist.test.tsx`, `apps/web/test/editTracks.test.tsx`, `apps/web/test/library.test.tsx`

**Interfaces:**

- Consumes: `buildArtistIndex` (Task 7); rutas de la Task 4.
- Produces:
  - En `api`: `editTracks(req)`, `setAlias(alias, artist)`, `removeAlias(alias)`, `exportEdits()`,
    `importEdits(file)`.
  - `<VersionBadges track={Track} />`:
    - un chip por cada marca de `KNOWN_VERSION_TAGS`, con estas etiquetas: Remix, Cover, En vivo, Acústico,
      Sped up, Slowed, Nightcore, Instrumental, Karaoke, Demo, Extended, Radio edit, Unplugged;
    - si hay `original`, el texto "cover de {original}";
    - si hay `remixer`, "remix de {remixer}".

**Pantallas:**

- `ArtistsPage`:
  - lista `buildArtistIndex`;
  - cada fila enlaza a `/biblioteca/artistas/:name` (nombre codificado con `encodeURIComponent`);
  - el subtítulo dice "N canciones · M álbumes" con `songs + covers`.
- `ArtistPage`:
  - encabezado con portada, nombre, Reproducir y Aleatorio (sobre `playIds`);
  - las secciones no vacías, con estos títulos: "Canciones", "Remixes", "Versiones de otros", "Covers",
    "Aparece en". Cada una es un `TrackTable` con su botón de reproducir;
  - un botón "Unir con…" abre un selector de los demás artistas y llama a `setAlias(name, elegido)`;
  - si el artista resultó de un alias, muestra "Incluye: X" con un botón "Separar" que llama a `removeAlias`.
    Los alias salen de `exportEdits().aliases`.
- `TrackTable`:
  - muestra `VersionBadges` junto al título;
  - permite selección múltiple, que ya existe para "Agregar a lista…". Si no existe, se agrega con casillas.
- "Editar datos…" está en `TrackMenu` y en la barra de selección, y abre `EditTracksDialog`.
- `EditTracksDialog`:
  - campos: título (solo con una canción), artista principal, álbum, artista del álbum, marcas como casillas,
    y créditos extra (filas nombre + rol: Artista original, Remixer, Invitado, con agregar y quitar);
  - con varias canciones, un campo vacío se ignora y solo se manda lo que se tocó;
  - Guardar llama a `editTracks` e invalida el catálogo.
- En Ajustes, sección "Arreglos de la biblioteca":
  - "Exportar" descarga `dontstopmenow-arreglos.json`;
  - "Importar" lee el archivo, lo valida con `LibraryEditsFileSchema` y llama a `importEdits`.

- [ ] **Step 1: Write the failing tests**

`artist.test.tsx`, con el catálogo de ejemplo de la Task 7 servido por el mock de `test/utils.tsx`:

- `/biblioteca/artistas/Soda%20Stereo` muestra los encabezados "Canciones", "Remixes" y "Versiones de otros",
  y no muestra "Covers";
- "Unir con…" → elegir "Fulana" llama `PUT /api/admin/artists/aliases` con
  `{ alias: 'Soda Stereo', artist: 'Fulana' }`.

`editTracks.test.tsx`:

- con dos canciones seleccionadas, el campo título está deshabilitado;
- cambiar solo el álbum manda `{ trackIds: [a, b], album: 'Clásicos' }`, sin otras claves.

`library.test.tsx`: la fila de artista enlaza a `/biblioteca/artistas/Soda%20Stereo`.

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run apps/web`
Expected: FAIL en los tests nuevos.

- [ ] **Step 3: Implement** según lo de arriba, con los estilos actuales (`styles.css`, `.badge`, `PageHeader`).

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run apps/web`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add apps/web
git commit -m "feat: página de artista, unir artistas y editar datos en la web"
```

---

### Task 9: Web — descargas con créditos, búsqueda, escuchas y listas

**Files:**

- Modify: `apps/web/src/components/PreviewTable.tsx`, `apps/web/src/pages/DownloadPage.tsx`,
  `apps/web/src/api/client.ts`, `apps/web/src/player/PlayerContext.tsx` (o donde se crea el `Player`),
  `apps/web/src/styles.css`
- Test: `apps/web/test/download.test.tsx`, `apps/web/test/playback.test.tsx`,
  `apps/web/test/addToPlaylist.test.tsx`

**Interfaces:**

- Consumes: `AnalyzedEntry.credits/official` (Task 2), `POST /api/admin/downloads/search` (Task 5),
  `PlayTracker` y `POST /api/admin/plays` (Task 6).
- Produces:
  - En `api`: `search(query) => Preview` y `recordPlay(req: PlayRequest)`.

**Cambios:**

- `PreviewTable`:
  - chip "Oficial" cuando `official`, y `VersionBadges` de la Task 8 con los créditos de la entrada;
  - un botón "Créditos" por fila abre un editor en línea igual a la parte de créditos de `EditTracksDialog`
    (extraerla como componente `CreditsEditor` y reusarla);
  - si tiene la marca `cover` y no hay `original`, el editor se abre con una fila "Artista original" vacía
    resaltada;
  - al encolar, cada ítem manda `credits` y `versionTags`.
- `DownloadPage`:
  - campo "Buscar en YouTube" con botón "Buscar" junto al del link;
  - el resultado se muestra en la misma `PreviewTable`, con un título "Resultados para «…»";
  - se encola como `kind: 'video'`.
- Escuchas en la web:
  - un `PlayTracker` alimentado desde el snapshot del `Player` en cada cambio;
  - `flush` en `pagehide`;
  - `onPlay` llama a `api.recordPlay` con `id: crypto.randomUUID()`;
  - los errores se ignoran (solo se loguean).
- Listas:
  - test del flujo "Agregar a lista…" → "Nueva lista" → nombre → crear. Tiene que llamar
    `POST /api/admin/playlists` con `type: 'manual'`, el nombre y los `trackIds`, y la lista nueva tiene que
    aparecer;
  - si el test falla, arreglar la causa en `AddToPlaylistDialog.tsx`. Si pasa, queda como test de regresión.

- [ ] **Step 1: Write the failing tests**

`download.test.tsx`:

- una vista previa con un remix muestra la fila desmarcada y el chip "Remix";
- una entrada `official` muestra "Oficial";
- buscar "persiana" llama `POST /api/admin/downloads/search` con `{ query: 'persiana' }` y muestra los
  resultados;
- encolar manda `credits` en cada ítem.

`playback.test.tsx`: con un reloj falso, 31 s sonando y después siguiente → un `POST /api/admin/plays`.

`addToPlaylist.test.tsx`: el flujo de arriba.

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run apps/web`
Expected: FAIL en los tests nuevos. El de listas puede pasar: anotar el resultado.

- [ ] **Step 3: Implement** según lo de arriba.

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run apps/web` y después `npm run build -w @dsmn/web`
Expected: PASS y build sin errores.

- [ ] **Step 5: Commit**

```bash
git add apps/web
git commit -m "feat: búsqueda en youtube, créditos en la vista previa y registro de escuchas en la web"
```

---

### Task 10: App — secciones del artista, marcas, álbumes movidos y escuchas

**Files:**

- Modify: `apps/mobile/src/core/library.ts`, `apps/mobile/app/artista/[name].tsx`,
  `apps/mobile/src/components/TrackRow.tsx`,
  `apps/mobile/src/core/pending.ts`, `apps/mobile/src/core/http.ts`, `apps/mobile/src/core/store.ts`,
  `apps/mobile/src/core/player/controller.ts`, `apps/mobile/src/state/AppContext.tsx`
- Test: `apps/mobile/test/library.test.ts`, `apps/mobile/test/pending.test.ts`, `apps/mobile/test/store.test.ts`,
  `apps/mobile/test/player.test.ts`

**Interfaces:**

- Consumes: `buildArtistIndex` (Task 7), `Catalog.albumMoves` (Task 3), `PlayTracker` y `POST /api/plays`
  (Task 6).
- Produces:
  - `ArtistEntry` pasa a ser `ArtistIndexEntry`, y `libraryView(...).artists` usa `buildArtistIndex`.
    `trackIds` se reemplaza por `playIds` en todos los usos (`grep -rn "trackIds" apps/mobile/app apps/mobile/src`
    filtrando los de artista).
  - `PendingChange` suma `{ kind: 'play'; id: string; trackId: string; playedAt: number; msPlayed: number }`.
    `changeRequest` la manda como `POST /api/plays`, y un 404 la descarta (ya lo hace `flushPending` con los 4xx).
  - `LocalStore.applyAlbumMoves(moves: Record<string, string>): void`: reemplaza en `selection` cada
    `{ kind: 'album', id: old }` por `new` sin duplicar. Se llama al guardar un catálogo nuevo.
  - `PlayerController` alimenta un `PlayTracker` con cada cambio de snapshot y hace `flush` cuando la app pasa
    a segundo plano (`AppState`). `onPlay` encola el cambio `play` con `id` aleatorio. La vista previa de 30 s
    (`usePreview`) no pasa por el controller, así que no cuenta.

**Pantallas:**

- `artista/[name].tsx`:
  - las secciones con los mismos títulos que la web, cada una con su `TrackRow` y un botón de reproducir;
  - Reproducir y Aleatorio usan `playIds`;
  - los álbumes horizontales siguen igual.
- `TrackRow` muestra en una línea chica las marcas y "cover de X" / "remix de X", con las mismas etiquetas que
  `VersionBadges`. Extraer `versionLabel(tag)` a `packages/shared/src/credits.ts` para no duplicar las
  etiquetas entre web y app.

- [ ] **Step 1: Write the failing tests**

- `library.test.ts`: con el catálogo de ejemplo de la Task 7, `libraryView(...).artists` tiene Soda Stereo
  con `sections.remixes.length === 1`.
- `pending.test.ts`: `changeRequest({ kind: 'play', … })` da `POST /api/plays` con
  `{ id, trackId, playedAt, msPlayed }`, y un 404 al mandarla la saca de la cola.
- `store.test.ts`: con la selección `[album A, album B]` y `applyAlbumMoves({ A: 'B' })` queda `[album B]`;
  con `{ A: 'C' }` queda `[album C, album B]`.
- `player.test.ts`: 31 s sonando y después siguiente encola un cambio `play`.

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run apps/mobile`
Expected: FAIL en los tests nuevos.

- [ ] **Step 3: Implement** según lo de arriba.

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run apps/mobile` y después `npm run export:android -w @dsmn/mobile`
Expected: PASS y export con exit 0.

- [ ] **Step 5: Commit**

```bash
git add apps/mobile packages/shared/src/credits.ts
git commit -m "feat: secciones del artista, marcas de versión y escuchas en la app"
```

---

### Task 11: Verificación de punta a punta

- [ ] **Step 1: Correr todo**

Run: `npx vitest run`, `npm run typecheck`, `npm run lint` y Prettier `--check` sobre los archivos tocados.
Expected: todo limpio.

- [ ] **Step 2: Probar a mano contra el servidor de prueba (puerto 4848)**

Agregar temporalmente `dsmn-server-prueba` a `.claude/launch.json`, compilar la web y levantarlo. En el
navegador del panel:

1. buscar "persiana americana" y ver los oficiales primero y los remixes desmarcados;
2. bajar un cover, completar el original y comprobar que aparece en la página de los dos artistas;
3. unir dos artistas y separarlos;
4. editar el álbum de varias canciones;
5. exportar e importar los arreglos;
6. reproducir más de 30 s y comprobar la fila en `plays` con una consulta de solo lectura a la base de prueba;
7. Agregar a lista… → Nueva lista.

Sacar capturas como prueba.

- [ ] **Step 3: Probar la app en la tablet**

Con el APK de prueba (`export:android` o una build de desarrollo), vincular al servidor de prueba y revisar:
secciones del artista, marcas, que la escucha llegue después de sincronizar, y que un álbum marcado siga marcado
después de editarlo en la web.

- [ ] **Step 4: Limpiar**

Quitar la entrada temporal de `.claude/launch.json`, frenar el servidor de prueba y dejar `git status` solo
con los cambios del proyecto.
