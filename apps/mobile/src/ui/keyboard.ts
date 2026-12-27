/** Lo que se deja entre el campo y el borde del teclado (o de la vista). */
export const REVEAL_MARGIN = 16;

/**
 * Cuánto desplazar una lista para que un campo quede a la vista: positivo baja el contenido hacia arriba (el campo
 * sube), negativo lo trae desde arriba, 0 si ya se ve. `field` y `visible` van en coordenadas de la ventana;
 * `visible.bottom` es el borde de arriba del teclado si está abierto. Un campo más alto que lo visible queda con su
 * comienzo a la vista.
 */
export function revealOffset(
  field: { y: number; height: number },
  visible: { top: number; bottom: number },
  margin = REVEAL_MARGIN,
): number {
  const top = field.y - margin;
  const bottom = field.y + field.height + margin;
  if (top < visible.top) return top - visible.top;
  if (bottom <= visible.bottom) return 0;
  // Si no entra entero, se prioriza que se vea dónde se escribe (su comienzo).
  return Math.min(bottom - visible.bottom, top - visible.top);
}
