# App: limpieza automática, listas fáciles, navegación y animaciones — Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Que la app del celular quite sola lo que no se escucha hace tiempo (y avise), que armar listas sea rápido, y que navegar entre pantallas sea más fluido y animado.

**Architecture:** El celular empieza a guardar la última escucha por canción y cuándo se marcó cada álbum o lista (`LocalStore`). Una función pura (`planCleanup`) decide qué desmarcar; `runSync` la aplica antes de calcular el plan, así la misma sincronización borra los archivos. La UI suma un aviso, una sección en Ajustes, acciones para listas y navegación, y animaciones con `Animated`/`LayoutAnimation` de React Native.

**Tech Stack:** Expo 58, expo-router (Stack nativo), React Native 0.88, expo-sqlite (en tests `node:sqlite` vía `sqliteDb()`), vitest.

**Spec:** `docs/superpowers/specs/2026-12-26-app-limpieza-listas-navegacion-design.md`

## Global Constraints

- Solo cambia `apps/mobile` (nada de web ni servidor; `packages/shared` solo si hace falta un tipo, y no hace falta).
- Sin dependencias nativas nuevas: `Animated`, `LayoutAnimation` y la opción `animation` del `Stack`.
- Todo movimiento respeta "reducir movimiento" de Android: con la opción activa, sin animación.
- Plazos: Nunca / 30 / 60 / 90 / 180 días. Apagada de entrada (Nunca). "Incluir listas" apagado de entrada.
- Favoritas (`kind: 'favorites'`) nunca se quitan. Nunca se quita lo que contiene la canción que suena.
- Historial de lo quitado: los últimos 20.
- Textos en español rioplatense, como el resto de la app. Comentarios y nombres en español.
- Verificación: la lógica con vitest (`npx vitest run --project mobile`, desde la raíz). Las pantallas no tienen tests (el proyecto mobile corre en `node`): se verifican con `npm run typecheck`, `npm run lint` y que el bundle de Android compile (`npm run export:android -w apps/mobile`).
- Commits: en español, `feat:`/`fix:`/`test:`, terminando en `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. `git add` de los archivos de la tarea, nada más.

## Review Focus

1. Lo marcado antes de esta versión no debe quitarse en la primera sincronización: toma la fecha de la actualización (test en Task 1).
2. Una canción escuchada desde Favoritas o desde una lista cuenta para su álbum (la regla mira las canciones, no desde dónde sonó) (test en Task 2).
3. `replaceSelection` (lo usa `runSync` para podar) no debe reiniciar las fechas de marcado (test en Task 1).
4. "Volver a marcar" pone la fecha de ahora: no se quita de nuevo en la siguiente sincronización (test en Task 3).
5. Un álbum que ya no existe en el catálogo no aparece en el historial ni rompe la limpieza (test en Task 2).

---

### Task 1: El celular guarda escuchas y fechas de marcado

**Files:**

- Modify: `apps/mobile/src/core/store.ts`
- Modify: `apps/mobile/src/core/player/controller.ts`
- Test: `apps/mobile/test/store.test.ts`, `apps/mobile/test/player.test.ts`

**Interfaces:**

- Produces:
  - `new LocalStore(db: SqlDb, now: () => number = Date.now)`
  - `store.recordPlay(trackId: string, at: number): void` — guarda la mayor fecha por canción (tabla `plays (track_id TEXT PRIMARY KEY, last_played_at INTEGER NOT NULL)`).
  - `store.lastPlays(): Map<string, number>`
  - `store.selectionMarks(): Map<string, number>` — clave `` `${kind}:${id}` ``.
  - `setSelected(sel, true)` guarda `marked_at = now()`; volver a marcar algo ya marcado actualiza la fecha.
  - `replaceSelection` conserva el `marked_at` de lo que ya estaba; lo nuevo toma `now()`.
- `deleteAll`/desvincular: no borra `plays` (son del celular, no del servidor).

- [ ] **Step 1: Tests que fallan** en `store.test.ts`:

```ts
it('guarda la última escucha de cada canción', () => {
  const store = new LocalStore(sqliteDb());
  store.recordPlay('t1', 1000);
  store.recordPlay('t1', 500);
  store.recordPlay('t2', 2000);
  expect(store.lastPlays()).toEqual(
    new Map([
      ['t1', 1000],
      ['t2', 2000],
    ]),
  );
});

