import {
  MIX_DEFAULT_SELECTED,
  formatDuration,
  sanitizeFolderName,
  type AnalyzedEntry,
  type Credit,
  type Preview,
} from '@dsmn/shared';
import { useQueryClient } from '@tanstack/react-query';
import { Fragment, useState } from 'react';
import { api } from '../api/client.ts';
import { queryKeys, useRoots } from '../api/queries.ts';
import { CreditsEditor, extraCredits, joinCredits, type CreditDraft } from './CreditsEditor.tsx';
import { VersionBadges } from './VersionBadges.tsx';

interface Props {
  preview: Preview;
  /** yt-dlp y ffmpeg listos; si no, no se puede encolar. */
  canEnqueue: boolean;
  onEnqueued(title: string): void;
  /** Título de la tarjeta en lugar del de la vista previa (por ejemplo, "Resultados para «…»"). */
  heading?: string;
}

/** Créditos corregidos a mano de un video, como en "Editar datos". */
interface CreditOverride {
  main: string;
  extras: CreditDraft[];
}

const mainNames = (credits: Credit[]) =>
  credits
    .filter((c) => c.role === 'main')
    .map((c) => c.name)
    .join(', ');

/** Lo que muestra el editor al abrirse: a un cover sin original le agrega la fila del original, vacía. */
function initialOverride(e: AnalyzedEntry): CreditOverride {
  const extras = extraCredits(e.credits);
  if (e.versionTags.includes('cover') && !extras.some((c) => c.role === 'original')) {
    extras.unshift({ name: '', role: 'original' });
  }
  return { main: mainNames(e.credits), extras };
}

const TAG_LABELS: Record<string, string> = {
  live: 'en vivo',
  acoustic: 'acústica',
  'sped up': 'sped up',
  slowed: 'slowed',
  'radio edit': 'radio edit',
};
const tagLabel = (tag: string) => TAG_LABELS[tag] ?? tag;

/** Miniatura chica del video (la sirve YouTube; si no carga, queda el hueco). */
export const thumbnailUrl = (videoId: string) =>
  `https://i.ytimg.com/vi/${encodeURIComponent(videoId)}/mqdefault.jpg`;

