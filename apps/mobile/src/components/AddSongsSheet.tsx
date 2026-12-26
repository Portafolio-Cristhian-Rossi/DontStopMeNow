import { Ionicons } from '@expo/vector-icons';
import { useMemo, useState } from 'react';
import { AccessibilityInfo, FlatList, Modal, Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { searchTracks } from '../core/library.ts';
import { togglePicked } from '../core/picked.ts';
import { useApp } from '../state/AppContext.tsx';
import { Button } from '../ui/Button.tsx';
import { animateLayout, useReduceMotion } from '../ui/motion.ts';
import { Text } from '../ui/Text.tsx';
import { TextInput } from '../ui/TextInput.tsx';
import { colors, radius } from '../ui/theme.ts';
import { Cover } from './Cover.tsx';

/**
 * "Agregar canciones" desde adentro de una lista: busca en toda la música de la compu, se marcan varias y se
 * agregan juntas. Las que no están en el celular se bajan en la próxima sincronización si la lista está marcada.
 */
export function AddSongsSheet({ playlistId, onClose }: { playlistId: string | null; onClose(): void }) {
  const { catalog, selection, addToPlaylist } = useApp();
  const insets = useSafeAreaInsets();
  const reduce = useReduceMotion();
  const [query, setQuery] = useState('');
  const [picked, setPicked] = useState<string[]>([]);
  const playlist = catalog?.playlists.find((p) => p.id === playlistId);
  const results = useMemo(
    () => (catalog && playlist ? searchTracks(catalog, query, new Set(playlist.trackIds)) : []),
    [catalog, playlist, query],
  );
  const marked = selection.some((s) => s.kind === 'playlist' && s.id === playlistId);
  const albums = useMemo(() => new Map((catalog?.albums ?? []).map((a) => [a.id, a.title])), [catalog]);

  const close = () => {
    setQuery('');
    setPicked([]);
    onClose();
  };

  return (
    <Modal
      visible={playlistId !== null}
      transparent
      animationType="slide"
      onRequestClose={close}
      statusBarTranslucent
      navigationBarTranslucent
    >
      <Pressable style={styles.backdrop} onPress={close} accessibilityLabel="Cerrar" />
      {playlist && (
        <View style={[styles.sheet, { paddingBottom: insets.bottom + 12 }]}>
          <View style={styles.grabber} />
          <Text font="display" style={styles.title} accessibilityRole="header">
            Agregar a «{playlist.name}»
          </Text>
          <TextInput
            value={query}
            onChangeText={setQuery}
            placeholder="Buscar en la música de la compu"
            autoFocus
            returnKeyType="search"
            accessibilityLabel="Buscar canciones"
          />
          <FlatList
            data={results}
            keyExtractor={(t) => t.id}
            style={styles.list}
            keyboardShouldPersistTaps="handled"
            ListEmptyComponent={
              <Text style={styles.muted}>
                {query.trim() ? 'No hay canciones con eso' : 'Escribí para buscar'}
              </Text>
            }
            renderItem={({ item }) => {
              const on = picked.includes(item.id);
              return (
                <Pressable
                  onPress={() => setPicked((p) => togglePicked(p, item.id))}
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: on }}
                  accessibilityLabel={`${item.title}, ${item.artist}`}
                  style={({ pressed }) => [styles.row, (pressed || on) && styles.rowOn]}
                >
                  <Ionicons
                    name={on ? 'checkmark-circle' : 'ellipse-outline'}
                    size={24}
                    color={on ? colors.accent : colors.muted}
                  />
                  <Cover coverId={item.coverId} title={item.title} size={40} remote />
                  <View style={styles.flex}>
                    <Text style={styles.name} numberOfLines={1}>
                      {item.title}
                    </Text>
                    <Text style={styles.muted} numberOfLines={1}>
                      {[item.artist, albums.get(item.albumId)].filter(Boolean).join(' · ')}
                    </Text>
                  </View>
                </Pressable>
              );
            }}
          />
          <Button
            title={picked.length > 0 ? `Agregar (${picked.length})` : 'Agregar'}
            variant="primary"
            icon="add"
            disabled={picked.length === 0}
            onPress={() => {
              animateLayout(reduce);
              addToPlaylist(playlist.id, picked);
              AccessibilityInfo.announceForAccessibility(`Agregadas a ${playlist.name}`);
              close();
            }}
          />
          {marked && picked.length > 0 && (
            <Text style={[styles.muted, styles.center]}>
              Las que falten se bajan en la próxima sincronización
            </Text>
          )}
        </View>
      )}
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)' },
  sheet: {
    maxHeight: '88%',
    minHeight: '60%',
    gap: 10,
    paddingHorizontal: 16,
    paddingTop: 8,
    backgroundColor: colors.surfaceSide,
    borderTopLeftRadius: radius.lg,
    borderTopRightRadius: radius.lg,
  },
  grabber: { alignSelf: 'center', width: 40, height: 4, borderRadius: 2, backgroundColor: colors.border },
  title: { fontSize: 20, fontWeight: '700' },
  list: { flexGrow: 0, flexShrink: 1 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: 56,
    paddingHorizontal: 4,
    borderRadius: 12,
  },
  rowOn: { backgroundColor: colors.surface },
  flex: { flex: 1, minWidth: 0 },
  name: { fontSize: 15, fontWeight: '500' },
  muted: { color: colors.muted, fontSize: 13 },
  center: { textAlign: 'center' },
});