it('marcar guarda la fecha y podar no la reinicia', () => {
  let now = 1000;
  const store = new LocalStore(sqliteDb(), () => now);
  store.setSelected({ kind: 'album', id: 'al1' }, true);
  now = 5000;
  store.replaceSelection([
    { kind: 'album', id: 'al1' },
    { kind: 'playlist', id: 'p1' },
  ]);
  expect(store.selectionMarks()).toEqual(
    new Map([
      ['album:al1', 1000],
      ['playlist:p1', 5000],
    ]),
  );
});

it('lo marcado antes de esta versión toma la fecha de la actualización', () => {
  const db = new DatabaseSync(':memory:');
  db.exec(`CREATE TABLE selection (kind TEXT NOT NULL, id TEXT NOT NULL, position INTEGER NOT NULL,
           PRIMARY KEY (kind, id)); INSERT INTO selection VALUES ('album', 'al1', 0);`);
  const store = new LocalStore(sqliteDb(db), () => 7777);
  expect(store.selectionMarks()).toEqual(new Map([['album:al1', 7777]]));
});
```

Y en `player.test.ts`, dentro de `describe('escuchas')`: `'una escucha que cuenta queda guardada en el celular'` — mismo arranque que `'31 s sonando y después siguiente encola una escucha'`, y `expect(store.lastPlays().get('t1')).toBe(5000)`.

- [ ] **Step 2: Correr y ver que fallan**

Run: `npx vitest run --project mobile apps/mobile/test/store.test.ts apps/mobile/test/player.test.ts`
Expected: FAIL (`recordPlay`/`selectionMarks` no existen).

- [ ] **Step 3: Implementar** en `store.ts`: tabla `plays` en `SCHEMA`; columna `marked_at INTEGER` en `selection` agregada con `ALTER TABLE` si `PRAGMA table_info(selection)` no la tiene, seguida de `UPDATE selection SET marked_at = ? WHERE marked_at IS NULL` con `now()`. En `controller.ts`, el callback de `PlayTracker` llama también `deps.store.recordPlay(play.trackId, play.playedAt)`.

- [ ] **Step 4: Correr y ver que pasan** (mismo comando). Expected: PASS.

- [ ] **Step 5: Commit** — `feat: el celular guarda la última escucha y cuándo se marcó cada cosa`

---

### Task 2: La regla de limpieza

**Files:**

- Create: `apps/mobile/src/core/cleanup.ts`
- Test: `apps/mobile/test/cleanup.test.ts`

**Interfaces:**

- Consumes: `Selection` (`@dsmn/shared`), mapas de Task 1.
- Produces:

```ts
export const CLEANUP_DAYS = [30, 60, 90, 180] as const;
export interface CleanupSettings {
  days: number | null;
  includePlaylists: boolean;
}
export const DEFAULT_CLEANUP: CleanupSettings = { days: null, includePlaylists: false };
export interface CleanupEntry {
  kind: 'album' | 'playlist';
  id: string;
  name: string;
  removedAt: number;
}
export interface CleanupInput {
  catalog: Catalog;
  selection: Selection[];
  marks: Map<string, number>;
  lastPlays: Map<string, number>;
  settings: CleanupSettings;
  now: number;
  protectedTrackIds: Set<string>;
}
/** Lo que hay que desmarcar, con nombre (título del álbum o nombre de la lista) y removedAt = now. */
export function planCleanup(input: CleanupInput): CleanupEntry[];
```

Regla: con `days === null`, nada. Se evalúan `album` siempre y `playlist` solo con `includePlaylists`; `favorites` nunca. Actividad = máximo entre la marca (si falta, `now`) y la última escucha de cualquiera de sus `trackIds`. Se quita si `now - actividad > days * 86_400_000`. Se saltea si no está en el catálogo o si contiene una canción protegida.

- [ ] **Step 1: Tests que fallan** (`makeCatalog()` de `helpers.ts`: `al1` = t1,t2; `p1` = t2,t3; `DAY = 86_400_000`; base: `settings {days: 30, includePlaylists: false}`, `now = 100 * DAY`, todo marcado en `0`):
  - `'apagada no quita nada'` — `days: null` → `[]`.
  - `'quita el álbum sin escuchas pasado el plazo'` → `[{ kind: 'album', id: 'al1', name: 'Disco', removedAt: 100 * DAY }]`.
  - `'una escucha reciente de cualquier canción lo salva'` — `lastPlays t2 = 90 * DAY` → `[]` (t2 suena desde una lista: igual cuenta para el álbum).
  - `'lo recién marcado no se quita'` — marca `al1 = 80 * DAY` → `[]`.
  - `'las listas solo con la opción'` — `p1` marcada: sin opción → solo `al1`; con opción → `al1` y `p1` (`name: 'Lista'`).
  - `'favoritas nunca'` — selección `{kind:'favorites', id:'x'}` → `[]`.
  - `'no quita lo que tiene la canción que suena'` — `protectedTrackIds {t1}` → `[]`.
  - `'ignora lo que ya no está en el catálogo'` — selección `{album, 'zz'}` → `[]`.
  - `'justo en el plazo no se quita'` — `now = 30 * DAY` → `[]`.

- [ ] **Step 2: Correr y ver que fallan**

Run: `npx vitest run --project mobile apps/mobile/test/cleanup.test.ts`
Expected: FAIL (módulo no existe).

- [ ] **Step 3: Implementar `planCleanup`** en `cleanup.ts`.
- [ ] **Step 4: Correr y ver que pasan** (mismo comando). Expected: PASS.
- [ ] **Step 5: Commit** — `feat: regla para quitar del celular lo que no se escucha hace tiempo`

---

### Task 3: La sincronización aplica la limpieza y la recuerda

**Files:**

- Modify: `apps/mobile/src/core/store.ts`, `apps/mobile/src/core/syncEngine.ts`
- Test: `apps/mobile/test/syncEngine.test.ts`, `apps/mobile/test/store.test.ts`

**Interfaces:**

- Consumes: `planCleanup`, `CleanupSettings`, `CleanupEntry`, `DEFAULT_CLEANUP` (Task 2); `lastPlays`, `selectionMarks` (Task 1).
- Produces:
  - `store.getCleanupSettings(): CleanupSettings` / `store.setCleanupSettings(s: CleanupSettings): void` (setting `cleanup`, JSON).
  - `store.cleanupHistory(): CleanupEntry[]` (más reciente primero) / `store.addCleanupHistory(entries: CleanupEntry[]): void` (se queda con 20) / `store.forgetCleanup(kind, id): void`.
  - `SyncReport.cleaned: CleanupEntry[]` (siempre presente; `[]` si nada).
  - `SyncDeps.now?: () => number` (por defecto `Date.now`).
- En `runSync`, después de guardar el catálogo y antes de `computeSyncPlan`: `planCleanup` con `protectedTrackIds`; por cada entrada `store.setSelected(sel, false)`; `addCleanupHistory`; `report.cleaned`.

- [ ] **Step 1: Tests que fallan** en `syncEngine.test.ts` (usa `setup()`; reloj del store y de `run` controlados):
  - `'quita lo que no se escucha y borra sus archivos en la misma sincronización'` — `al1` marcado en 0 y bajado; `setCleanupSettings({days: 30, includePlaylists: false})`; correr con `now = () => 31 * DAY` → `report.cleaned` tiene `al1`, `report.deleted === 2`, `getSelection()` vacío, `cleanupHistory()[0].id === 'al1'`.
  - `'volver a marcar no se quita en la siguiente'` — después de lo anterior, `setSelected(al1, true)` con reloj del store en `31 * DAY`, correr con `now = 32 * DAY` → `report.cleaned` vacío.
  - `'no quita lo protegido'` — con `protectedTrackIds: new Set(['t1'])` → `cleaned` vacío.

  En `store.test.ts`: `'el historial guarda los últimos 20, el más reciente primero'` (agregar 25 de a uno → 20, el primero es el último agregado) y `'la limpieza arranca apagada'` (`getCleanupSettings()` igual a `DEFAULT_CLEANUP`).

- [ ] **Step 2: Correr y ver que fallan**

Run: `npx vitest run --project mobile apps/mobile/test/syncEngine.test.ts apps/mobile/test/store.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implementar** los métodos del store y el paso en `runSync`.
- [ ] **Step 4: Correr toda la suite mobile**

