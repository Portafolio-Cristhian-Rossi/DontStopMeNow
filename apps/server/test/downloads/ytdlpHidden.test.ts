import * as childProcess from 'node:child_process';
import { describe, expect, it, vi } from 'vitest';
import { buildDownloadArgs } from '../../src/downloads/recipe.ts';
import { createYtDlp } from '../../src/downloads/ytdlp.ts';
import { tmpDir } from '../helpers/fixtures.ts';
import { installFakeYtDlp } from '../helpers/ytdlp.ts';

// Se mira con qué opciones se lanza cada programa, sin dejar de lanzarlo de verdad.
const execCalls: unknown[][] = [];
vi.mock('node:child_process', async (importOriginal) => {
  const actual = await importOriginal<typeof childProcess>();
  return {
    ...actual,
    execFile: (...args: unknown[]) => {
      execCalls.push(args);
      return (actual.execFile as (...a: unknown[]) => unknown)(...args);
    },
  };
});

describe('yt-dlp sin ventanas negras (la app de escritorio no tiene consola)', () => {
  it.runIf(process.platform === 'win32')(
    'cancelar una descarga cierra yt-dlp sin abrir una consola',
    async () => {
      const fake = await installFakeYtDlp();
      const dest = await tmpDir();
      const yt = createYtDlp({ command: process.execPath, prefixArgs: [fake] });
      const ac = new AbortController();
      const args = buildDownloadArgs({
        videoUrl: 'https://www.youtube.com/watch?v=hang1',
        destDir: dest,
        tempDir: await tmpDir(),
        position: 1,
        numberWidth: 2,
      });
      const p = yt.downloadOne(args, () => {}, ac.signal);
      setTimeout(() => ac.abort(), 100);
      await expect(p).rejects.toThrow('Cancelada');
      const taskkill = execCalls.find((c) => c[0] === 'taskkill');
      expect(taskkill?.[2]).toMatchObject({ windowsHide: true });
    },
  );
});
