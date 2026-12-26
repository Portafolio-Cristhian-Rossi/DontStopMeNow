import { crc32, deflateSync } from 'node:zlib';

/**
 * Utilidades binarias para el ejecutable de Windows, usadas al empaquetar (scripts/package.mjs y
 * scripts/make-icons.mjs las importan directo: Node quita los tipos, por eso nada de sintaxis exclusiva de TS).
 */

export interface IcoImage {
  /** Lado en píxeles (cuadrada). */
  size: number;
  /** Píxeles RGBA de arriba hacia abajo. */
  rgba: Uint8Array;
}

/** PNG de 8 bits RGBA, sin filtros. */
function png(size: number, rgba: Uint8Array): Buffer {
  const chunk = (type: string, data: Buffer) => {
    const head = Buffer.alloc(8);
    head.writeUInt32BE(data.length, 0);
    head.write(type, 4, 'latin1');
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(Buffer.concat([head.subarray(4), data])), 0);
    return Buffer.concat([head, data, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bits por canal
  ihdr[9] = 6; // RGBA
  const raw = Buffer.alloc(size * (size * 4 + 1));
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0; // sin filtro
    Buffer.from(rgba.buffer, rgba.byteOffset + y * size * 4, size * 4).copy(raw, y * (size * 4 + 1) + 1);
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

/** DIB de 32 bits como la guarda un .ico: encabezado, BGRA de abajo hacia arriba y máscara AND (en cero). */
function dib(size: number, rgba: Uint8Array): Buffer {
  const header = Buffer.alloc(40);
  header.writeUInt32LE(40, 0);
  header.writeInt32LE(size, 4);
  header.writeInt32LE(size * 2, 8); // alto doble: imagen + máscara
  header.writeUInt16LE(1, 12); // planos
  header.writeUInt16LE(32, 14); // bits por píxel
  const pixels = Buffer.alloc(size * size * 4);
  for (let y = 0; y < size; y++) {
    const src = (size - 1 - y) * size * 4;
    for (let x = 0; x < size; x++) {
      const s = src + x * 4;
      const d = (y * size + x) * 4;
      pixels[d] = rgba[s + 2]!;
      pixels[d + 1] = rgba[s + 1]!;
      pixels[d + 2] = rgba[s]!;
      pixels[d + 3] = rgba[s + 3]!;
    }
  }
  // Cada fila de la máscara ocupa múltiplos de 4 bytes.
  const maskRow = Math.ceil(size / 32) * 4;
  return Buffer.concat([header, pixels, Buffer.alloc(maskRow * size)]);
}

/** Archivo .ico: 256 px como PNG (lo admite desde Vista) y los tamaños chicos como DIB, que lee cualquier cosa. */
export function icoFile(images: IcoImage[]): Buffer {
  const data = images.map((img) => (img.size >= 256 ? png(img.size, img.rgba) : dib(img.size, img.rgba)));
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2); // ícono
  header.writeUInt16LE(images.length, 4);
  const entries = Buffer.alloc(16 * images.length);
  let offset = 6 + entries.length;
  images.forEach((img, i) => {
    const e = i * 16;
    entries[e] = img.size >= 256 ? 0 : img.size;
    entries[e + 1] = img.size >= 256 ? 0 : img.size;
    entries.writeUInt16LE(1, e + 4); // planos
    entries.writeUInt16LE(32, e + 6); // bits por píxel
    entries.writeUInt32LE(data[i]!.length, e + 8);
    entries.writeUInt32LE(offset, e + 12);
    offset += data[i]!.length;
  });
  return Buffer.concat([header, entries, ...data]);
}

const SUBSYSTEM_GUI = 2;
const SUBSYSTEM_CONSOLE = 3;

/**
 * Copia del ejecutable marcado como programa de ventanas: Windows ya no le abre una consola. El campo está en el
 * encabezado opcional del PE, en el mismo lugar para PE32 y PE32+.
 */
export function setGuiSubsystem(exe: Buffer): Buffer {
  if (exe.length < 0x40 || exe.toString('latin1', 0, 2) !== 'MZ')
    throw new Error('No es un ejecutable de Windows');
  const pe = exe.readUInt32LE(0x3c);
  if (pe + 24 + 70 > exe.length || exe.toString('latin1', pe, pe + 4) !== 'PE\0\0') {
    throw new Error('No es un ejecutable PE');
  }
  const field = pe + 24 + 68;
  const current = exe.readUInt16LE(field);
  if (current !== SUBSYSTEM_GUI && current !== SUBSYSTEM_CONSOLE) {
    throw new Error(`Subsistema inesperado: ${current}`);
  }
  const out = Buffer.from(exe);
  out.writeUInt16LE(SUBSYSTEM_GUI, field);
  return out;
}
