import type { UpdateStatus } from '@dsmn/shared';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { api } from '../api/client.ts';
import { queryKeys, useUpdate } from '../api/queries.ts';
import { Icon } from './Icon.tsx';

const POLL_MS = 1000;
/** Bajar, instalar y reiniciar; si pasa esto sin que vuelva, algo salió mal. */
const GIVE_UP_MS = 3 * 60 * 1000;

function progressText(s: UpdateStatus, serverDown: boolean): string {
  if (serverDown || s.phase === 'restarting') return 'Reiniciando el programa…';
  if (s.phase === 'installing') return 'Instalando…';
  const pct = s.progress === null ? '' : ` ${Math.round(s.progress * 100)}%`;
  return `Bajando la versión ${s.latest?.version ?? ''}…${pct}`;
}

/** Sección de Ajustes: versión actual, si hay una nueva en GitHub y el botón para instalarla. */
export function UpdateSettings() {
  const update = useUpdate();
  const queryClient = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** Versión desde la que se está actualizando, mientras dura la actualización. */
  const [updatingFrom, setUpdatingFrom] = useState<string | null>(null);
  const [serverDown, setServerDown] = useState(false);

  // Mientras se actualiza se consulta seguido: muestra el avance y, cuando el servidor vuelve con otra versión,
  // recarga la página para usar la web nueva.
  useEffect(() => {
    if (!updatingFrom) return;
    const started = Date.now();
    const timer = setInterval(() => {
      void (async () => {
        try {
          const s = await api.updateStatus();
          setServerDown(false);
          if (s.current !== updatingFrom) {
            window.location.reload();
            return;
          }
          queryClient.setQueryData(queryKeys.update, s);
          // De vuelta en reposo sin cambiar de versión: falló, y el motivo viene en s.error.
          if (s.phase === 'idle') setUpdatingFrom(null);
        } catch {
          setServerDown(true);
        }
        if (Date.now() - started > GIVE_UP_MS) {
          setUpdatingFrom(null);
          setServerDown(false);
          setError('El programa no volvió a abrirse: abrí DontStopMeNow.exe de nuevo.');
        }
      })();
    }, POLL_MS);
    return () => clearInterval(timer);
  }, [updatingFrom, queryClient]);

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setError(null);
    try {
      await action();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  const check = () =>
    void run(async () => {
      queryClient.setQueryData(queryKeys.update, await api.checkUpdate());
    });

  const apply = (s: UpdateStatus) =>
    void run(async () => {
      if (!s.latest) return;
      queryClient.setQueryData(queryKeys.update, await api.applyUpdate(s.latest.version));
      setUpdatingFrom(s.current);
    });

  const s = update.data;
  if (!s) {
    return (
      <>
        <h2>Versión</h2>
        <p className="muted">{update.isError ? 'No se pudo leer la versión.' : 'Cargando…'}</p>
      </>
    );
  }

  const updating = updatingFrom !== null;
  return (
    <>
      <div className="panel-head">
        <div>
          <h2>Versión</h2>
          <p>
            DontStopMeNow {s.current}
            {s.supported && !s.available && s.checkedAt !== null && ' · Estás en la última versión'}
          </p>
        </div>
        {s.supported && (
          <button type="button" onClick={check} disabled={busy || updating}>
            <Icon name="refrescar" size={18} />
            Buscar actualizaciones
          </button>
        )}
      </div>

      {s.desktopApp && (
        <p className="muted">
          La app se actualiza sola: baja las versiones nuevas y las instala al salir. Para instalarla antes,
          usá «Reiniciar para actualizar» en el ícono junto al reloj.
        </p>
      )}

      {!s.supported && !s.desktopApp && (
        <p className="muted">
          La actualización automática es del programa de Windows. Las versiones nuevas están en{' '}
          <a href={s.releasesUrl} target="_blank" rel="noreferrer">
            GitHub
          </a>
          .
        </p>
      )}

      {s.supported && s.available && s.latest && (
        <div className="update-available">
          <p>
            <span className="badge ok">Nueva</span> Está disponible la versión{' '}
            <strong>{s.latest.version}</strong>. Tu biblioteca, listas y celulares vinculados se conservan.
          </p>
          {s.latest.notes.trim() && (
            <details>
              <summary>Novedades</summary>
              <pre className="card">{s.latest.notes.trim()}</pre>
            </details>
          )}
          <div className="toolbar">
            <button type="button" className="primary" onClick={() => apply(s)} disabled={busy || updating}>
              Actualizar ahora
            </button>
            <a href={s.latest.url} target="_blank" rel="noreferrer">
              Ver en GitHub
            </a>
          </div>
        </div>
      )}

      {updating && (
        <p className="muted" role="status">
          {progressText(s, serverDown)}
        </p>
      )}
      {!updating && s.error && <p className="error">{s.error}</p>}
      {error && <p className="error">{error}</p>}
    </>
  );
}
