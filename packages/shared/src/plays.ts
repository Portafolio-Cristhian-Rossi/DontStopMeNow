/** Cuánto hay que escuchar para que cuente: 30 s o la mitad de la canción, lo que sea menos. */
export function playThresholdMs(durationMs: number): number {
  return durationMs > 0 ? Math.min(30_000, durationMs / 2) : 30_000;
}

export interface PlayRecord {
  trackId: string;
  /** Cuándo empezó a sonar (ms). */
  playedAt: number;
  msPlayed: number;
}

export interface PlayerState {
  trackId: string | null;
  playing: boolean;
  durationMs: number;
}

interface Current {
  trackId: string;
  startedAt: number;
  durationMs: number;
  msPlayed: number;
  /** Desde cuándo está sonando, o null en pausa. */
  since: number | null;
  counted: boolean;
}

/**
 * Cuenta escuchas a partir del estado del reproductor: suma el tiempo real que sonó cada canción (las pausas no
 * cuentan) y avisa una vez por cada vez que suena, al pasar a otra canción, detenerse o con `flush`, si se escuchó lo
 * suficiente. Sirve igual para la web y para el celular.
 */
export class PlayTracker {
  private current: Current | null = null;

  constructor(private readonly onPlay: (play: PlayRecord) => void) {}

  update(state: PlayerState, now: number): void {
    this.accumulate(now);
    if (state.trackId !== (this.current?.trackId ?? null)) {
      this.count();
      this.current =
        state.trackId === null
          ? null
          : {
              trackId: state.trackId,
              startedAt: now,
              durationMs: 0,
              msPlayed: 0,
              since: null,
              counted: false,
            };
    }
    if (!this.current) return;
    if (state.durationMs > 0) this.current.durationMs = state.durationMs;
    this.current.since = state.playing ? now : null;
  }

  /** Cuenta lo que está sonando si ya alcanzó (al cerrar la página o pasar la app a segundo plano). */
  flush(now: number): void {
    this.accumulate(now);
    this.count();
  }

  private accumulate(now: number): void {
    const c = this.current;
    if (!c || c.since === null) return;
    c.msPlayed += Math.max(0, now - c.since);
    c.since = now;
  }

  private count(): void {
    const c = this.current;
    if (!c || c.counted || c.msPlayed < playThresholdMs(c.durationMs)) return;
    c.counted = true;
    this.onPlay({ trackId: c.trackId, playedAt: c.startedAt, msPlayed: c.msPlayed });
  }
}
