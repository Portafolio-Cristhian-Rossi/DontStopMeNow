import { Ionicons } from '@expo/vector-icons';
import { useEffect, useRef, useState } from 'react';
import { Animated, Pressable, StyleSheet, View } from 'react-native';
import type { CleanupEntry } from '../core/cleanup.ts';
import { cleanupNotice } from '../core/text.ts';
import { useApp } from '../state/AppContext.tsx';
import { useReduceMotion } from '../ui/motion.ts';
import { Text } from '../ui/Text.tsx';
import { colors, radius, TOUCH } from '../ui/theme.ts';

/** Cuánto queda a la vista el aviso antes de irse solo. */
const VISIBLE_MS = 8000;

/**
 * Aviso de la limpieza automática ("Se quitaron 3 álbumes…"), encima del mini reproductor, con "Volver a marcar".
 * Aparece después de una sincronización que quitó algo y se va solo o al tocar la cruz.
 */
export function CleanupNotice() {
  const { sync, cleanup, remark, startSync } = useApp();
  const reduce = useReduceMotion();
  const [shown, setShown] = useState<CleanupEntry[] | null>(null);
  const slide = useRef(new Animated.Value(0)).current;
  const report = sync.report;

  // Cada reporte nuevo que quitó algo muestra el aviso (se ajusta al renderizar, no en un efecto).
  const [seenReport, setSeenReport] = useState(report);
  if (report !== seenReport) {
    setSeenReport(report);
    if (report && report.cleaned.length > 0) setShown(report.cleaned);
  }

  useEffect(() => {
    if (!shown) return;
    slide.setValue(reduce ? 1 : 0);
    if (!reduce) Animated.timing(slide, { toValue: 1, duration: 220, useNativeDriver: true }).start();
    const timer = setTimeout(() => hide(), VISIBLE_MS);
    return () => clearTimeout(timer);
    // hide depende de reduce; no hace falta reiniciar el temporizador por eso.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shown]);

  function hide() {
    if (reduce) return setShown(null);
    Animated.timing(slide, { toValue: 0, duration: 180, useNativeDriver: true }).start(() => setShown(null));
  }

  if (!shown) return null;
  const translateY = slide.interpolate({ inputRange: [0, 1], outputRange: [40, 0] });

  return (
    <Animated.View
      style={[styles.box, { opacity: slide, transform: [{ translateY }] }]}
      accessibilityLiveRegion="polite"
    >
      <Ionicons name="leaf-outline" size={20} color={colors.accent} />
      <Text style={styles.text}>{cleanupNotice(shown, cleanup.days ?? 0)}</Text>
      <View style={styles.actions}>
        <Pressable
          onPress={() => {
            remark(shown);
            hide();
            void startSync();
          }}
          accessibilityRole="button"
          style={styles.undo}
        >
          <Text style={styles.undoText}>Volver a marcar</Text>
        </Pressable>
        <Pressable
          onPress={hide}
          accessibilityRole="button"
          accessibilityLabel="Cerrar aviso"
          style={styles.close}
        >
          <Ionicons name="close" size={20} color={colors.muted} />
        </Pressable>
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  box: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 8,
    marginHorizontal: 8,
    marginBottom: 6,
    paddingLeft: 14,
    paddingVertical: 6,
    borderRadius: radius.lg,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  text: { flex: 1, minWidth: 160, fontSize: 14 },
  actions: { flexDirection: 'row', alignItems: 'center', marginLeft: 'auto' },
  undo: { minHeight: TOUCH, justifyContent: 'center', paddingHorizontal: 10 },
  undoText: { color: colors.accent, fontWeight: '600' },
  close: { width: TOUCH, height: TOUCH, alignItems: 'center', justifyContent: 'center' },
});
