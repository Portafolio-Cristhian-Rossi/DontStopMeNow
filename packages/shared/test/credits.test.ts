import { describe, expect, it } from 'vitest';
import {
  KNOWN_VERSION_TAGS,
  creditNote,
  detectCredits,
  reversedSongTitle,
  versionLabel,
  type Credit,
} from '../src/index.ts';

const main = (name: string): Credit => ({ name, role: 'main' });
const original = (name: string): Credit => ({ name, role: 'original' });
const remixer = (name: string): Credit => ({ name, role: 'remixer' });
const featured = (name: string): Credit => ({ name, role: 'featured' });

describe('detectCredits', () => {
  it('"Canción (X Cover) - Intérprete": el intérprete es el principal y X el original', () => {
    const d = detectCredits(
      'Persiana Americana (Soda Stereo Cover) - Martin Miller & Lari Basilio - Live In Studio',
      'Martin Miller',
    );
    expect(d.credits).toEqual([
      { name: 'Martin Miller & Lari Basilio', role: 'main' },
      { name: 'Soda Stereo', role: 'original' },
    ]);
    expect(d.versionTags).toEqual(expect.arrayContaining(['cover', 'live']));
    expect(d.official).toBe(false);
  });

  it('con el original nombrado queda la marca cover; con el remixer, la de remix', () => {
    expect(detectCredits('Fulana - De Música Ligera (cover de Soda Stereo)', 'Fulana').versionTags).toContain(
      'cover',
    );
    expect(detectCredits('De Música Ligera (Soda Stereo cover) - Fulana', 'Fulana')).toMatchObject({
      credits: [
        { name: 'Fulana', role: 'main' },
        { name: 'Soda Stereo', role: 'original' },
      ],
    });
    expect(detectCredits('Soda Stereo - Persiana (DJ Kolo Remix)', 'DJ Kolo').versionTags).toContain('remix');
  });
  it('toma el artista del título y reconoce un canal VEVO como oficial', () => {
    expect(detectCredits('Soda Stereo - Persiana Americana (Official Video)', 'SodaStereoVEVO')).toEqual({
      credits: [main('Soda Stereo')],
      versionTags: [],
      official: true,
    });
  });

  it('sin guion usa el canal "- Topic" como artista y oficial', () => {
    expect(detectCredits('Persiana Americana', 'Soda Stereo - Topic')).toEqual({
      credits: [main('Soda Stereo')],
      versionTags: [],
      official: true,
    });
  });

  it('un remix con nombre acredita al remixer y no es oficial', () => {
    expect(detectCredits('Soda Stereo - Persiana Americana (DJ Kolo Remix)', 'Remixes Club')).toEqual({
      credits: [main('Soda Stereo'), remixer('DJ Kolo')],
      versionTags: ['remix'],
      official: false,
    });
  });

  it('un remix sin nombre solo lleva la marca', () => {
    expect(detectCredits('Soda Stereo - Persiana Americana (Remix)', 'Remixes Club')).toEqual({
      credits: [main('Soda Stereo')],
      versionTags: ['remix'],
      official: false,
    });
  });

  it('"(X cover)" acredita a X como original y al canal como intérprete', () => {
    expect(detectCredits('Persiana Americana (Soda Stereo cover)', 'Fulana')).toEqual({
      credits: [main('Fulana'), original('Soda Stereo')],
      versionTags: ['cover'],
      official: false,
    });
  });

  it('"(cover de X)" acredita a X como original', () => {
    expect(detectCredits('Fulana - De música ligera (cover de Soda Stereo)', 'Fulana Music')).toEqual({
      credits: [main('Fulana'), original('Soda Stereo')],
      versionTags: ['cover'],
      official: false,
    });
  });

  it('un cover sin nombre deja el original vacío', () => {
    expect(detectCredits('Fulana - Zombie (Cover)', 'Fulana')).toEqual({
      credits: [main('Fulana')],
      versionTags: ['cover'],
      official: true,
    });
  });

  it('"(feat. Y)" acredita a Y como invitado', () => {
    expect(detectCredits('Daft Punk - Get Lucky (feat. Pharrell Williams)', 'Daft Punk')).toEqual({
      credits: [main('Daft Punk'), featured('Pharrell Williams')],
      versionTags: [],
      official: true,
    });
  });

  it('"ft. Y" suelto y un remix van juntos', () => {
    expect(detectCredits('Daft Punk - Get Lucky ft. Pharrell Williams (Remix)', 'x')).toEqual({
      credits: [main('Daft Punk'), featured('Pharrell Williams')],
      versionTags: ['remix'],
      official: false,
    });
  });

  it('sin guion ni canal oficial queda el canal como artista', () => {
    expect(detectCredits('Persiana Americana (sped up)', '7clouds Rock')).toEqual({
      credits: [main('7clouds Rock')],
      versionTags: ['sped up'],
      official: false,
    });
  });

  it('sin guion ni canal no inventa créditos', () => {
    expect(detectCredits('残酷な天使のテーゼ', null)).toEqual({
      credits: [],
      versionTags: [],
      official: false,
    });
  });

  it('los artistas de YouTube Music ganan y cuentan como oficiales', () => {
    expect(detectCredits('Persiana Americana', 'Soda Stereo', ['Soda Stereo', 'Gustavo Cerati'])).toEqual({
      credits: [main('Soda Stereo'), featured('Gustavo Cerati')],
      versionTags: [],
      official: true,
    });
  });
});