Run: `npx vitest run --project mobile`
Expected: PASS (los tests viejos de `runSync` usan `toMatchObject`, no se rompen por `cleaned`).

- [ ] **Step 5: Commit** — `feat: la sincronización quita lo que no escuchás y lo anota`

---

### Task 4: La limpieza en la app: Ajustes y aviso

**Files:**

- Modify: `apps/mobile/src/state/AppContext.tsx`, `apps/mobile/app/(tabs)/ajustes.tsx`, `apps/mobile/app/(tabs)/_layout.tsx`, `apps/mobile/src/core/text.ts`
- Create: `apps/mobile/src/components/CleanupNotice.tsx`
- Test: `apps/mobile/test/text.test.ts`

**Interfaces:**

- Consumes: Task 3.
- Produces en `AppValue`: `cleanup: CleanupSettings`, `setCleanup(s: CleanupSettings): void`, `cleanupHistory: CleanupEntry[]`, `remark(entries: CleanupEntry[]): void` (marca cada una de nuevo y la saca del historial).
- `cleanupNotice(entries: CleanupEntry[], days: number): string` en `text.ts`.

- [ ] **Step 1: Tests que fallan** en `text.test.ts`:

```ts
expect(cleanupNotice([album('Disco')], 60)).toBe('Se quitó «Disco»: no lo escuchabas hace 60 días');
expect(cleanupNotice([album('A'), album('B'), list('L')], 30)).toBe(
  'Se quitaron 2 álbumes y 1 lista que no escuchabas hace 30 días',
);
expect(cleanupNotice([list('L1'), list('L2')], 90)).toBe(
  'Se quitaron 2 listas que no escuchabas hace 90 días',
);
```

