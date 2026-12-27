import { describe, expect, it } from 'vitest';
import { artistImageKey, type Album } from '@dsmn/shared';
import {
  artistDetails,
  artistPageFor,
  entrySize,
  libraryView,
  moreFromArtist,
  searchTracks,
  selectionSummary,
} from '../src/core/library.ts';
import { makeCatalog, makeTrack } from './helpers.ts';

describe('libraryView', () => {
  it('solo muestra lo descargado y oculta álbumes y listas vacíos', () => {
    const catalog = makeCatalog({
      tracks: [
        makeTrack('t1', { artist: 'Zeta' }),
        makeTrack('t2', { artist: 'Zeta' }),
        makeTrack('t3', { albumId: 'al2', artist: 'Björk' }),
      ],
      albums: [
        { id: 'al1', title: 'Disco', artist: 'Zeta', year: null, coverId: null, trackIds: ['t1', 't2'] },
        { id: 'al2', title: 'Homogenic', artist: 'Björk', year: null, coverId: null, trackIds: ['t3'] },
      ],
      playlists: [
        { id: 'p1', name: 'Mix', type: 'manual', folder: null, trackIds: ['t2', 't3'] },
        { id: 'p2', name: 'Vacía', type: 'manual', folder: null, trackIds: ['t3'] },
      ],
    });
    const view = libraryView(catalog, new Set(['t1', 't2']));
    expect(view.albums.map((a) => [a.id, a.trackIds])).toEqual([['al1', ['t1', 't2']]]);
    expect(view.playlists.map((p) => [p.id, p.trackIds])).toEqual([['p1', ['t2']]]);
    expect(view.tracks.map((t) => t.id)).toEqual(['t1', 't2']);
    expect(view.artists.map((a) => [a.name, a.albumIds, a.playIds, a.sections.songs])).toEqual([
      ['Zeta', ['al1'], ['t1', 't2'], ['t1', 't2']],
    ]);
  });

  it('usa la imagen de artista elegida en la compu', () => {
    const catalog = makeCatalog({
      tracks: [makeTrack('t1', { artist: 'Zeta' })],
      albums: [
        { id: 'al1', title: 'Disco', artist: 'Zeta', year: null, coverId: 'c-disco', trackIds: ['t1'] },
      ],
      artistImages: { [artistImageKey('Zeta')]: 'c-foto' },
    });
    const [zeta] = libraryView(catalog, new Set(['t1'])).artists;
    expect(zeta).toMatchObject({ name: 'Zeta', coverId: 'c-foto', customImage: true });
  });

  it('ordena artistas con criterio español', () => {
    const catalog = makeCatalog({
      tracks: [
        makeTrack('a', { albumId: 'x', artist: 'Ñandú' }),
        makeTrack('b', { albumId: 'y', artist: 'Nada' }),
      ],
      albums: [
        { id: 'x', title: 'X', artist: 'Ñandú', year: null, coverId: null, trackIds: ['a'] },
        { id: 'y', title: 'Y', artist: 'Nada', year: null, coverId: null, trackIds: ['b'] },
      ],
      playlists: [],
    });
    expect(libraryView(catalog, new Set(['a', 'b'])).artists.map((a) => a.name)).toEqual(['Nada', 'Ñandú']);
  });

  it('en un álbum de Varios artistas cada canción cuenta también para su artista', () => {
    const catalog = makeCatalog({
      tracks: [
        makeTrack('s1', { albumId: 'mix', artist: 'Soda Stereo', coverId: 'c1' }),
        makeTrack('s2', { albumId: 'mix', artist: 'Rata Blanca' }),
        makeTrack('s3', { albumId: 'disco', artist: 'Soda Stereo' }),
      ],
      albums: [
        {
          id: 'mix',
          title: 'Mix',
          artist: 'Varios artistas',
          year: null,
          coverId: null,
          trackIds: ['s1', 's2'],
        },
        {
          id: 'disco',
          title: 'Canción Animal',
          artist: 'Soda Stereo',
          year: null,
          coverId: 'c2',
          trackIds: ['s3'],
        },
      ],
      playlists: [],
    });
    const artists = libraryView(catalog, new Set(['s1', 's2', 's3'])).artists;
    expect(artists.map((a) => [a.name, a.albumIds, a.playIds, a.coverId])).toEqual([
      ['Rata Blanca', ['mix'], ['s2'], null],
      // La foto sale de un álbum propio antes que de una playlist de varios.
      ['Soda Stereo', ['mix', 'disco'], ['s1', 's3'], 'c2'],
    ]);
  });

  it('separa remixes, versiones de otros y apariciones; solo cuenta lo descargado', () => {
    const catalog = makeCatalog({
      tracks: [
        makeTrack('persiana', { albumId: 'signos', artist: 'Soda Stereo' }),
        makeTrack('remix', {
          albumId: 'signos',
          artist: 'Soda Stereo',
          credits: [
            { name: 'Soda Stereo', role: 'main' },
            { name: 'DJ Kolo', role: 'remixer' },
          ],
          versionTags: ['remix'],
        }),
        makeTrack('cover', {
          albumId: 'fulana',
          artist: 'Fulana',
          credits: [
            { name: 'Fulana', role: 'main' },
            { name: 'Soda Stereo', role: 'original' },
          ],
          versionTags: ['cover'],
        }),
        makeTrack('ligera', { albumId: 'signos', artist: 'Soda Stereo' }),
      ],
      albums: [
        {
          id: 'signos',
          title: 'Signos',
          artist: 'Soda Stereo',
          year: null,
          coverId: null,
          trackIds: ['persiana', 'remix', 'ligera'],
        },
        { id: 'fulana', title: 'Fulana', artist: 'Fulana', year: null, coverId: null, trackIds: ['cover'] },
      ],
      playlists: [],
    });
    const artists = libraryView(catalog, new Set(['persiana', 'remix', 'cover'])).artists;
    const soda = artists.find((a) => a.name === 'Soda Stereo')!;
    expect(soda.sections.songs).toEqual(['persiana']);
    expect(soda.sections.remixes.length).toBe(1);
    expect(soda.sections.versions).toEqual(['cover']);
    expect(soda.playIds).toEqual(['persiana']);
    expect(artists.find((a) => a.name === 'DJ Kolo')?.sections.appearsIn).toEqual(['remix']);
  });

  it('favoritas: solo las descargadas, la última marcada primero y una vez por huella', () => {
    const catalog = makeCatalog({
      tracks: [
        makeTrack('a', { favoritedAt: 100, fingerprint: 'fa' }),
        makeTrack('b', { favoritedAt: 300, fingerprint: 'fb' }),
        makeTrack('b2', { favoritedAt: 300, fingerprint: 'fb' }),
        makeTrack('c', { favoritedAt: 200, fingerprint: 'fc' }),
        makeTrack('d', { fingerprint: 'fd' }),
      ],
    });
    const view = libraryView(catalog, new Set(['a', 'b', 'b2', 'd']));
    expect(view.favorites.map((t) => t.id)).toEqual(['b', 'a']);
  });
});

