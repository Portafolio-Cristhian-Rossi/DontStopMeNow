import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { UpdateStatus } from '@dsmn/shared';
import { describe, expect, it, vi } from 'vitest';
import {
  UpdateConflict,
  WORK_DIR,
  createUpdater,
  removeLeftovers,
  type UpdaterDeps,
} from '../../src/update/updater.ts';
import { tmpDir } from '../helpers/fixtures.ts';

const ASSET = 'DontStopMeNow-windows-x64.zip';
const ZIP = Buffer.from('contenido del zip');
const sha = (b: Buffer) => createHash('sha256').update(b).digest('hex');

/** GitHub falso: la Release, la lista de sumas y el .zip. */
function fakeGithub(opts: { version?: string; sums?: string | null } = {}) {
  const version = opts.version ?? '0.2.0';
  const sums = opts.sums === undefined ? `${sha(ZIP)}  ${ASSET}\n` : opts.sums;
  const assets = [{ name: ASSET, browser_download_url: 'https://dl.test/zip', size: ZIP.length }];
  if (sums !== null)
    assets.push({ name: 'SHA256SUMS.txt', browser_download_url: 'https://dl.test/sums', size: 1 });
  return (async (url: string) => {
    if (url.endsWith('/releases/latest')) {
      return new Response(
        JSON.stringify({ tag_name: `v${version}`, body: 'Notas', html_url: 'https://gh.test/r', assets }),
      );
    }
    if (url === 'https://dl.test/sums') return new Response(sums);
    if (url === 'https://dl.test/zip') return new Response(ZIP);
    return new Response('no', { status: 404 });
  }) as unknown as typeof fetch;
}

/** Instalación actual: ejecutable, web y LEEME de la versión vieja. */
async function makeInstall(): Promise<string> {
  const dir = await tmpDir();
  await writeFile(join(dir, 'DontStopMeNow.exe'), 'viejo');
  await mkdir(join(dir, 'web'));
  await writeFile(join(dir, 'web', 'index.html'), 'web vieja');
  await writeFile(join(dir, 'LEEME.txt'), 'leeme viejo');
  return dir;
}

/** "Descomprime" armando la carpeta que trae el .zip publicado. */
async function fakeExtract(_zip: string, dest: string): Promise<void> {
  const root = join(dest, 'DontStopMeNow-windows-x64');
  await mkdir(join(root, 'web'), { recursive: true });
  await writeFile(join(root, 'DontStopMeNow.exe'), 'nuevo');
  await writeFile(join(root, 'web', 'index.html'), 'web nueva');
  await writeFile(join(root, 'LEEME.txt'), 'leeme nuevo');
}

async function setup(overrides: Partial<UpdaterDeps> = {}) {
  const installDir = await makeInstall();
  const restart = vi.fn(async () => {});
  const updater = createUpdater({
    current: '0.1.0',
    supported: true,
    installDir,
    exeName: 'DontStopMeNow.exe',
    assetName: ASSET,
    api: 'https://api.test/repos/x/y',
    userAgent: 'prueba',
    fetchFn: fakeGithub(),
    extract: fakeExtract,
    restart,
    cleanupRetryMs: 1,
    ...overrides,
  });
  return { installDir, restart, updater };
}

/** Espera a que la actualización en segundo plano termine (reinicio o error). */
async function settled(updater: { status(): UpdateStatus }): Promise<UpdateStatus> {
  await vi.waitFor(() => {
    const s = updater.status();
    if (s.phase !== 'restarting' && s.phase !== 'idle') throw new Error('todavía trabajando');
  });
  return updater.status();
}

