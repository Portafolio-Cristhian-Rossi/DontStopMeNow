import { createContext, useCallback, useEffect, useMemo, useRef, useState, type ComponentRef } from 'react';
import {
  Keyboard,
  ScrollView,
  StyleSheet,
  TextInput as RNTextInput,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  type ScrollViewProps,
} from 'react-native';
import { revealOffset } from './keyboard.ts';

/** Lo que usa un campo de adentro para pedir que lo dejen a la vista al enfocarlo. */
export const KeyboardRevealContext = createContext<{ revealSoon(): void } | null>(null);

type Box = { x: number; y: number; width: number; height: number };
const measure = (node: { measureInWindow(cb: (x: number, y: number, w: number, h: number) => void): void }) =>
  new Promise<Box>((resolve) =>
    node.measureInWindow((x, y, width, height) => resolve({ x, y, width, height })),
  );

/**
 * ScrollView que deja a la vista el campo donde se escribe. En Android, con la app dibujada de borde a borde (como
 * desde Expo 53), el teclado ya no achica la ventana: se pone encima y tapaba los campos de abajo. Acá se agrega
 * abajo un espacio del alto del teclado y se desplaza hasta el campo enfocado cuando aparece el teclado o cuando se
 * toca otro campo con el teclado ya abierto.
 */
export function KeyboardAwareScrollView({
  children,
  contentContainerStyle,
  onScroll,
  ...rest
}: ScrollViewProps) {
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  const scrollY = useRef(0);
  /** Borde de arriba del teclado en la ventana; null con el teclado cerrado. */
  const keyboardTop = useRef<number | null>(null);
  const [keyboardHeight, setKeyboardHeight] = useState(0);

  const reveal = useCallback(async () => {
    const input = RNTextInput.State.currentlyFocusedInput();
    const view = scroll.current;
    if (!input || !view) return;
    const [field, frame] = await Promise.all([measure(input), measure(view)]);
    const bottom = Math.min(frame.y + frame.height, keyboardTop.current ?? Infinity);
    const delta = revealOffset({ y: field.y, height: field.height }, { top: frame.y, bottom });
    if (delta !== 0) view.scrollTo({ y: Math.max(0, scrollY.current + delta), animated: true });
  }, []);

  // Se espera un cuadro: el espacio de abajo recién agregado tiene que estar dibujado para poder desplazar hasta ahí.
  const revealSoon = useCallback(() => {
    requestAnimationFrame(() => void reveal());
  }, [reveal]);

  useEffect(() => {
    const show = Keyboard.addListener('keyboardDidShow', (e) => {
      keyboardTop.current = e.endCoordinates.screenY;
      setKeyboardHeight(e.endCoordinates.height);
      revealSoon();
    });
    const hide = Keyboard.addListener('keyboardDidHide', () => {
      keyboardTop.current = null;
      setKeyboardHeight(0);
    });
    return () => {
      show.remove();
      hide.remove();
    };
  }, [revealSoon]);

  const context = useMemo(
    () => ({
      // Sin teclado abierto no hace falta: cuando aparezca, keyboardDidShow lo acomoda.
      revealSoon: () => {
        if (keyboardTop.current !== null) revealSoon();
      },
    }),
    [revealSoon],
  );

  const handleScroll = useCallback(
    (e: NativeSyntheticEvent<NativeScrollEvent>) => {
      scrollY.current = e.nativeEvent.contentOffset.y;
      onScroll?.(e);
    },
    [onScroll],
  );

  const flat = StyleSheet.flatten(contentContainerStyle) ?? {};
  const basePadding = typeof flat.paddingBottom === 'number' ? flat.paddingBottom : 0;

  return (
    <KeyboardRevealContext.Provider value={context}>
      <ScrollView
        ref={scroll}
        keyboardShouldPersistTaps="handled"
        scrollEventThrottle={16}
        {...rest}
        onScroll={handleScroll}
        contentContainerStyle={[flat, { paddingBottom: basePadding + keyboardHeight }]}
      >
        {children}
      </ScrollView>
    </KeyboardRevealContext.Provider>
  );
}
