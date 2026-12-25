import type { Preview } from '@dsmn/shared';
import { useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import { api } from '../api/client.ts';
import { useYtDlp } from '../api/queries.ts';
import { DownloadQueue } from '../components/DownloadQueue.tsx';
import { Icon } from '../components/Icon.tsx';
import { PageHeader } from '../components/PageHeader.tsx';
import { PreviewTable } from '../components/PreviewTable.tsx';
import { YtSources } from '../components/YtSources.tsx';

export function DownloadPage() {
  const ytdlp = useYtDlp();
  const [url, setUrl] = useState('');
  const [query, setQuery] = useState('');
  const [preview, setPreview] = useState<Preview | null>(null);
  /** Lo que se buscó, si la vista previa es de una búsqueda. */
  const [searched, setSearched] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const ready = Boolean(ytdlp.data?.version && ytdlp.data.ffmpeg);

  async function show(load: () => Promise<Preview>, search: string | null = null) {
    setLoading(true);
    setError(null);
    setMessage(null);
    setPreview(null);
    setSearched(search);
    try {
      setPreview(await load());
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }

  function look(e: FormEvent) {
    e.preventDefault();
    const link = url.trim();
    if (link) void show(() => api.preview(link));
  }

  function find(e: FormEvent) {
    e.preventDefault();
    const q = query.trim();
    if (q) void show(() => api.search(q), q);
  }

  return (
    <>
      <PageHeader
        title="Descargar"
        subtitle="Bajá playlists o videos de YouTube con yt-dlp. Quedan en tu carpeta de música y aparecen solos en la Biblioteca."
      />
      {ytdlp.data && !ready && (
        <p className="error" role="alert">
          Para descargar, configurá yt-dlp en <Link to="/ajustes">Ajustes</Link>
        </p>
      )}
      <form className="link-box" onSubmit={look}>
        <label>
          <Icon name="link" />
          <input
            type="text"
            aria-label="Link de YouTube"
            placeholder="Pegá un link de YouTube (playlist o video)"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
          />
        </label>
        <button type="submit" className="primary" disabled={loading || !url.trim()}>
          Ver
        </button>
      </form>
      <form className="link-box" onSubmit={find}>
        <label>
          <Icon name="buscar" />
          <input
            type="search"
            aria-label="Buscar en YouTube"
            placeholder="O buscá en YouTube: artista y canción"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </label>
        <button type="submit" disabled={loading || !query.trim()}>
          Buscar
        </button>
      </form>
      {loading && <p className="muted">{searched === null ? 'Leyendo el link…' : 'Buscando en YouTube…'}</p>}
      {error && <p className="error">{error}</p>}
      {message && <p className="muted">{message}</p>}
      {preview && (
        <PreviewTable
          key={`${preview.url}:${preview.sourceId ?? ''}`}
          preview={preview}
          canEnqueue={ready}
          heading={searched === null ? undefined : `Resultados para «${searched}»`}
          onEnqueued={(title) => {
            setPreview(null);
            if (searched === null) setUrl('');
            setMessage(searched === null ? `Agregado a la cola: ${title}` : 'Agregado a la cola');
          }}
        />
      )}
      <section className="panel">
        <DownloadQueue />
      </section>
      <section className="panel">
        <YtSources busy={loading} onCheck={(id) => void show(() => api.checkSource(id))} />
      </section>
    </>
  );
}
