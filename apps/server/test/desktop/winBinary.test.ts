import { describe, expect, it } from 'vitest';
import { icoFile, setGuiSubsystem } from '../../src/desktop/winBinary.ts';

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47];

function solid(size: number, rgba: [number, number, number, number]): Uint8Array {
  const out = new Uint8Array(size * size * 4);
  for (let i = 0; i < size * size; i++) out.set(rgba, i * 4);
  return out;
}

describe('icoFile', () => {
  it('arma el encabezado y una entrada por imagen', () => {
    const ico = icoFile([
      { size: 16, rgba: solid(16, [255, 0, 0, 255]) },
      { size: 256, rgba: solid(256, [0, 0, 255, 255]) },
    ]);
    expect([ico.readUInt16LE(0), ico.readUInt16LE(2), ico.readUInt16LE(4)]).toEqual([0, 1, 2]);

    // Entrada de 16 px: DIB de 32 bits.
    expect(ico[6]).toBe(16);
    expect(ico.readUInt16LE(6 + 6)).toBe(32);
    const size16 = ico.readUInt32LE(6 + 8);
    expect(size16).toBe(40 + 16 * 16 * 4 + 16 * 4);
    const off16 = ico.readUInt32LE(6 + 12);
    expect(ico.readUInt32LE(off16)).toBe(40);
    expect(ico.readInt32LE(off16 + 8)).toBe(32); // alto doble: imagen + máscara

    // Entrada de 256 px: PNG, con ancho 0.
    expect(ico[22]).toBe(0);
    const off256 = ico.readUInt32LE(22 + 12);
    expect([...ico.subarray(off256, off256 + 4)]).toEqual(PNG_SIGNATURE);
    expect(off256 + ico.readUInt32LE(22 + 8)).toBe(ico.length);
  });

  it('la DIB empieza por el píxel de abajo a la izquierda, en orden BGRA', () => {
    const rgba = solid(16, [0, 0, 0, 255]);
    rgba.set([10, 20, 30, 40], (15 * 16 + 0) * 4); // fila de abajo, primera columna
    const ico = icoFile([{ size: 16, rgba }]);
    const pixels = ico.readUInt32LE(6 + 12) + 40;
    expect([...ico.subarray(pixels, pixels + 4)]).toEqual([30, 20, 10, 40]);
  });
});

/** PE mínimo: MZ, e_lfanew = 0x80, firma PE y el campo Subsystem del encabezado opcional. */
function fakePe(subsystem: number): Buffer {
  const buf = Buffer.alloc(0x200);
  buf.write('MZ', 0, 'latin1');
  buf.writeUInt32LE(0x80, 0x3c);
  buf.write('PE\0\0', 0x80, 'latin1');
  buf.writeUInt16LE(0x20b, 0x80 + 24); // PE32+
  buf.writeUInt16LE(subsystem, 0x80 + 24 + 68);
  buf[0x1ff] = 0xab;
  return buf;
}

describe('setGuiSubsystem', () => {
  it('pasa de consola (3) a ventanas (2) sin tocar el resto', () => {
    const exe = fakePe(3);
    const out = setGuiSubsystem(exe);
    expect(out.readUInt16LE(0x80 + 24 + 68)).toBe(2);
    expect(out[0x1ff]).toBe(0xab);
    expect(exe.readUInt16LE(0x80 + 24 + 68)).toBe(3); // no cambia el original
  });

  it('rechaza lo que no es un ejecutable de windows', () => {
    expect(() => setGuiSubsystem(Buffer.alloc(0x200))).toThrow();
    expect(() => setGuiSubsystem(fakePe(9))).toThrow();
  });
});
