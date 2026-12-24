import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  UpdateError,
  compareVersions,
  downloadFile,
  fetchLatestRelease,
  parseChecksums,
  parseVersion,
} from '../../src/update/github.ts';
import { tmpDir } from '../helpers/fixtures.ts';

const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json' } });

describe('versiones', () => {
  it('compara mayor, menor y parche, con o sin v', () => {
    expect(compareVersions('0.2.0', '0.1.9')).toBeGreaterThan(0);
    expect(compareVersions('v1.0.0', '1.0.0')).toBe(0);
    expect(compareVersions('0.10.0', '0.9.0')).toBeGreaterThan(0);
    expect(compareVersions('1.0.0', '1.0.1')).toBeLessThan(0);
  });

  it('una pre-versión es menor que la final', () => {
    expect(compareVersions('1.0.0-beta', '1.0.0')).toBeLessThan(0);
    expect(compareVersions('1.0.0', '0.0.0-desarrollo')).toBeGreaterThan(0);
  });

  it('rechaza lo que no es X.Y.Z', () => {
    expect(parseVersion('1.2')).toBeNull();
    expect(parseVersion('latest')).toBeNull();
  });
});

describe('parseChecksums', () => {
  it('lee el formato de sha256sum, con y sin asterisco', () => {
    const a = 'a'.repeat(64);
    const b = 'B'.repeat(64);
    const sums = parseChecksums(`${a}  uno.zip\r\n${b} *dos.apk\nbasura\n`);
    expect(sums.get('uno.zip')).toBe(a);
    expect(sums.get('dos.apk')).toBe('b'.repeat(64));
    expect(sums.size).toBe(2);
  });
});

describe('fetchLatestRelease', () => {
  it('arma la versión sin la v y los archivos publicados', async () => {
    let asked = '';
    const release = await fetchLatestRelease({
      api: 'https://api.test/repos/x/y',
      userAgent: 'prueba',
      fetchFn: (async (url: string) => {
        asked = url;
        return json({
          tag_name: 'v0.2.0',
          body: 'Novedades',
          html_url: 'https://github.test/r/v0.2.0',
          published_at: '2026-12-01T00:00:00Z',
          assets: [{ name: 'a.zip', browser_download_url: 'https://dl.test/a.zip', size: 10 }],
        });
      }) as typeof fetch,
    });
    expect(asked).toBe('https://api.test/repos/x/y/releases/latest');
    expect(release).toEqual({
      version: '0.2.0',
      notes: 'Novedades',
      url: 'https://github.test/r/v0.2.0',
      publishedAt: '2026-12-01T00:00:00Z',
      assets: [{ name: 'a.zip', url: 'https://dl.test/a.zip', size: 10 }],
    });
  });

  it.each([
    [404, 'Todavía no hay versiones publicadas'],
    [403, 'GitHub limitó las consultas por un rato: probá de nuevo más tarde'],
    [500, 'GitHub respondió 500'],
  ])('traduce el %i a un mensaje', async (status, message) => {
    const fetchFn = (async () => json({}, status)) as unknown as typeof fetch;
    await expect(fetchLatestRelease({ api: 'x', userAgent: 'p', fetchFn })).rejects.toThrow(message);
  });

  it('sin conexión, un mensaje claro', async () => {
    const fetchFn = (async () => {
      throw new TypeError('fetch failed');
    }) as unknown as typeof fetch;
    await expect(fetchLatestRelease({ api: 'x', userAgent: 'p', fetchFn })).rejects.toBeInstanceOf(
      UpdateError,
    );
  });
});

describe('downloadFile', () => {
  it('guarda el archivo, informa el avance y devuelve el SHA-256', async () => {
    const data = Buffer.alloc(200_000, 7);
    const dest = join(await tmpDir(), 'bajado.zip');
    const progress: (number | null)[] = [];
    const hash = await downloadFile({
      url: 'https://dl.test/a.zip',
      dest,
      userAgent: 'p',
      onProgress: (p) => progress.push(p),
      fetchFn: (async () =>
        new Response(data, {
          headers: { 'content-length': String(data.length) },
        })) as unknown as typeof fetch,
    });
    expect(hash).toBe(createHash('sha256').update(data).digest('hex'));
    expect(await readFile(dest)).toEqual(data);
    expect(progress[0]).toBe(0);
    expect(progress.at(-1)).toBe(1);
  });
});
