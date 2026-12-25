/** Cuánto dura la vista previa de una canción que todavía no se bajó. */
export const PREVIEW_MS = 30_000;

/**
 * Desde dónde arranca la vista previa: en canciones largas, a los 30 s (pasada la intro, donde suele estar
 * lo reconocible); en las cortas, desde el principio.
 */
export function previewStartMs(durationMs: number): number {
  return durationMs > 90_000 ? 30_000 : 0;
}
