import { createAudioPlayer, type AudioPlayer } from 'expo-audio';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { RemoteSource } from '../state/AppContext.tsx';
import { PREVIEW_MS, previewStartMs } from '../core/preview.ts';

/**
 * Vista previa: escucha 30 s de una canción directo desde la compu, sin guardarla. Un solo reproductor a la vez,
 * aparte del principal; se libera al salir de la pantalla.
 */
export function usePreview() {
  const player = useRef<AudioPlayer | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [playingId, setPlayingId] = useState<string | null>(null);

  const stop = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    player.current?.remove();
    player.current = null;
    setPlayingId(null);
  }, []);

  const start = useCallback(
    (trackId: string, source: RemoteSource, durationMs: number) => {
      stop();
      const p = createAudioPlayer(source);
      player.current = p;
      setPlayingId(trackId);
      const offset = previewStartMs(durationMs);
      if (offset > 0) void p.seekTo(offset / 1000);
      p.play();
      timer.current = setTimeout(stop, PREVIEW_MS);
    },
    [stop],
  );

  useEffect(() => stop, [stop]);

  return { playingId, start, stop };
}
