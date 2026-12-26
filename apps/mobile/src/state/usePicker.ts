import { useCallback, useEffect, useState } from 'react';
import { BackHandler } from 'react-native';
import { togglePicked } from '../core/picked.ts';

export interface Picker {
  /** Hay al menos una elegida: tocar una fila la marca o desmarca en vez de reproducir. */
  picking: boolean;
  picked: string[];
  start(firstId: string): void;
  toggle(id: string): void;
  clear(): void;
}

/** "Elegir varias": qué canciones están marcadas. El botón atrás de Android cancela la selección. */
export function usePicker(): Picker {
  const [picked, setPicked] = useState<string[]>([]);
  const picking = picked.length > 0;
  const clear = useCallback(() => setPicked([]), []);

  useEffect(() => {
    if (!picking) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      clear();
      return true;
    });
    return () => sub.remove();
  }, [picking, clear]);

  return {
    picking,
    picked,
    start: useCallback((id: string) => setPicked([id]), []),
    toggle: useCallback((id: string) => setPicked((p) => togglePicked(p, id)), []),
    clear,
  };
}
