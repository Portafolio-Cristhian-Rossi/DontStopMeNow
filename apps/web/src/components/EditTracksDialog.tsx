import { KNOWN_VERSION_TAGS, creditsOf, versionLabel, type EditTracksRequest } from '@dsmn/shared';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { api } from '../api/client.ts';
import { queryKeys, useCatalog } from '../api/queries.ts';
import { CreditsEditor, extraCredits, joinCredits, type CreditDraft } from './CreditsEditor.tsx';

interface Props {
  trackIds: string[];
  /** Se llama al cerrar; `message` describe lo que se hizo, si se hizo algo. */
  onClose(message?: string): void;
}

interface Draft {
  title: string;
  artist: string;
  album: string;
  albumArtist: string;
  tags: string[];
  extras: CreditDraft[];
}

const EMPTY: Draft = { title: '', artist: '', album: '', albumArtist: '', tags: [], extras: [] };

/**
 * Corrige título, artista, álbum, marcas y créditos de una o varias canciones. Con una, los campos vienen
 * completos; con varias, vacíos, y solo se cambia lo que se toca (así se juntan varias "Sin álbum" en un álbum).
 */
export function EditTracksDialog({ trackIds, onClose }: Props) {
  const queryClient = useQueryClient();
  const { data } = useCatalog();
  const single = trackIds.length === 1;

  const initial = useMemo<Draft>(() => {
    const track = single ? data?.tracks.find((t) => t.id === trackIds[0]) : undefined;
    if (!track) return EMPTY;
    const album = data?.albums.find((a) => a.id === track.albumId);
    const credits = creditsOf(track);
    return {
      title: track.title,
      artist: credits
        .filter((c) => c.role === 'main')
        .map((c) => c.name)
        .join(', '),
      album: album?.title ?? '',
      albumArtist: album?.artist ?? '',
      tags: (track.versionTags ?? []).filter((t) => KNOWN_VERSION_TAGS.includes(t)),
      extras: extraCredits(credits),
    };
  }, [data, single, trackIds]);

  // El diálogo se abre desde la biblioteca, con el catálogo ya cargado: los valores iniciales no cambian después.
  const [draft, setDraft] = useState<Draft>(initial);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const set = (patch: Partial<Draft>) => setDraft((d) => ({ ...d, ...patch }));
  const toggleTag = (tag: string) =>
    set({ tags: draft.tags.includes(tag) ? draft.tags.filter((t) => t !== tag) : [...draft.tags, tag] });

  /** Solo lo que cambió respecto de lo que se mostró al abrir. */
  function request(): EditTracksRequest | string {
    const req: EditTracksRequest = { trackIds };
    const changed = (field: 'title' | 'album' | 'albumArtist') =>
      draft[field].trim() !== initial[field].trim();
    if (single && changed('title')) {
      if (!draft.title.trim()) return 'El título no puede quedar vacío';
      req.title = draft.title.trim();
    }
    if (changed('album') && draft.album.trim()) req.album = draft.album.trim();
    if (changed('albumArtist')) {
      if (draft.albumArtist.trim()) req.albumArtist = draft.albumArtist.trim();
      else if (single) req.albumArtist = null;
    }
    if (!single) {
      // Con varias, lo que se toca se suma a lo de cada una: no se pisan sus otros créditos ni sus marcas.
      const credits = joinCredits(draft.artist, draft.extras);
      const mains = credits.filter((c) => c.role === 'main').map((c) => c.name);
      const extras = credits.filter((c) => c.role !== 'main');
      if (mains.length) req.mainArtists = mains;
      if (draft.tags.length) req.addVersionTags = KNOWN_VERSION_TAGS.filter((t) => draft.tags.includes(t));
      if (extras.length) req.addCredits = extras;
      return req;
    }
    const tagsChanged = [...draft.tags].sort().join('|') !== [...initial.tags].sort().join('|');
    if (tagsChanged) req.versionTags = KNOWN_VERSION_TAGS.filter((t) => draft.tags.includes(t));
    const creditsChanged =
      draft.artist.trim() !== initial.artist.trim() ||
      JSON.stringify(draft.extras) !== JSON.stringify(initial.extras);
    if (creditsChanged) {
      const credits = joinCredits(draft.artist, draft.extras);
      if (!credits.some((c) => c.role === 'main')) return 'Falta el artista principal';
      req.credits = credits;
    }
    return req;
  }

  async function save(e: FormEvent) {
    e.preventDefault();
    const req = request();
    if (typeof req === 'string') {
      setError(req);
      return;
    }
    if (Object.keys(req).length === 1) {
      onClose();
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await api.editTracks(req);
      await queryClient.invalidateQueries({ queryKey: queryKeys.catalog });
      onClose(single ? 'Datos guardados' : `Datos guardados en ${trackIds.length} canciones`);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const heading = single ? 'Editar 1 canción' : `Editar ${trackIds.length} canciones`;
  return (
    <>
      <div className="modal-backdrop" aria-hidden="true" onClick={() => onClose()} />
      <dialog open className="modal edit-tracks" aria-labelledby="edit-tracks-title">
        <h2 id="edit-tracks-title">{heading}</h2>
        {!single && (
          <p className="muted">
            Lo que no completes queda como está. Las marcas y los créditos que agregues se suman a los que ya
            tiene cada una.
          </p>
        )}
        <form onSubmit={save}>
          <label className="field">
            Título
            <input
              type="text"
              value={draft.title}
              disabled={!single}
              placeholder={single ? '' : 'Solo de a una canción'}
              onChange={(e) => set({ title: e.target.value })}
            />
          </label>
          <label className="field">
            Artista principal
            <input
              type="text"
              value={draft.artist}
              placeholder={single ? 'Varios separados por coma' : 'Sin cambios'}
              onChange={(e) => set({ artist: e.target.value })}
            />
          </label>
          <label className="field">
            Álbum
            <input
              type="text"
              value={draft.album}
              placeholder={single ? '' : 'Sin cambios'}
              onChange={(e) => set({ album: e.target.value })}
            />
          </label>
          <label className="field">
            Artista del álbum
            <input
              type="text"
              value={draft.albumArtist}
              placeholder={single ? 'El de la canción' : 'Sin cambios'}
              onChange={(e) => set({ albumArtist: e.target.value })}
            />
          </label>
          <fieldset className="field">
            <legend>Marcas</legend>
            <div className="tag-checks">
              {KNOWN_VERSION_TAGS.map((tag) => (
                <label key={tag}>
                  <input type="checkbox" checked={draft.tags.includes(tag)} onChange={() => toggleTag(tag)} />
                  {versionLabel(tag)}
                </label>
              ))}
            </div>
          </fieldset>
          <fieldset className="field">
            <legend>Otros créditos</legend>
            <CreditsEditor
              value={draft.extras}
              onChange={(extras) => set({ extras })}
              highlightEmpty={draft.tags.includes('cover')}
            />
          </fieldset>
          {error && <p className="error">{error}</p>}
          <div className="toolbar">
            <button type="button" onClick={() => onClose()}>
              Cancelar
            </button>
            <button type="submit" className="primary" disabled={busy}>
              Guardar
            </button>
          </div>
        </form>
      </dialog>
    </>
  );
}