- [ ] **Step 2: Correr y ver que fallan** — `npx vitest run --project mobile apps/mobile/test/text.test.ts` → FAIL.
- [ ] **Step 3: Implementar** `cleanupNotice`; `AppContext` (lee settings e historial del store en `read()`, `remark` usa `store.setSelected(sel, true)` + `forgetCleanup` + `reload`).
  - **Ajustes**, nueva sección "Limpieza automática":
    - fila de opciones "Quitar lo que no escucho hace": Nunca · 30 · 60 · 90 · 180 días;
    - interruptor "Incluir listas", deshabilitado con Nunca;
    - texto "Favoritas nunca se quitan. Lo quitado sigue en la compu.";
    - "Quitado últimamente": cada entrada con nombre, fecha y "Volver a marcar".
  - **`CleanupNotice`**, en el layout de pestañas encima del mini reproductor:
    - aparece cuando `sync.report?.cleaned.length > 0`, con el texto de `cleanupNotice` y "Volver a marcar", que llama `remark(cleaned)` y después `startSync()`;
    - se va a los 8 s o al tocar ✕;
    - entra y sale deslizándose: `Animated.timing` sobre `translateY`, sin animación con reducir movimiento (lo da `useReduceMotion` de Task 5 si ya existe; si esta tarea va antes, `AccessibilityInfo.isReduceMotionEnabled` directo, y Task 5 lo unifica).
- [ ] **Step 4: Verificar** — `npx vitest run --project mobile apps/mobile/test/text.test.ts` → PASS; `npm run typecheck` y `npm run lint` → sin errores.
- [ ] **Step 5: Commit** — `feat: opción de limpieza automática en Ajustes y aviso al quitar`

---

### Task 5: Movimiento base y transiciones

**Files:**

- Create: `apps/mobile/src/ui/motion.ts`, `apps/mobile/src/ui/PressableScale.tsx`
- Modify: `apps/mobile/app/_layout.tsx`, `apps/mobile/src/components/TrackActions.tsx`, `apps/mobile/src/components/CleanupNotice.tsx`, `apps/mobile/src/components/TrackRow.tsx`, `apps/mobile/src/ui/Button.tsx` (o donde viva `Button`)
- Test: ninguno (UI); verificación por typecheck, lint y bundle.

**Interfaces:**

- Produces:
  - `useReduceMotion(): boolean` — lee `AccessibilityInfo.isReduceMotionEnabled()` y escucha `reduceMotionChanged`.
  - `animateLayout(reduce: boolean): void` — `LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut)` salvo con `reduce`.
  - `<PressableScale>`: mismas props que `Pressable`; al apretar escala a `0.97` con `Animated.spring` (`useNativeDriver: true`), sin escala con reducir movimiento.
- `_layout.tsx`: `screenOptions.animation = reduce ? 'none' : 'slide_from_right'`; `reproductor` con `animation: reduce ? 'none' : 'slide_from_bottom'`.
- `TrackActions` y `CleanupNotice` usan `useReduceMotion` en vez de su propio efecto.
- `TrackRow` (la parte principal) y `Button` usan `PressableScale`.

