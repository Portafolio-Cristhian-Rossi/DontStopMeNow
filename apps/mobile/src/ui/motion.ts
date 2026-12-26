import { useEffect, useState } from 'react';
import { AccessibilityInfo, LayoutAnimation } from 'react-native';

/** true si Android tiene activado "quitar animaciones": entonces la app no anima nada. */
export function useReduceMotion(): boolean {
  const [reduce, setReduce] = useState(false);
  useEffect(() => {
    let alive = true;
    void AccessibilityInfo.isReduceMotionEnabled().then((on) => alive && setReduce(on));
    const sub = AccessibilityInfo.addEventListener('reduceMotionChanged', setReduce);
    return () => {
      alive = false;
      sub.remove();
    };
  }, []);
  return reduce;
}

/** Anima el próximo cambio de filas (agregar, quitar, mover), salvo con "quitar animaciones". */
export function animateLayout(reduce: boolean): void {
  if (!reduce) LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
}
