import { useCallback, useEffect, useState } from 'react';
import { BackHandler } from 'react-native';
import { togglePicked } from '../core/picked.ts';
import { animateLayout, useReduceMotion } from '../ui/motion.ts';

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
  const reduce = useReduceMotion();
  const picking = picked.length > 0;
  // La barra de abajo aparece y se va con la selección: se anima ese cambio.
  const clear = useCallback(() => {
    animateLayout(reduce);
    setPicked([]);
  }, [reduce]);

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
    start: useCallback(
      (id: string) => {
        animateLayout(reduce);
        setPicked([id]);
      },
      [reduce],
    ),
    toggle: useCallback(
      (id: string) => {
        if (picked.length === 1 && picked[0] === id) animateLayout(reduce);
        setPicked((p) => togglePicked(p, id));
      },
      [picked, reduce],
    ),
    clear,
  };
}