describe('versionLabel', () => {
  it('nombra en español cada marca conocida', () => {
    expect(versionLabel('live')).toBe('En vivo');
    expect(versionLabel('sped up')).toBe('Sped up');
    expect(KNOWN_VERSION_TAGS.every((t) => versionLabel(t) !== t)).toBe(true);
    expect(versionLabel('p3r ver')).toBe('p3r ver');
  });
});

describe('creditNote', () => {
  it('dice de quién es el cover o el remix', () => {
    expect(creditNote([main('Fulana'), original('Soda Stereo')])).toBe('cover de Soda Stereo');
    expect(creditNote([main('Soda Stereo'), remixer('DJ Kolo')])).toBe('remix de DJ Kolo');
    expect(creditNote([main('Daft Punk'), featured('Pharrell Williams')])).toBe('con Pharrell Williams');
    expect(creditNote([main('Queen')])).toBeNull();
  });
});

describe('reversedSongTitle', () => {
  it('"Canción (X Cover) - Intérprete": la canción está a la izquierda, sin el grupo del crédito', () => {
    expect(
      reversedSongTitle(
        'Persiana Americana (Soda Stereo Cover) - Martin Miller & Lari Basilio - Live In Studio',
      ),
    ).toBe('Persiana Americana');
    expect(reversedSongTitle('De Música Ligera (cover de Soda Stereo) [En vivo] - Fulana')).toBe(
      'De Música Ligera [En vivo]',
    );
  });

  it('en el orden de siempre o sin crédito a la izquierda no cambia nada', () => {
    expect(reversedSongTitle('Fulana - De Música Ligera (Soda Stereo cover)')).toBeNull();
    expect(reversedSongTitle('Persiana Americana (En Vivo) - Soda Stereo')).toBeNull();
    expect(reversedSongTitle('Persiana Americana')).toBeNull();
  });
});

describe('detectCredits: palabras que no son artistas', () => {
  const extras = (title: string) =>
    detectCredits(title, 'Canal Cualquiera').credits.filter((c) => c.role !== 'main');

  it.each([
    'Soda Stereo - Persiana Americana (Acoustic Cover)',
    'Soda Stereo - Persiana Americana (Piano Cover)',
    'Soda Stereo - Persiana Americana (Cover Acústico)',
    'Soda Stereo - Persiana Americana (Rock Cover en Español)',
    'Soda Stereo - Persiana Americana (Slowed Remix)',
    'Soda Stereo - Persiana Americana (TikTok Remix)',
    'Soda Stereo - Persiana Americana (Lo-Fi Remix)',
    'Soda Stereo - Persiana Americana (Female Version Cover)',
  ])('"%s" no inventa un original ni un remixer', (title) => {
    expect(extras(title)).toEqual([]);
  });

  it('un cover o remix sin nombre igual lleva su marca', () => {
    expect(detectCredits('Soda Stereo - Persiana Americana (Piano Cover)', 'X').versionTags).toContain(
      'cover',
    );
    expect(detectCredits('Soda Stereo - Persiana Americana (Slowed Remix)', 'X').versionTags).toContain(
      'remix',
    );
  });

  it('"(Cover by X)" nombra a quien la canta; el original es el artista del título', () => {
    expect(detectCredits('Leonard Cohen - Hallelujah (Cover by Pentatonix)', 'Lyrics Hub').credits).toEqual([
      { name: 'Pentatonix', role: 'main' },
      { name: 'Leonard Cohen', role: 'original' },
    ]);
  });

  it('el título invertido no se queda con el ruido de YouTube', () => {
    expect(reversedSongTitle('Persiana Americana (Soda Stereo Cover) (Official Video) - Fulana')).toBe(
      'Persiana Americana',
    );
  });
});

describe('detectCredits: más casos borde', () => {
  it('un invitado de una sola letra o un artículo no se descarta', () => {
    expect(detectCredits('Fulana - Tema (feat. A)', 'X').credits).toContainEqual({
      name: 'A',
      role: 'featured',
    });
  });

  it('"Canción (Cover) - Intérprete" sin nombre: canta el de la derecha', () => {
    expect(detectCredits('Persiana Americana (Cover) - Fulana', 'X').credits).toEqual([
      { name: 'Fulana', role: 'main' },
    ]);
    expect(detectCredits('Песня (Cover) - Исполнитель', 'X').credits).toEqual([
      { name: 'Исполнитель', role: 'main' },
    ]);
    expect(reversedSongTitle('Persiana Americana (Cover) - Fulana')).toBe('Persiana Americana');
  });
});
