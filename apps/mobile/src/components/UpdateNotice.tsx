import { Ionicons } from '@expo/vector-icons';
import { Linking, StyleSheet, View } from 'react-native';
import { useAppUpdate } from '../state/useAppUpdate.ts';
import { Button } from '../ui/Button.tsx';
import { Text } from '../ui/Text.tsx';
import { colors, radius } from '../ui/theme.ts';

/** Aviso chico cuando hay una versión nueva de la app con APK para bajar. */
export function UpdateNotice() {
  const state = useAppUpdate();
  if (state.status !== 'done' || !state.update.newer) return null;
  const { latest, downloadUrl } = state.update;
  return (
    <View style={styles.card} accessibilityLiveRegion="polite">
      <Ionicons name="arrow-down-circle-outline" size={22} color={colors.accent} />
      <View style={styles.text}>
        <Text style={styles.strong}>Hay una versión nueva de la app: {latest}</Text>
        <Text style={styles.muted}>Bajala e instalala encima: no se pierde nada.</Text>
      </View>
      <Button title="Bajar" variant="primary" onPress={() => void Linking.openURL(downloadUrl)} />
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 14,
    borderRadius: radius.lg,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  text: { flex: 1, minWidth: 0, gap: 2 },
  strong: { fontWeight: '600' },
  muted: { color: colors.muted, fontSize: 13 },
});