- [ ] **Step 1: Implementar** lo anterior.
- [ ] **Step 2: Verificar** — `npm run typecheck`, `npm run lint` → sin errores; `npm run export:android -w apps/mobile` → termina sin errores.
- [ ] **Step 3: Commit** — `feat: transiciones entre pantallas y botones que responden al toque`

---

### Task 6: Agregar a lista desde álbum y reproductor, y navegación nueva

**Files:**

- Modify: `apps/mobile/src/core/library.ts`, `apps/mobile/src/components/TrackActions.tsx`, `apps/mobile/app/album/[id].tsx`, `apps/mobile/app/reproductor.tsx`, `apps/mobile/app/previa/[kind]/[id].tsx`
- Test: `apps/mobile/test/library.test.ts`

**Interfaces:**

- Produces en `library.ts`:
  - `artistPageFor(track: Track, view: LibraryView): string | null` — la lógica que hoy es `artistOf` en `TrackActions.tsx` (que pasa a usarla).
  - `moreFromArtist(view: LibraryView, album: Album): Album[]` — otros álbumes descargados cuyo `artist` coincide por `normalizeKey`, sin el propio, ordenados por año (nulos al final) y título.

- [ ] **Step 1: Tests que fallan** en `library.test.ts`:
  - `'artistPageFor prefiere un artista principal con página'` y `'sin principal con página, cualquiera donde aparezca'` (mover a `library.test.ts` lo que ya cubra `artistOf`, si hay).
  - `'moreFromArtist trae los otros álbumes del mismo artista'` — tres álbumes, dos de "Artista" y uno de "artista " (misma clave) y uno de otro → devuelve los otros dos del mismo, sin el propio.
- [ ] **Step 2: Correr y ver que fallan** — `npx vitest run --project mobile apps/mobile/test/library.test.ts` → FAIL.
- [ ] **Step 3: Implementar** las funciones, y en pantallas:
  - **Álbum:**
    - botón "Agregar a lista…" junto a `PlayButtons`, que abre `AddToList` con las canciones del álbum;
    - al final, sección "Más de {artista}" con portadas que llevan a `/album/[id]` (oculta si está vacía).
  - **Reproductor:**
    - el nombre del artista es tocable y lleva a `/artista/[name]` con `artistPageFor` (si es null, no se puede tocar);
    - el lugar vacío del encabezado pasa a ser un botón "⋯" que abre `TrackActions` con la canción que suena.
  - **Vista previa:** si el álbum o la lista tiene canciones descargadas (`libraryView`), botón "Abrir en la biblioteca" que lleva a `/album/[id]` o `/lista/[id]`.
- [ ] **Step 4: Verificar** — test → PASS; `npm run typecheck`, `npm run lint` → sin errores.
- [ ] **Step 5: Commit** — `feat: agregar álbumes a listas, menú en el reproductor y más enlaces entre pantallas`

---

### Task 7: Elegir varias canciones

**Files:**

- Create: `apps/mobile/src/state/usePicker.ts`, `apps/mobile/src/components/PickBar.tsx`
- Modify: `apps/mobile/src/components/TrackRow.tsx`, `apps/mobile/src/components/TrackActions.tsx`, `apps/mobile/app/(tabs)/index.tsx`, `apps/mobile/app/album/[id].tsx`, `apps/mobile/app/artista/[name].tsx`, `apps/mobile/app/lista/[id].tsx`
- Test: `apps/mobile/test/picker.test.ts`

**Interfaces:**

- Produces:
  - `togglePicked(ids: string[], id: string): string[]` (exportada de `usePicker.ts`, pura): agrega al final o quita, sin duplicados.
  - `usePicker(): { picking: boolean; picked: string[]; start(firstId: string): void; toggle(id: string): void; clear(): void }`.
  - `TrackRow` props nuevas: `picking?: boolean`, `picked?: boolean`. Con `picking`, tocar la fila llama `onPress` (la pantalla decide: `toggle`), muestra un círculo marcado o vacío en lugar del número o la portada, y oculta "⋯".
  - `TrackActions` prop nueva `onPickMany?: (track: Track) => void`: con ella aparece "Elegir varias".
  - `<PickBar count trackIds onClear />`: barra fija abajo con "Agregar a lista (N)" (abre `AddToList`), "Agregar a la cola" (`player.enqueue`, o el nombre que use el reproductor para "Agregar a la cola") y "Cancelar". Con `count === 0` se cierra el modo.
  - El botón atrás de Android con `picking` cancela la selección (`BackHandler`).