describe('selectionSummary', () => {
  it('cuenta una vez las canciones compartidas', () => {
    expect(
      selectionSummary(makeCatalog(), [
        { kind: 'album', id: 'al1' },
        { kind: 'playlist', id: 'p1' },
      ]),
    ).toEqual({ trackCount: 3, bytes: 300 });
  });

  it('ignora selecciones que ya no existen', () => {
    expect(selectionSummary(makeCatalog(), [{ kind: 'album', id: 'nope' }])).toEqual({
      trackCount: 0,
      bytes: 0,
    });
  });

  it('entrySize suma tamaños', () => {
    expect(entrySize(makeCatalog(), ['t1', 't2'])).toBe(200);
  });
});

describe('artistDetails', () => {
  const sections = { songs: [], remixes: [], versions: [], covers: [], appearsIn: [] };
  it('cuenta canciones propias (con covers) y álbumes; si solo aparece, sus apariciones', () => {
    expect(
      artistDetails({
        name: 'A',
        albumIds: ['al1'],
        coverId: null,
        customImage: false,
        coverChoices: [],
        sections: { ...sections, songs: ['t1'], covers: ['t2'], remixes: ['t3'] },
        playIds: ['t1', 't2'],
      }),
    ).toBe('2 canciones · 1 álbum');
    expect(
      artistDetails({
        name: 'B',
        albumIds: [],
        coverId: null,
        customImage: false,
        coverChoices: [],
        sections: { ...sections, appearsIn: ['t3'] },
        playIds: ['t3'],
      }),
    ).toBe('1 aparición');
  });
});

