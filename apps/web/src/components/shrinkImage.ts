/** Lado de la imagen de artista que se sube: se ve como mucho a unos 200 px, así que alcanza y sobra. */
export const ARTIST_IMAGE_SIZE = 600;

/** Cuadrado centrado que se recorta de una imagen de `width`×`height`, y su lado final (nunca se agranda). */
export function squareCrop(
  width: number,
  height: number,
  size: number,
): { sx: number; sy: number; side: number; out: number } {
  const side = Math.min(width, height);
  return {
    sx: Math.round((width - side) / 2),
    sy: Math.round((height - side) / 2),
    side,
    out: Math.min(side, size),
  };
}

/**
 * Recorta la imagen cuadrada (el centro) y la achica a 600×600 como JPEG. Así una foto de varios MB pesa unos pocos
 * KB y viaja liviana al celular.
 */
export async function shrinkImage(file: Blob, size = ARTIST_IMAGE_SIZE): Promise<Blob> {
  const bitmap = await createImageBitmap(file);
  try {
    const { sx, sy, side, out } = squareCrop(bitmap.width, bitmap.height, size);
    const canvas = document.createElement('canvas');
    canvas.width = out;
    canvas.height = out;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('No se pudo preparar la imagen');
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(bitmap, sx, sy, side, side, 0, 0, out, out);
    return await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob(
        (blob) => (blob ? resolve(blob) : reject(new Error('No se pudo preparar la imagen'))),
        'image/jpeg',
        0.88,
      ),
    );
  } finally {
    bitmap.close();
  }
}
