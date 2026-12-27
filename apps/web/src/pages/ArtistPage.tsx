import {
  buildArtistIndex,
  formatDuration,
  normalizeKey,
  type ArtistSections,
  type Track,
} from '@dsmn/shared';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { api } from '../api/client.ts';
import { queryKeys, useCatalog, useLibraryEdits } from '../api/queries.ts';
import { ArtistImageDialog } from '../components/ArtistImageDialog.tsx';
import { Cover } from '../components/Cover.tsx';
import { Icon } from '../components/Icon.tsx';
import { notify } from '../components/Toast.tsx';
import { TrackTable } from '../components/TrackTable.tsx';
import { useCurrentTrackId, usePlayerActions } from '../player/PlayerContext.tsx';
import { artistPath } from './ArtistsPage.tsx';

const SECTIONS: { key: keyof ArtistSections; title: string }[] = [
  { key: 'songs', title: 'Canciones' },
  { key: 'covers', title: 'Covers' },
  { key: 'remixes', title: 'Remixes' },
  { key: 'versions', title: 'Versiones de otros' },
  { key: 'appearsIn', title: 'Aparece en' },
];

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** Diálogo "Unir con…": elige el artista correcto para este. */
function MergeDialog({ name, others, onClose }: { name: string; others: string[]; onClose(): void }) {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [target, setTarget] = useState(others[0] ?? '');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  async function merge() {
    setBusy(true);
    setError(null);
    try {
      await api.setAlias(name, target);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: queryKeys.catalog }),
        queryClient.invalidateQueries({ queryKey: queryKeys.libraryEdits }),
      ]);
      notify(`${name} ahora se muestra como ${target}`);
      // La página se reusa para el otro artista: el diálogo se cierra antes de ir.
      onClose();
      navigate(artistPath(target));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setBusy(false);
    }
  }

  return (
    <>
      <div className="modal-backdrop" aria-hidden="true" onClick={onClose} />
      <dialog open className="modal" aria-labelledby="merge-title">
        <h2 id="merge-title">Unir {name} con…</h2>
        <p className="muted">
          Todo lo de {name} pasa a mostrarse como el artista que elijas. Se puede separar después.
        </p>
        <label className="field">
          Artista
          <select value={target} onChange={(e) => setTarget(e.target.value)}>
            {others.map((o) => (
              <option key={o} value={o}>
                {o}
              </option>
            ))}
          </select>
        </label>
        {error && <p className="error">{error}</p>}
        <div className="toolbar">
          <button type="button" onClick={onClose}>
            Cancelar
          </button>
          <button type="button" className="primary" disabled={busy || !target} onClick={() => void merge()}>
            Unir
          </button>
        </div>
      </dialog>
    </>
  );
}

export function ArtistPage() {
  const { name = '' } = useParams();
  const { data, isPending, error } = useCatalog();
  const edits = useLibraryEdits();
  const queryClient = useQueryClient();
  const player = usePlayerActions();
  const currentId = useCurrentTrackId();
  const [merging, setMerging] = useState(false);
  const [changingImage, setChangingImage] = useState(false);

  const index = useMemo(() => (data ? buildArtistIndex(data) : []), [data]);

  if (isPending) return <p className="muted">Cargando…</p>;
  if (error) return <p className="error">{error.message}</p>;

  const key = normalizeKey(name);
  const artist = index.find((a) => normalizeKey(a.name) === key);
  if (!artist) return <p className="empty">Artista no encontrado</p>;

  const byId = new Map(data.tracks.map((t) => [t.id, t]));
  const albums = new Map(data.albums.map((a) => [a.id, a]));
  const tracksOf = (ids: string[]): Track[] =>
    ids.flatMap((id) => {
      const t = byId.get(id);
      return t ? [t] : [];
    });
  const playTracks = tracksOf(artist.playIds);
  const total = playTracks.reduce((sum, t) => sum + t.durationMs, 0);
  const details = [
    plural(playTracks.length, 'canción', 'canciones'),
    artist.albumIds.length ? plural(artist.albumIds.length, 'álbum', 'álbumes') : null,
    formatDuration(total),
  ].filter(Boolean);
  const included = (edits.data?.aliases ?? []).filter((a) => normalizeKey(a.artist) === key);
  const others = index.map((a) => a.name).filter((n) => normalizeKey(n) !== key);

  async function separate(alias: string) {
    try {
      await api.removeAlias(alias);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: queryKeys.catalog }),
        queryClient.invalidateQueries({ queryKey: queryKeys.libraryEdits }),
      ]);
      notify(`${alias} vuelve a ser un artista aparte`);
    } catch (err) {
      notify(err instanceof Error ? err.message : String(err));
    }
  }

  return (
    <>
      <Link to="/biblioteca/artistas" className="back-link">
        <Icon name="volver" size={18} />
        Artistas
      </Link>
      <div className="album-header artist-header">
        <div className="artist-image">
          <Cover coverId={artist.coverId} title={artist.name} />
          <button type="button" className="pill artist-image-change" onClick={() => setChangingImage(true)}>
            <Icon name="editar" size={16} />
            Cambiar imagen
          </button>
        </div>
        <div>
          <span className="eyebrow">Artista</span>
          <h1>{artist.name}</h1>
          <p>{details.join(' · ')}</p>
          {included.length > 0 && (
            <p className="muted artist-aliases">
              Incluye: {included.map((a) => a.alias).join(', ')}{' '}
              {included.map((a) => (
                <button
                  key={a.alias}
                  type="button"
                  className="link-button"
                  aria-label={`Separar ${a.alias}`}
                  onClick={() => void separate(a.alias)}
                >
                  Separar
                </button>
              ))}
            </p>
          )}
          <div className="toolbar" style={{ margin: '6px 0 0' }}>
            <button
              type="button"
              className="primary pill"
              disabled={playTracks.length === 0}
              onClick={() => player.playList(artist.playIds, 0, { shuffle: false })}
            >
              <Icon name="play" size={18} />
              Reproducir
            </button>
            <button
              type="button"
              className="pill"
              disabled={playTracks.length === 0}
              onClick={() => player.playList(artist.playIds, 0, { shuffle: true })}
            >
              <Icon name="aleatorio" size={18} />
              Aleatorio
            </button>
            <button
              type="button"
              className="pill"
              disabled={others.length === 0}
              onClick={() => setMerging(true)}
            >
              Unir con…
            </button>
          </div>
        </div>
      </div>
      {merging && <MergeDialog name={artist.name} others={others} onClose={() => setMerging(false)} />}
      {changingImage && (
        <ArtistImageDialog artist={artist} albums={data.albums} onClose={() => setChangingImage(false)} />
      )}
      {SECTIONS.map(({ key: section, title }) => {
        const ids = artist.sections[section];
        if (ids.length === 0) return null;
        const tracks = tracksOf(ids);
        const headingId = `artist-section-${section}`;
        return (
          <section key={section} className="artist-section" aria-labelledby={headingId}>
            <div className="section-head">
              <h2 id={headingId}>{title}</h2>
              <button
                type="button"
                className="icon-button"
                aria-label={`Reproducir ${title.toLowerCase()}`}
                onClick={() => player.playList(ids, 0)}
              >
                <Icon name="play" size={18} />
              </button>
            </div>
            <TrackTable
              tracks={tracks}
              albums={albums}
              onPlay={(i) => player.playList(ids, i)}
              currentId={currentId}
            />
          </section>
        );
      })}
    </>
  );
}
