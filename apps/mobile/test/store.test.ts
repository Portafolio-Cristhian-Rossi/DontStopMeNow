import { DatabaseSync } from 'node:sqlite';
import { describe, expect, it } from 'vitest';
import { DEFAULT_CLEANUP } from '../src/core/cleanup.ts';
import { LocalStore } from '../src/core/store.ts';
import { makeCatalog, sqliteDb } from './helpers.ts';

const server = { serverId: 'srv', name: 'PC', url: 'http://192.168.1.10:4747', token: 'tok' };

describe('LocalStore', () => {
  it('guarda y lee servidor, catálogo y selección', () => {
    const store = new LocalStore(sqliteDb());
    expect(store.getServer()).toBeNull();
    store.setServer(server);
    store.updateServerUrl('http://192.168.1.77:4747');
    expect(store.getServer()).toEqual({ ...server, url: 'http://192.168.1.77:4747' });
    store.setCatalog(makeCatalog(), '"7"');
    expect(store.getCatalog()).toEqual({ catalog: makeCatalog(), etag: '"7"' });
    store.setSelected({ kind: 'album', id: 'al1' }, true);
    store.setSelected({ kind: 'playlist', id: 'p1' }, true);
    expect(store.getSelection()).toEqual([
      { kind: 'album', id: 'al1' },
      { kind: 'playlist', id: 'p1' },
    ]);
    store.replaceSelection([{ kind: 'playlist', id: 'p1' }]);
    expect(store.getSelection()).toEqual([{ kind: 'playlist', id: 'p1' }]);
  });

  it('setSelected es idempotente', () => {
    const store = new LocalStore(sqliteDb());
    store.setSelected({ kind: 'album', id: 'al1' }, true);
    store.setSelected({ kind: 'album', id: 'al1' }, true);
    expect(store.getSelection()).toHaveLength(1);
    store.setSelected({ kind: 'album', id: 'al1' }, false);
    expect(store.getSelection()).toHaveLength(0);
  });

  it('descargas, parciales y fallas', () => {
    const store = new LocalStore(sqliteDb());
    store.addDownload({ trackId: 't1', fingerprint: 'f1', path: '/m/t1.mp3', size: 10 });
    store.addDownload({ trackId: 't1', fingerprint: 'f2', path: '/m/t1.mp3', size: 11 });
    expect(store.getDownloads()).toEqual([{ trackId: 't1', fingerprint: 'f2', path: '/m/t1.mp3', size: 11 }]);
    store.removeDownload('t1');
    expect(store.getDownloads()).toEqual([]);
    store.setPartial('t2', 'f2', '{"x":1}');
    expect(store.getPartial('t2')).toEqual({ fingerprint: 'f2', state: '{"x":1}' });
    store.removePartial('t2');
    expect(store.getPartial('t2')).toBeNull();
    store.setFailures([{ trackId: 't3', error: 'boom' }]);
    expect(store.getFailures()).toEqual([{ trackId: 't3', error: 'boom' }]);
    store.setFailures([]);
    expect(store.getFailures()).toEqual([]);
  });

  it('clearServer conserva las descargas y la selección', () => {
    const store = new LocalStore(sqliteDb());
    store.setServer(server);
    store.setCatalog(makeCatalog(), '"1"');
    store.setSelected({ kind: 'album', id: 'al1' }, true);
    store.addDownload({ trackId: 't1', fingerprint: 'f1', path: '/m/t1.mp3', size: 10 });
    store.clearServer();
    expect(store.getServer()).toBeNull();
    expect(store.getCatalog()).toBeNull();
    expect(store.getSelection()).toEqual([{ kind: 'album', id: 'al1' }]);
    expect(store.getDownloads()).toHaveLength(1);
  });

  it('reabrir la base conserva los datos (migración idempotente)', () => {
    const raw = new DatabaseSync(':memory:');
    new LocalStore(sqliteDb(raw)).setServer(server);
    expect(new LocalStore(sqliteDb(raw)).getServer()).toEqual(server);
  });

  it('guarda el estado del reproductor y desvincular no lo borra', () => {
    const raw = new DatabaseSync(':memory:');
    const store = new LocalStore(sqliteDb(raw));
    expect(store.getPlayerState()).toBeNull();
    const state = {
      queue: {
        order: ['t2', 't1'],
        original: ['t1', 't2'],
        index: 1,
        shuffle: true,
        repeat: 'all' as const,
        nextCount: 0,
      },
      positionMs: 42_000,
    };
    store.setPlayerState(state);
    store.clearServer();
    expect(new LocalStore(sqliteDb(raw)).getPlayerState()).toEqual(state);
    store.setPlayerState(null);
    expect(store.getPlayerState()).toBeNull();
  });

  it('ajustes y ruta nueva de una descarga', () => {
    const store = new LocalStore(sqliteDb());
    expect(store.getSetting('musicFolder')).toBeNull();
    store.setSetting('musicFolder', 'content://sd/carpeta');
    expect(store.getSetting('musicFolder')).toBe('content://sd/carpeta');
    store.setSetting('musicFolder', null);
    expect(store.getSetting('musicFolder')).toBeNull();
    store.addDownload({ trackId: 't1', fingerprint: 'f1', path: '/m/t1.mp3', size: 10 });
    store.updateDownloadPath('t1', 'content://sd/Uno.mp3');
    expect(store.getDownloads()[0]?.path).toBe('content://sd/Uno.mp3');
  });
  describe('álbumes movidos', () => {
    it('reemplaza el álbum viejo por el nuevo sin duplicar', () => {
      const store = new LocalStore(sqliteDb());
      store.replaceSelection([
        { kind: 'album', id: 'A' },
        { kind: 'album', id: 'B' },
      ]);
      store.applyAlbumMoves({ A: 'B' });
      expect(store.getSelection()).toEqual([{ kind: 'album', id: 'B' }]);
    });

    it('conserva el lugar del álbum movido', () => {
      const store = new LocalStore(sqliteDb());
      store.replaceSelection([
        { kind: 'album', id: 'A' },
        { kind: 'playlist', id: 'A' },
        { kind: 'album', id: 'B' },
      ]);
      store.applyAlbumMoves({ A: 'C' });
      expect(store.getSelection()).toEqual([
        { kind: 'album', id: 'C' },
        { kind: 'playlist', id: 'A' },
        { kind: 'album', id: 'B' },
      ]);
    });

    it('un álbum que salió de uno marcado se marca al lado, una sola vez', () => {
      const store = new LocalStore(sqliteDb());
      store.replaceSelection([
        { kind: 'album', id: 'A' },
        { kind: 'album', id: 'Z' },
      ]);
      store.setCatalog({ ...makeCatalog(), albumSplits: { A: ['B', 'Z'], Q: ['R'] } }, '"8"');
      expect(store.getSelection()).toEqual([
        { kind: 'album', id: 'A' },
        { kind: 'album', id: 'B' },
        { kind: 'album', id: 'Z' },
      ]);
      // Si después se desmarca, no vuelve en la próxima sincronización.
      store.replaceSelection([{ kind: 'album', id: 'A' }]);
      store.setCatalog({ ...makeCatalog(), albumSplits: { A: ['B', 'Z'] } }, '"9"');
      expect(store.getSelection()).toEqual([{ kind: 'album', id: 'A' }]);
    });

    it('se aplican al guardar un catálogo que los trae', () => {
      const store = new LocalStore(sqliteDb());
      store.replaceSelection([{ kind: 'album', id: 'A' }]);
      store.setCatalog({ ...makeCatalog(), albumMoves: { A: 'C' } }, '"8"');
      expect(store.getSelection()).toEqual([{ kind: 'album', id: 'C' }]);
    });
  });
  describe('escuchas y fechas de marcado', () => {
    it('guarda la última escucha de cada canción', () => {
      const store = new LocalStore(sqliteDb());
      store.recordPlay('t1', 1000);
      store.recordPlay('t1', 500);
      store.recordPlay('t2', 2000);
      expect(store.lastPlays()).toEqual(
        new Map([
          ['t1', 1000],
          ['t2', 2000],
        ]),
      );
    });

    it('marcar guarda la fecha y podar no la reinicia', () => {
      let now = 1000;
      const store = new LocalStore(sqliteDb(), () => now);
      store.setSelected({ kind: 'album', id: 'al1' }, true);
      now = 5000;
      store.replaceSelection([
        { kind: 'album', id: 'al1' },
        { kind: 'playlist', id: 'p1' },
      ]);
      expect(store.selectionMarks()).toEqual(
        new Map([
          ['album:al1', 1000],
          ['playlist:p1', 5000],
        ]),
      );
    });

    it('volver a marcar actualiza la fecha', () => {
      let now = 1000;
      const store = new LocalStore(sqliteDb(), () => now);
      store.setSelected({ kind: 'album', id: 'al1' }, true);
      now = 9000;
      store.setSelected({ kind: 'album', id: 'al1' }, true);
      expect(store.selectionMarks().get('album:al1')).toBe(9000);
      expect(store.getSelection()).toEqual([{ kind: 'album', id: 'al1' }]);
    });

    it('lo marcado antes de esta versión toma la fecha de la actualización', () => {
      const db = new DatabaseSync(':memory:');
      db.exec(`CREATE TABLE selection (kind TEXT NOT NULL, id TEXT NOT NULL, position INTEGER NOT NULL,
               PRIMARY KEY (kind, id)); INSERT INTO selection VALUES ('album', 'al1', 0);`);
      const store = new LocalStore(sqliteDb(db), () => 7777);
      expect(store.selectionMarks()).toEqual(new Map([['album:al1', 7777]]));
      // Abrir de nuevo no la vuelve a cambiar.
      expect(new LocalStore(sqliteDb(db), () => 9999).selectionMarks().get('album:al1')).toBe(7777);
    });
    it('la limpieza arranca apagada y guarda lo elegido', () => {
      const store = new LocalStore(sqliteDb());
      expect(store.getCleanupSettings()).toEqual(DEFAULT_CLEANUP);
      store.setCleanupSettings({ days: 90, includePlaylists: true });
      expect(store.getCleanupSettings()).toEqual({ days: 90, includePlaylists: true });
    });

    it('el historial guarda los últimos 20, el más reciente primero, y se puede olvidar uno', () => {
      const store = new LocalStore(sqliteDb());
      for (let i = 0; i < 25; i++) {
        store.addCleanupHistory([{ kind: 'album', id: `a${i}`, name: `A${i}`, removedAt: i }]);
      }
      const history = store.cleanupHistory();
      expect(history).toHaveLength(20);
      expect(history[0]?.id).toBe('a24');
      store.forgetCleanup('album', 'a24');
      expect(store.cleanupHistory()[0]?.id).toBe('a23');
    });
  });
});
