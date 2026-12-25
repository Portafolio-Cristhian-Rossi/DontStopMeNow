import { describe, expect, it } from 'vitest';
import { KNOWN_VERSION_TAGS, creditNote, detectCredits, versionLabel, type Credit } from '../src/index.ts';

const main = (name: string): Credit => ({ name, role: 'main' });
const original = (name: string): Credit => ({ name, role: 'original' });
const remixer = (name: string): Credit => ({ name, role: 'remixer' });
const featured = (name: string): Credit => ({ name, role: 'featured' });

describe('detectCredits', () => {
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