describe('artistPageFor', () => {
  const catalog = makeCatalog({
    tracks: [
      makeTrack('t1', {
        artist: 'Zeta',
        credits: [
          { name: 'Björk', role: 'featured' },
          { name: 'Zeta', role: 'main' },
        ],
      }),
      makeTrack('t2', { artist: 'Björk' }),
    ],
    albums: [
      { id: 'al1', title: 'Disco', artist: 'Zeta', year: null, coverId: null, trackIds: ['t1', 't2'] },
    ],
    playlists: [],
  });

  it('prefiere un artista principal con página', () => {
    const view = libraryView(catalog, new Set(['t1', 't2']));
    expect(artistPageFor(catalog.tracks[0]!, view)).toBe('Zeta');
  });

  it('sin la canción descargada no hay página', () => {
    const view = libraryView(catalog, new Set(['t2']));
    expect(artistPageFor(catalog.tracks[0]!, view)).toBeNull();
  });
});

describe('moreFromArtist', () => {
  const album = (id: string, artist: string, year: number | null = null): Album => ({
    id,
    title: id,
    artist,
    year,
    coverId: null,
    trackIds: [`${id}-t`],
  });

  it('trae los otros álbumes del mismo artista, por año y título', () => {
    const albums = [
      album('a', 'Artista', 2010),
      album('c', 'artista ', null),
      album('b', 'ARTISTA', 2001),
      album('x', 'Otro'),
    ];
    const catalog = makeCatalog({
      albums,
      tracks: albums.map((a) => makeTrack(`${a.id}-t`, { albumId: a.id, artist: a.artist })),
      playlists: [],
    });
    const view = libraryView(catalog, new Set(catalog.tracks.map((t) => t.id)));
    expect(moreFromArtist(view, albums[0]!).map((a) => a.id)).toEqual(['b', 'c']);
  });
});

describe('searchTracks', () => {
  const catalog = makeCatalog({
    tracks: [
      makeTrack('t1', { title: 'Canción del sol', artist: 'Zeta' }),
      makeTrack('t2', { title: 'Sol de noche', artist: 'Björk', albumId: 'al2' }),
      makeTrack('t3', { title: 'Lluvia', artist: 'Zeta' }),
      makeTrack('t1b', { title: 'Canción del sol', artist: 'Zeta', fingerprint: 'fp-t1' }),
      makeTrack('t4', { title: 'Otra', artist: 'Nadie', albumId: 'al2' }),
    ],
    albums: [
      { id: 'al1', title: 'Disco', artist: 'Zeta', year: null, coverId: null, trackIds: ['t1', 't3', 't1b'] },
      {
        id: 'al2',
        title: 'Álbum Soleado',
        artist: 'Björk',
        year: null,
        coverId: null,
        trackIds: ['t2', 't4'],
      },
    ],
    playlists: [],
  });
  const ids = (q: string, exclude: string[] = []) =>
    searchTracks(catalog, q, new Set(exclude)).map((t) => t.id);

  it('busca por título, artista y álbum sin importar tildes', () => {
    expect(ids('bjork')).toEqual(['t2']);
    expect(ids('soleado')).toEqual(['t4', 't2']);
    expect(ids('lluvia')).toEqual(['t3']);
  });

  it('no repite copias ni trae lo que ya está en la lista', () => {
    expect(ids('cancion')).toEqual(['t1']);
    // t1b es otra copia de t1: si t1 ya está en la lista, tampoco aparece.
    expect(ids('sol', ['t1'])).toEqual(['t2', 't4']);
  });

  it('con consulta vacía no trae nada', () => {
    expect(ids('   ')).toEqual([]);
  });

  it('pone primero lo que empieza con la consulta', () => {
    expect(ids('sol')).toEqual(['t2', 't1', 't4']);
  });
});
