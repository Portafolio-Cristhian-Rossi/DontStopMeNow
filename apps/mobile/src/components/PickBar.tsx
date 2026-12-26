import { useState } from 'react';
import { AccessibilityInfo, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { plural } from '../core/text.ts';
import { usePlayer } from '../state/PlayerContext.tsx';
import { Button } from '../ui/Button.tsx';
import { Text } from '../ui/Text.tsx';
import { colors } from '../ui/theme.ts';
import { AddToList } from './AddToList.tsx';

/** Barra de "Elegir varias": agregar las marcadas a una lista o a la cola, o cancelar. */
export function PickBar({ trackIds, onClear }: { trackIds: string[]; onClear(): void }) {
  const player = usePlayer();
  const insets = useSafeAreaInsets();
  const [adding, setAdding] = useState<string[] | null>(null);
  if (trackIds.length === 0) return null;

  return (
    <View style={[styles.bar, { paddingBottom: insets.bottom + 10 }]}>
      <Text style={styles.count} accessibilityLiveRegion="polite">
        {plural(trackIds.length, 'canción elegida', 'canciones elegidas')}
      </Text>
      <View style={styles.actions}>
        <Button
          title={`Agregar a lista (${trackIds.length})`}
          icon="add"
          variant="primary"
          onPress={() => setAdding(trackIds)}
        />
        <Button
          title="A la cola"
          icon="list"
          onPress={() => {
            for (const id of trackIds) player.addToQueue(id);
            AccessibilityInfo.announceForAccessibility('Agregadas a la cola');
            onClear();
          }}
        />
        <Button title="Cancelar" onPress={onClear} />
      </View>
      <AddToList trackIds={adding} onClose={() => setAdding(null)} onAdded={onClear} />
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    gap: 8,
    paddingTop: 10,
    paddingHorizontal: 12,
    backgroundColor: colors.surfaceSide,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  count: { fontWeight: '600' },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
});