- [ ] **Step 1: Test que falla** — `togglePicked(['a','b'],'c')` → `['a','b','c']`; `togglePicked(['a','b','c'],'b')` → `['a','c']`; `togglePicked(['a'],'a')` → `[]`.
- [ ] **Step 2: Correr y ver que falla** — `npx vitest run --project mobile apps/mobile/test/picker.test.ts` → FAIL.
- [ ] **Step 3: Implementar** y conectar en las cuatro pantallas (Biblioteca › Canciones, álbum, artista, lista).
- [ ] **Step 4: Verificar** — test → PASS; typecheck y lint → sin errores.
- [ ] **Step 5: Commit** — `feat: elegir varias canciones para agregarlas a una lista o a la cola`

---

### Task 8: "Agregar canciones" dentro de una lista

**Files:**

- Modify: `apps/mobile/src/core/library.ts`, `apps/mobile/app/lista/[id].tsx`
- Create: `apps/mobile/src/components/AddSongsSheet.tsx`
- Test: `apps/mobile/test/library.test.ts`

**Interfaces:**

- Produces: `searchTracks(catalog: Catalog, query: string, exclude: Set<string>, limit = 200): Track[]` — busca en toda la música de la compu (no solo lo descargado) por título, artista y álbum con `searchKey`; consulta vacía → `[]`; una por huella (`fingerprint`); saca las que ya están en la lista (`exclude` son ids de la lista, y se excluye por huella); orden: primero las que empiezan por la consulta en el título, después el resto, cada grupo por título.
- `AddSongsSheet({ playlistId, onClose })`: hoja con buscador ("Buscar en la música de la compu"), filas con círculo para marcar, botón "Agregar (N)" que llama `addToPlaylist(playlistId, ids)` y cierra. Texto con consulta vacía: "Escribí para buscar". Si la lista está marcada para bajar, debajo del botón: "Se bajan en la próxima sincronización".
- En `lista/[id].tsx`, solo en listas propias (`type === 'manual'`, no Favoritas ni de carpeta): botón "Agregar canciones" arriba, y en el estado vacío reemplaza el texto actual por ese botón.

- [ ] **Step 1: Tests que fallan** en `library.test.ts`:
  - `'searchTracks busca por título, artista y álbum sin importar tildes'`.
  - `'searchTracks no repite copias ni trae lo que ya está en la lista'`.
  - `'searchTracks con consulta vacía no trae nada'`.
  - `'searchTracks pone primero lo que empieza con la consulta'`.
- [ ] **Step 2: Correr y ver que fallan** — `npx vitest run --project mobile apps/mobile/test/library.test.ts` → FAIL.
- [ ] **Step 3: Implementar** `searchTracks`, la hoja y el botón.
- [ ] **Step 4: Verificar** — test → PASS; typecheck y lint → sin errores.
- [ ] **Step 5: Commit** — `feat: agregar canciones desde adentro de una lista con buscador`

---

### Task 9: Filas que entran y salen suaves

**Files:**

- Modify: `apps/mobile/app/lista/[id].tsx`, `apps/mobile/src/components/QueueSheet.tsx`, `apps/mobile/src/components/PickBar.tsx`, `apps/mobile/app/(tabs)/listas.tsx`
- Test: ninguno (UI).

**Interfaces:**

- Consumes: `animateLayout`, `useReduceMotion` (Task 5).
- Llamar `animateLayout(reduce)` justo antes de cada cambio que agrega, quita o mueve filas: quitar de la lista, agregar canciones (Task 8), subir/bajar/quitar en la cola, crear o borrar una lista, y aparecer o desaparecer la `PickBar`.

- [ ] **Step 1: Implementar.**
- [ ] **Step 2: Verificar** — `npm run typecheck`, `npm run lint` → sin errores; `npm run export:android -w apps/mobile` → sin errores; suite completa `npx vitest run --project shared --project server --project mobile --maxWorkers=3` → PASS.
- [ ] **Step 3: Commit** — `feat: animaciones al agregar, quitar y mover filas`
