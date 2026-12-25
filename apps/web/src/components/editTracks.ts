type Listener = (trackIds: string[]) => void;
const listeners = new Set<Listener>();

/** Abre el diálogo "Editar datos" desde cualquier parte (el menú de una fila, la barra de selección). */
export function requestEditTracks(trackIds: string[]): void {
  for (const listener of listeners) listener(trackIds);
}

export function onEditTracksRequest(listener: Listener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
