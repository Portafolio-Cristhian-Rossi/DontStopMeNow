import { buildArtistIndex } from '@dsmn/shared';
import { useMemo } from 'react';
import { Link } from 'react-router';
import { useCatalog } from '../api/queries.ts';
import { coverUrl } from '../api/client.ts';
import { initials } from '../components/Cover.tsx';
import { LibraryTabs } from '../components/LibraryTabs.tsx';
import { PageHeader } from '../components/PageHeader.tsx';

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** Enlace a la página de un artista. */
export const artistPath = (name: string) => `/biblioteca/artistas/${encodeURIComponent(name)}`;

export function ArtistsPage() {
  const { data, isPending, error } = useCatalog();
  const artists = useMemo(() => (data ? buildArtistIndex(data) : []), [data]);

  if (isPending) return <p className="muted">Cargando…</p>;
  if (error) return <p className="error">{error.message}</p>;

  return (
    <>
      <PageHeader title="Biblioteca" subtitle={plural(artists.length, 'artista', 'artistas')} />
      <LibraryTabs />
      <ul className="list-plain artist-list">
        {artists.map((a) => {
          const songs = a.sections.songs.length + a.sections.covers.length;
          const details = songs
            ? `${plural(songs, 'canción', 'canciones')} · ${plural(a.albumIds.length, 'álbum', 'álbumes')}`
            : plural(a.playIds.length, 'aparición', 'apariciones');
          return (
            <li key={a.name}>
              <Link to={artistPath(a.name)}>
                <span className="avatar" aria-hidden="true">
                  {a.coverId ? <img src={coverUrl(a.coverId)} alt="" loading="lazy" /> : initials(a.name)}
                </span>
                <span>
                  <strong className="ellipsis">{a.name}</strong>
                  <span className="muted">{details}</span>
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
    </>
  );
}
