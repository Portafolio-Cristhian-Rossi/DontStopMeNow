import { describe, expect, it } from 'vitest';
import { PlayTracker, playThresholdMs } from '../src/index.ts';

type Play = { trackId: string; playedAt: number; msPlayed: number };

function tracker() {
  const plays: Play[] = [];
  return { plays, t: new PlayTracker((p) => plays.push(p)) };
}

describe('playThresholdMs', () => {
  it('30 s o la mitad de la canción, lo que sea menos', () => {
    expect(playThresholdMs(200_000)).toBe(30_000);
    expect(playThresholdMs(40_000)).toBe(20_000);
    expect(playThresholdMs(0)).toBe(30_000);
  });
});

describe('PlayTracker', () => {
  it('31 s sonando y cambiar de canción cuenta una escucha', () => {
    const { plays, t } = tracker();
    t.update({ trackId: 'a', playing: true, durationMs: 200_000 }, 1_000);
    t.update({ trackId: 'a', playing: true, durationMs: 200_000 }, 32_000);
    t.update({ trackId: 'b', playing: true, durationMs: 200_000 }, 32_000);
    expect(plays).toEqual([{ trackId: 'a', playedAt: 1_000, msPlayed: 31_000 }]);
  });

  it('10 s no cuentan', () => {
    const { plays, t } = tracker();
    t.update({ trackId: 'a', playing: true, durationMs: 200_000 }, 0);
    t.update({ trackId: 'b', playing: true, durationMs: 200_000 }, 10_000);
    expect(plays).toEqual([]);
  });

  it('el tiempo en pausa no suma', () => {
    const { plays, t } = tracker();
    t.update({ trackId: 'a', playing: true, durationMs: 200_000 }, 0);
    t.update({ trackId: 'a', playing: false, durationMs: 200_000 }, 10_000);
    t.update({ trackId: 'a', playing: true, durationMs: 200_000 }, 70_000);
    t.flush(75_000);
    expect(plays).toEqual([]);
  });

  it('en una canción corta alcanza con la mitad', () => {
    const { plays, t } = tracker();
    t.update({ trackId: 'a', playing: true, durationMs: 40_000 }, 0);
    t.flush(20_000);
    expect(plays).toEqual([{ trackId: 'a', playedAt: 0, msPlayed: 20_000 }]);
  });

  it('flush cuenta una sola vez cada vez que suena', () => {
    const { plays, t } = tracker();
    t.update({ trackId: 'a', playing: true, durationMs: 200_000 }, 0);
    t.flush(40_000);
    t.flush(50_000);
    expect(plays).toHaveLength(1);
  });

  it('detenerse (sin canción) cierra la escucha', () => {
    const { plays, t } = tracker();
    t.update({ trackId: 'a', playing: true, durationMs: 200_000 }, 0);
    t.update({ trackId: null, playing: false, durationMs: 0 }, 35_000);
    expect(plays).toEqual([{ trackId: 'a', playedAt: 0, msPlayed: 35_000 }]);
  });
});
