/** Agrega al final o quita la canción elegida, sin duplicados ni cambiar el orden del resto. */
export function togglePicked(ids: string[], id: string): string[] {
  return ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id];
}