/** Lista de videos de un link con las marcas de duplicados, el destino y "Agregar a la cola". */
export function PreviewTable({ preview, canEnqueue, onEnqueued, heading }: Props) {
  const queryClient = useQueryClient();
  const roots = useRoots().data ?? [];
  const fixed = preview.destination;
  const choices = fixed ? roots : roots.filter((r) => r.status === 'online');
  const [chosenRoot, setChosenRoot] = useState<number | null>(fixed?.rootId ?? null);
  const [folder, setFolder] = useState(
    fixed?.folder ?? (preview.kind === 'video' ? '' : sanitizeFolderName(preview.title)),
  );
  const [selected, setSelected] = useState(
    () => new Set(preview.entries.filter((e) => e.selected).map((e) => e.videoId)),
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [overrides, setOverrides] = useState<Map<string, CreditOverride>>(() => new Map());
  const [editing, setEditing] = useState<string | null>(null);

  const creditsFor = (e: AnalyzedEntry): Credit[] => {
    const o = overrides.get(e.videoId);
    return o ? joinCredits(o.main, o.extras) : e.credits;
  };

  function toggleEditor(e: AnalyzedEntry) {
    if (editing === e.videoId) {
      setEditing(null);
      return;
    }
    if (!overrides.has(e.videoId)) setOverrides((prev) => new Map(prev).set(e.videoId, initialOverride(e)));
    setEditing(e.videoId);
  }

  const setOverride = (videoId: string, patch: Partial<CreditOverride>) =>
    setOverrides((prev) => {
      const current = prev.get(videoId);
      return current ? new Map(prev).set(videoId, { ...current, ...patch }) : prev;
    });

  const rootId = chosenRoot ?? choices[0]?.id ?? null;
  const available = preview.entries.filter((e) => !e.unavailable);
  const fresh = preview.entries.filter((e) => !e.alreadyDownloaded);
  const downloaded = preview.entries.filter((e) => e.alreadyDownloaded);
  const width = preview.playlistSize > 99 ? 3 : 2;
  const number = (position: number | null) =>
    position === null ? '' : String(position).padStart(width, '0');

  function toggle(videoId: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (!next.delete(videoId)) next.add(videoId);
      return next;
    });
  }

  function marks(e: AnalyzedEntry): string[] {
    const out: string[] = [];
    if (e.unavailable) out.push('No disponible');
    if (e.duplicateOf) {
      const original = preview.entries.find((o) => o.videoId === e.duplicateOf);
      out.push(original?.position ? `Repetida de #${number(original.position)}` : 'Repetida');
    }
    if (e.inLibrary) out.push('Ya en tu biblioteca');
    if (e.versionGroup) {
      const others = preview.entries
        .filter((o) => o.versionGroup === e.versionGroup && o.videoId !== e.videoId && o.position !== null)
        .map((o) => `#${number(o.position)}`);
      const also = others.length > 0 ? ` (también ${others.join(', ')})` : '';
      out.push(`Versión: ${e.versionTags.map(tagLabel).join(', ') || 'original'}${also}`);
    }
    return out;
  }

  async function enqueue() {
    if (rootId === null) return;
    setBusy(true);
    setError(null);
    try {
      await api.enqueue({
        url: preview.url,
        title: preview.title,
        kind: preview.kind,
        ytPlaylistId: preview.ytPlaylistId,
        playlistSize: preview.playlistSize,
        rootId,
        folder: folder.trim(),
        items: preview.entries
          .filter((e) => selected.has(e.videoId))
          .map((e) => ({
            videoId: e.videoId,
            position: e.position,
            title: e.title,
            credits: creditsFor(e),
            versionTags: e.versionTags,
          })),
      });
      for (const key of [queryKeys.downloadJobs, queryKeys.ytSources]) {
        await queryClient.invalidateQueries({ queryKey: key });
      }
      onEnqueued(preview.title);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  const editor = (e: AnalyzedEntry) => {
    const o = overrides.get(e.videoId);
    if (editing !== e.videoId || !o) return null;
    return (
      <tr className="credits-row">
        <td />
        <td colSpan={6}>
          <div className="preview-credits">
            <label className="field">
              Artista principal
              <input
                type="text"
                aria-label={`Artista principal de ${e.title}`}
                placeholder="Varios separados por coma"
                value={o.main}
                onChange={(ev) => setOverride(e.videoId, { main: ev.target.value })}
              />
            </label>
            <CreditsEditor
              value={o.extras}
              onChange={(extras) => setOverride(e.videoId, { extras })}
              highlightEmpty={e.versionTags.includes('cover')}
            />
          </div>
        </td>
      </tr>
    );
  };

  const rows = (entries: AnalyzedEntry[]) =>
    entries.map((e) => (
      <Fragment key={e.videoId}>
        <tr className={e.unavailable ? 'unavailable' : undefined}>
          <td>
            <input
              type="checkbox"
              aria-label={e.title}
              checked={selected.has(e.videoId)}
              disabled={e.unavailable}
              onChange={() => toggle(e.videoId)}
            />
          </td>
          <td className="muted">{number(e.position)}</td>
          <td>
            <span className="preview-title">
              {!e.unavailable && (
                <img
                  className="preview-thumb"
                  src={thumbnailUrl(e.videoId)}
                  alt=""
                  loading="lazy"
                  onError={(ev) => {
                    ev.currentTarget.style.visibility = 'hidden';
                  }}
                />
              )}
              <span>{e.title}</span>
            </span>
            <VersionBadges versionTags={e.versionTags} credits={creditsFor(e)} official={e.official} />
          </td>
          <td className="muted">{e.channel ?? ''}</td>
          <td className="muted">{e.durationSec === null ? '—' : formatDuration(e.durationSec * 1000)}</td>
          <td>
            {marks(e).map((m) => (
              <span key={m} className="badge">
                {m}
              </span>
            ))}
          </td>
          <td>
            {!e.unavailable && (
              <button
                type="button"
                className="small"
                aria-label={`Créditos de ${e.title}`}
                aria-expanded={editing === e.videoId}
                onClick={() => toggleEditor(e)}
              >
                Créditos
              </button>
            )}
          </td>
        </tr>
        {editor(e)}
      </Fragment>
    ));

  const table = (entries: AnalyzedEntry[]) => (
    <div className="preview-scroll">
      <table className="preview-table">
        <thead>
          <tr>
            <th aria-label="Elegida" />
            <th>#</th>
            <th>Título</th>
            <th>Canal</th>
            <th>Duración</th>
            <th aria-label="Marcas" />
            <th aria-label="Créditos" />
          </tr>
        </thead>
        <tbody>{rows(entries)}</tbody>
      </table>
    </div>
  );

  return (
    <section className="card preview">
      <div className="toolbar preview-head">
        <h2>{heading ?? preview.title}</h2>
        <span className="muted">{preview.entries.length} videos</span>
        <span className="preview-count">
          {selected.size} de {available.length} elegidas
        </span>
      </div>

      <div className="toolbar">
        <label>
          Carpeta de música{' '}
          <select
            aria-label="Carpeta de música"
            value={rootId ?? ''}
            disabled={Boolean(fixed)}
            onChange={(e) => setChosenRoot(Number(e.target.value))}
          >
            {choices.map((r) => (
              <option key={r.id} value={r.id}>
                {r.path}
              </option>
            ))}
          </select>
        </label>
        <label>
          Subcarpeta{' '}
          <input
            type="text"
            aria-label="Subcarpeta"
            value={folder}
            disabled={Boolean(fixed)}
            onChange={(e) => setFolder(e.target.value)}
          />
        </label>
      </div>
      {preview.isMix && (
        <p className="muted" role="note">
          Es una Mix de YouTube: una radio que casi no termina. Vienen marcadas solo las primeras{' '}
          {MIX_DEFAULT_SELECTED}; sumá las que quieras.
        </p>
      )}
      {fixed && <p className="muted">Se guarda en la misma carpeta que la vez anterior</p>}
      {rootId === null && <p className="error">Agregá o conectá una carpeta de música en Ajustes</p>}

      {table(fresh)}
      {downloaded.length > 0 && (
        <details>
          <summary>{downloaded.length} ya descargadas</summary>
          {table(downloaded)}
        </details>
      )}

      {error && <p className="error">{error}</p>}
      <div className="toolbar preview-actions">
        <button
          type="button"
          onClick={() =>
            setSelected(new Set(available.filter((e) => !e.alreadyDownloaded).map((e) => e.videoId)))
          }
        >
          Todas
        </button>
        <button type="button" onClick={() => setSelected(new Set())}>
          Ninguna
        </button>
        <button
          type="button"
          className="primary"
          disabled={busy || !canEnqueue || rootId === null || selected.size === 0}
          onClick={() => void enqueue()}
        >
          Agregar a la cola
        </button>
      </div>
    </section>
  );
}