describe('actualizador', () => {
  it('detecta una versión nueva', async () => {
    const { updater } = await setup();
    const s = await updater.check();
    expect(s.available).toBe(true);
    expect(s.latest?.version).toBe('0.2.0');
    expect(s.checkedAt).not.toBeNull();
    expect(s.error).toBeNull();
  });

  it('con la misma versión, no hay nada para instalar', async () => {
    const { updater } = await setup({ fetchFn: fakeGithub({ version: '0.1.0' }) });
    expect((await updater.check()).available).toBe(false);
    expect(() => updater.apply('0.1.0')).toThrow(UpdateConflict);
  });

  it('el error de la consulta queda en el estado', async () => {
    const fetchFn = (async () => new Response('', { status: 403 })) as unknown as typeof fetch;
    const { updater } = await setup({ fetchFn });
    const s = await updater.check();
    expect(s.error).toMatch(/limitó/);
    expect(s.phase).toBe('idle');
  });

  it('baja, verifica, reemplaza los archivos y reinicia', async () => {
    const { installDir, restart, updater } = await setup();
    await updater.check();
    updater.apply('0.2.0');
    const s = await settled(updater);
    expect(s.error).toBeNull();
    expect(s.phase).toBe('restarting');
    expect(restart).toHaveBeenCalledOnce();
    expect(await readFile(join(installDir, 'DontStopMeNow.exe'), 'utf8')).toBe('nuevo');
    expect(await readFile(join(installDir, 'web', 'index.html'), 'utf8')).toBe('web nueva');
    expect(await readFile(join(installDir, 'LEEME.txt'), 'utf8')).toBe('leeme nuevo');
    expect(await readFile(join(installDir, 'DontStopMeNow.exe.old'), 'utf8')).toBe('viejo');
    expect(existsSync(join(installDir, 'web.old', 'index.html'))).toBe(true);
  });

  it('respeta el nombre del ejecutable en uso', async () => {
    const { installDir, updater } = await setup({ exeName: 'Musica.exe' });
    await writeFile(join(installDir, 'Musica.exe'), 'viejo renombrado');
    await updater.check();
    updater.apply('0.2.0');
    await settled(updater);
    expect(await readFile(join(installDir, 'Musica.exe'), 'utf8')).toBe('nuevo');
  });

  it('si la suma no coincide, no toca nada', async () => {
    const { installDir, restart, updater } = await setup({
      fetchFn: fakeGithub({ sums: `${'0'.repeat(64)}  ${ASSET}\n` }),
    });
    await updater.check();
    updater.apply('0.2.0');
    const s = await settled(updater);
    expect(s.phase).toBe('idle');
    expect(s.error).toMatch(/no coincide/);
    expect(restart).not.toHaveBeenCalled();
    expect(await readFile(join(installDir, 'DontStopMeNow.exe'), 'utf8')).toBe('viejo');
    expect(existsSync(join(installDir, WORK_DIR))).toBe(false);
  });

  it('una versión sin SHA256SUMS no se instala', async () => {
    const { installDir, updater } = await setup({ fetchFn: fakeGithub({ sums: null }) });
    await updater.check();
    updater.apply('0.2.0');
    const s = await settled(updater);
    expect(s.error).toMatch(/SHA256SUMS\.txt/);
    expect(await readFile(join(installDir, 'DontStopMeNow.exe'), 'utf8')).toBe('viejo');
  });

  it('si lo descomprimido no tiene el ejecutable, no toca nada', async () => {
    const { installDir, updater } = await setup({
      extract: async (_zip, dest) => {
        await writeFile(join(dest, 'otra-cosa.txt'), '');
      },
    });
    await updater.check();
    updater.apply('0.2.0');
    const s = await settled(updater);
    expect(s.error).toMatch(/no tiene el ejecutable/);
    expect(await readFile(join(installDir, 'DontStopMeNow.exe'), 'utf8')).toBe('viejo');
  });

  it('rechaza actualizar fuera de Windows, otra versión o dos veces a la vez', async () => {
    const off = await setup({ supported: false });
    await off.updater.check();
    expect(() => off.updater.apply('0.2.0')).toThrow('Solo el programa de Windows se actualiza solo');

    const { updater } = await setup();
    expect(() => updater.apply('0.2.0')).toThrow(UpdateConflict); // todavía sin consultar
    await updater.check();
    expect(() => updater.apply('0.3.0')).toThrow(/buscá actualizaciones de nuevo/);
    updater.apply('0.2.0');
    expect(() => updater.apply('0.2.0')).toThrow(/Ya se está/);
    await settled(updater);
  });

  it('dentro de la app de escritorio lo dice: esa app se actualiza sola por su cuenta', async () => {
    const { updater } = await setup({ supported: false, desktopApp: true });
    expect(updater.status()).toMatchObject({ supported: false, desktopApp: true });
    const plain = await setup();
    expect(plain.updater.status().desktopApp).toBe(false);
  });

  it('al arrancar borra los .old que dejó la actualización y la carpeta de trabajo', async () => {
    const dir = await makeInstall();
    await writeFile(join(dir, 'DontStopMeNow.exe.old'), 'viejo');
    await mkdir(join(dir, 'web.old'));
    await mkdir(join(dir, WORK_DIR));
    await writeFile(join(dir, 'mio.old'), 'no es de la actualización');
    expect(await removeLeftovers(dir)).toBe(true);
    expect((await readdir(dir)).sort()).toEqual(['DontStopMeNow.exe', 'LEEME.txt', 'mio.old', 'web']);
  });
});
