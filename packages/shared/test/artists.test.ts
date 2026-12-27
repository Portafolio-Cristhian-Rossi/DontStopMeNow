import { describe, expect, it } from 'vitest';
import {
  VARIOUS_ARTISTS,
  artistImageKey,
  buildArtistIndex,
  type Album,
  type Credit,
  type Track,
} from '../src/index.ts';

const track = (id: string, albumId: string, artist: string, extra: Partial<Track> = {}): Track => ({
  id,
  title: id,
  artist,
  albumId,
  trackNo: null,
  discNo: null,
  durationMs: 1000,
  size: 1,
  format: 'mp3',
  fingerprint: `fp-${id}`,
  coverId: null,
  available: true,
  ...extra,
});

const album = (id: string, artist: string, trackIds: string[], coverId: string | null = null): Album => ({
  id,
  title: id,
  artist,
  year: null,
  coverId,
  trackIds,
});

const c = (name: string, role: Credit['role']): Credit => ({ name, role });

/** Soda Stereo con dos propias, un remix de DJ Kolo, un cover de Fulana y Daft Punk feat. Pharrell. */
function sample() {
  const tracks: Track[] = [
    track('persiana', 'signos', 'Soda Stereo'),
    track('ligera', 'signos', 'Soda Stereo'),
    track('remix', 'remixes', 'Soda Stereo', {
      credits: [c('Soda Stereo', 'main'), c('DJ Kolo', 'remixer')],
      versionTags: ['remix'],
    }),
    track('cover', 'fulana', 'Fulana', {
      credits: [c('Fulana', 'main'), c('Soda Stereo', 'original')],
      versionTags: ['cover'],
    }),
    track('lucky', 'ram', 'Daft Punk', {
      credits: [c('Daft Punk', 'main'), c('Pharrell Williams', 'featured')],
    }),
  ];
  const albums: Album[] = [
    album('signos', 'Soda Stereo', ['persiana', 'ligera'], 'cov-signos'),
    album('remixes', 'Soda Stereo', ['remix']),
    album('fulana', 'Fulana', ['cover']),
    album('ram', 'Daft Punk', ['lucky']),
  ];
  return { albums, tracks };
}

const find = (index: ReturnType<typeof buildArtistIndex>, name: string) => index.find((a) => a.name === name);

describe('buildArtistIndex', () => {
  it('reparte las canciones de cada artista en secciones', () => {
    const index = buildArtistIndex(sample());
    expect(find(index, 'Soda Stereo')!.sections).toEqual({
      songs: ['persiana', 'ligera'],
      remixes: ['remix'],
      versions: ['cover'],
      covers: [],
      appearsIn: [],
    });
    expect(find(index, 'Fulana')!.sections.covers).toEqual(['cover']);
    expect(find(index, 'DJ Kolo')!.sections).toMatchObject({ songs: [], appearsIn: ['remix'] });
    expect(find(index, 'Pharrell Williams')!.sections).toMatchObject({ songs: [], appearsIn: ['lucky'] });
  });

  it('reproducir usa las propias y los covers; álbumes y portada salen de ahí', () => {
    const soda = find(buildArtistIndex(sample()), 'Soda Stereo')!;
    expect(soda.playIds).toEqual(['persiana', 'ligera']);
    expect(soda.albumIds).toEqual(['signos']);
    expect(soda.coverId).toBe('cov-signos');
  });

  it('sin imagen elegida usa la portada de un álbum suyo; las opciones son sus portadas sin repetir', () => {
    const { albums, tracks } = sample();
    tracks.push(track('nada', 'nada-album', 'Soda Stereo'));
    albums.push(album('nada-album', 'Soda Stereo', ['nada'], 'cov-nada'));
    albums.push(album('copia', 'Soda Stereo', [], 'cov-signos'));
    const soda = find(buildArtistIndex({ albums, tracks }), 'Soda Stereo')!;
    expect(soda.coverId).toBe('cov-signos');
    expect(soda.customImage).toBe(false);
    expect(soda.coverChoices).toEqual(['cov-signos', 'cov-nada']);
  });

  it('la imagen elegida en la compu gana sobre la automática, sin importar mayúsculas', () => {
    const catalog = { ...sample(), artistImages: { [artistImageKey('SODA STEREO')]: 'cov-propia' } };
    const soda = find(buildArtistIndex(catalog), 'Soda Stereo')!;
    expect(soda.coverId).toBe('cov-propia');
    expect(soda.customImage).toBe(true);
    expect(soda.coverChoices).toEqual(['cov-signos']);
    expect(find(buildArtistIndex(catalog), 'Fulana')!.customImage).toBe(false);
  });

  it('a un invitado le ofrece las portadas de donde aparece', () => {
    const { albums, tracks } = sample();
    albums[3] = album('ram', 'Daft Punk', ['lucky'], 'cov-ram');
    expect(find(buildArtistIndex({ albums, tracks }), 'Pharrell Williams')!.coverChoices).toEqual([
      'cov-ram',
    ]);
  });

  it('un artista que solo aparece de invitado se reproduce desde sus apariciones', () => {
    expect(find(buildArtistIndex(sample()), 'Pharrell Williams')!.playIds).toEqual(['lucky']);
  });

  it('el mismo artista escrito distinto es una sola entrada', () => {
    const { albums, tracks } = sample();
    tracks.push(track('otra', 'sueltas', 'SODA STEREO'));
    albums.push(album('sueltas', 'SODA STEREO', ['otra']));
    const index = buildArtistIndex({ albums, tracks });
    expect(index.filter((a) => a.name.toLowerCase() === 'soda stereo')).toHaveLength(1);
    expect(find(index, 'Soda Stereo')!.sections.songs).toEqual(['persiana', 'ligera', 'otra']);
  });

  it('en un álbum de varios artistas cuenta el artista de cada canción', () => {
    const tracks = [track('a', 'mix', 'Atlus'), track('b', 'mix', 'Queen')];
    const index = buildArtistIndex({ albums: [album('mix', VARIOUS_ARTISTS, ['a', 'b'])], tracks });
    expect(index.map((a) => a.name)).toEqual(['Atlus', 'Queen']);
  });

  it('sin créditos usa el artista de la canción como principal (servidores viejos)', () => {
    const index = buildArtistIndex({
      albums: [album('x', 'Queen', ['a'])],
      tracks: [track('a', 'x', 'Queen')],
    });
    expect(index).toEqual([expect.objectContaining({ name: 'Queen', albumIds: ['x'], playIds: ['a'] })]);
  });
});

describe('buildArtistIndex con bibliotecas grandes', () => {
  it('10000 álbumes y 120000 canciones se agrupan en menos de 2 s', () => {
    const albums: Album[] = [];
    const tracks: Track[] = [];
    for (let a = 0; a < 10000; a++) {
      const artist = `Artista ${a % 3400}`;
      const ids = Array.from({ length: 12 }, (_, i) => `t${a}-${i}`);
      ids.forEach((id) => tracks.push(track(id, `al${a}`, artist)));
      albums.push(album(`al${a}`, artist, ids, a % 2 ? `c${a}` : null));
    }
    const t0 = performance.now();
    const index = buildArtistIndex({ albums, tracks });
    expect(performance.now() - t0).toBeLessThan(2000);
    expect(index).toHaveLength(3400);
    expect(index.find((e) => e.name === 'Artista 1')!.albumIds).toEqual(['al1', 'al3401', 'al6801']);
  });
});
