import { useState } from 'react';
import {
  Animated,
  Pressable,
  type GestureResponderEvent,
  type PressableProps,
  type PressableStateCallbackType,
} from 'react-native';
import { useReduceMotion } from './motion.ts';

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

/** Cuánto se achica al apretar. */
const PRESSED_SCALE = 0.97;

/** `Pressable` que se achica un poco mientras se aprieta (sin animación con "quitar animaciones"). */
export function PressableScale({ style, children, onPressIn, onPressOut, ...rest }: PressableProps) {
  const reduce = useReduceMotion();
  const [scale] = useState(() => new Animated.Value(1));
  const [pressed, setPressed] = useState(false);

  const springTo = (toValue: number) => {
    if (reduce) return;
    Animated.spring(scale, { toValue, useNativeDriver: true, speed: 40, bounciness: 4 }).start();
  };

  const state = { pressed } as PressableStateCallbackType;
  const resolved = typeof style === 'function' ? style(state) : style;

  return (
    <AnimatedPressable
      {...rest}
      onPressIn={(e: GestureResponderEvent) => {
        setPressed(true);
        springTo(PRESSED_SCALE);
        onPressIn?.(e);
      }}
      onPressOut={(e: GestureResponderEvent) => {
        setPressed(false);
        springTo(1);
        onPressOut?.(e);
      }}
      style={[resolved, { transform: [{ scale }] }]}
    >
      {typeof children === 'function' ? children(state) : children}
    </AnimatedPressable>
  );
}
