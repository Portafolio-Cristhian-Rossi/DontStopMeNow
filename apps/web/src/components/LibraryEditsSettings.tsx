import { LibraryEditsFileSchema } from '@dsmn/shared';
import { useQueryClient } from '@tanstack/react-query';
import { useState, type ChangeEvent } from 'react';
import { api } from '../api/client.ts';
import { queryKeys } from '../api/queries.ts';

const FILE_NAME = 'dontstopmenow-arreglos.json';

/**
 * Respaldo de los arreglos de la biblioteca (créditos, marcas, datos corregidos y artistas unidos): viven en la base
 * del programa y no en los archivos, así que conviene poder guardarlos aparte.
 */
export function LibraryEditsSettings() {
  const queryClient = useQueryClient();
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function exportFile() {
    setBusy(true);
    setError(null);
    try {
      const file = await api.exportEdits();
      const url = URL.createObjectURL(
        new Blob([JSON.stringify(file, null, 2)], { type: 'application/json' }),
      );
      const link = document.createElement('a');
      link.href = url;
      link.download = FILE_NAME;
      link.click();
      URL.revokeObjectURL(url);
      setMessage('Arreglos exportados');
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  async function importFile(e: ChangeEvent<HTMLInputElement>) {
    const picked = e.target.files?.[0];
    e.target.value = '';
    if (!picked) return;
    setError(null);
    setMessage(null);
    let parsed;
    try {
      parsed = LibraryEditsFileSchema.safeParse(JSON.parse(await picked.text()));
    } catch {
      parsed = null;
    }
    if (!parsed?.success) {
      setError('Ese archivo no es un respaldo de arreglos');
      return;
    }
    setBusy(true);
    try {
      await api.importEdits(parsed.data);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: queryKeys.catalog }),
        queryClient.invalidateQueries({ queryKey: queryKeys.libraryEdits }),
      ]);
      setMessage('Arreglos importados');
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <h2>Arreglos de la biblioteca</h2>
      <p className="muted">
        Los créditos, las marcas, los datos corregidos y los artistas unidos se guardan en el programa, no en
        los archivos. Exportalos para tener un respaldo.
      </p>
      <div className="toolbar">
        <button type="button" disabled={busy} onClick={() => void exportFile()}>
          Exportar arreglos
        </button>
        <label className="button">
          Importar…
          <input
            type="file"
            accept="application/json,.json"
            aria-label="Importar arreglos"
            className="visually-hidden"
            disabled={busy}
            onChange={(e) => void importFile(e)}
          />
        </label>
      </div>
      {message && (
        <p className="muted" role="status">
          {message}
        </p>
      )}
      {error && <p className="error">{error}</p>}
    </>
  );
}
