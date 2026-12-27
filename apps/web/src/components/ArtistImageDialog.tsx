import type { Album, ArtistIndexEntry } from '@dsmn/shared';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useState, type ChangeEvent } from 'react';
import { api, coverUrl } from '../api/client.ts';
import { queryKeys } from '../api/queries.ts';
import { shrinkImage } from './shrinkImage.ts';
import { notify } from './Toast.tsx';

/** Lo más que pesa un archivo que se acepta importar (después se achica a 600×600). */
const MAX_FILE_BYTES = 15 * 1024 * 1024;
const ACCEPTED = ['image/jpeg', 'image/png', 'image/webp'];

type Choice = { kind: 'cover'; coverId: string } | { kind: 'file' } | null;

/**
 * Diálogo «Cambiar imagen» de un artista: elegir la portada de uno de sus álbumes, importar una imagen de la compu
 * (se recorta cuadrada y se achica antes de subirla) o volver a la automática.
 */
export function ArtistImageDialog({
  artist,
  albums,
  onClose,
}: {
  artist: ArtistIndexEntry;
  albums: Album[];
  onClose(): void;
}) {
  const queryClient = useQueryClient();
  const [choice, setChoice] = useState<Choice>(() => {
    // Con una imagen importada elegida, ninguna portada aparece marcada.
    const current = artist.coverId;
    return current && artist.coverChoices.includes(current) ? { kind: 'cover', coverId: current } : null;
  });
  const [imported, setImported] = useState<{ blob: Blob; preview: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  // La vista previa ocupa memoria del navegador hasta que se libera.
  useEffect(() => {
    if (!imported) return;
    return () => URL.revokeObjectURL(imported.preview);
  }, [imported]);

  const titleOf = (coverId: string) => albums.find((a) => a.coverId === coverId)?.title;

  async function pickFile(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setError(null);
    if (!ACCEPTED.includes(file.type)) return setError('Elegí una imagen JPG, PNG o WebP.');
    if (file.size > MAX_FILE_BYTES) return setError('La imagen pesa más de 15 MB.');
    try {
      const blob = await shrinkImage(file);
      setImported({ blob, preview: URL.createObjectURL(blob) });
      setChoice({ kind: 'file' });
    } catch {
      setError('No se pudo abrir esa imagen. Probá con otra.');
    }
  }

  async function run(action: () => Promise<unknown>, message: string) {
    setBusy(true);
    setError(null);
    try {
      await action();
      await queryClient.invalidateQueries({ queryKey: queryKeys.catalog });
      notify(message);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setBusy(false);
    }
  }

  function save() {
    if (choice?.kind === 'file' && imported) {
      void run(() => api.uploadArtistImage(artist.name, imported.blob), `Nueva imagen para ${artist.name}`);
    } else if (choice?.kind === 'cover') {
      void run(() => api.setArtistImage(artist.name, choice.coverId), `Nueva imagen para ${artist.name}`);
    }
  }

  const unchanged = choice === null || (choice.kind === 'cover' && choice.coverId === artist.coverId);

  return (
    <>
      <div className="modal-backdrop" aria-hidden="true" onClick={onClose} />
      <dialog open className="modal artist-image-dialog" aria-labelledby="artist-image-title">
        <h2 id="artist-image-title">Imagen de {artist.name}</h2>
        <p className="muted">Elegí la portada de uno de sus álbumes o importá una imagen de la compu.</p>
        <div className="image-choices" role="radiogroup" aria-label="Imágenes para elegir">
          {artist.coverChoices.map((coverId, i) => {
            const title = titleOf(coverId);
            return (
              <label key={coverId} className="image-choice" title={title}>
                <input
                  type="radio"
                  name="artist-image"
                  className="visually-hidden"
                  aria-label={title ? `Portada de ${title}` : `Portada ${i + 1}`}
                  checked={choice?.kind === 'cover' && choice.coverId === coverId}
                  onChange={() => setChoice({ kind: 'cover', coverId })}
                />
                <img src={coverUrl(coverId)} alt="" loading="lazy" />
              </label>
            );
          })}
          {imported && (
            <label className="image-choice">
              <input
                type="radio"
                name="artist-image"
                className="visually-hidden"
                aria-label="Imagen importada"
                checked={choice?.kind === 'file'}
                onChange={() => setChoice({ kind: 'file' })}
              />
              <img src={imported.preview} alt="" />
            </label>
          )}
        </div>
        {artist.coverChoices.length === 0 && !imported && (
          <p className="muted">Sus álbumes no tienen portada: importá una imagen.</p>
        )}
        <div className="toolbar">
          <label className="button">
            Importar imagen…
            <input
              type="file"
              accept={ACCEPTED.join(',')}
              className="visually-hidden"
              disabled={busy}
              onChange={(e) => void pickFile(e)}
            />
          </label>
          {artist.customImage && (
            <button
              type="button"
              disabled={busy}
              onClick={() =>
                void run(
                  () => api.clearArtistImage(artist.name),
                  `${artist.name} vuelve a usar la portada de un álbum`,
                )
              }
            >
              Volver a la automática
            </button>
          )}
        </div>
        <p className="muted">JPG, PNG o WebP de hasta 15 MB. Se recorta cuadrada y se achica a 600×600.</p>
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        <div className="toolbar">
          <button type="button" onClick={onClose}>
            Cancelar
          </button>
          <button type="button" className="primary" disabled={busy || unchanged} onClick={save}>
            Guardar
          </button>
        </div>
      </dialog>
    </>
  );
}
