import { Ionicons } from '@expo/vector-icons';
import { formatBytes, formatDuration, type Selection, type Track } from '@dsmn/shared';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { FlatList, Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Cover } from '../../../src/components/Cover.tsx';
import { entrySize } from '../../../src/core/library.ts';
import { plural } from '../../../src/core/text.ts';
import { usePreview } from '../../../src/native/preview.ts';
import { useApp } from '../../../src/state/AppContext.tsx';
import { usePlayer, usePlayerSnapshot } from '../../../src/state/PlayerContext.tsx';
import { Button } from '../../../src/ui/Button.tsx';
import { Text } from '../../../src/ui/Text.tsx';
import { colors, TOUCH } from '../../../src/ui/theme.ts';

/**
 * Antes de bajar un álbum o una lista: qué trae (canciones, duración, peso) y una vista previa de 30 s de cada
 * canción, escuchada desde la compu sin guardar nada. Desde acá también se marca para el celular.
 */
export default function PreviewScreen() {
  const { kind, id } = useLocalSearchParams<{ kind: 'album' | 'playlist'; id: string }>();
  const { catalog, downloadedIds, selection, toggle, online, remoteTrack } = useApp();
  const player = usePlayer();
  const { playing } = usePlayerSnapshot();
  const preview = usePreview();
  const insets = useSafeAreaInsets();

  const album = kind === 'album' ? catalog?.albums.find((a) => a.id === id) : undefined;
  const playlist = kind === 'playlist' ? catalog?.playlists.find((p) => p.id === id) : undefined;
  const entry = album
    ? { title: album.title, subtitle: album.artist, trackIds: album.trackIds, coverId: album.coverId }
    : playlist
      ? { title: playlist.name, subtitle: 'Lista', trackIds: playlist.trackIds, coverId: null }
      : null;
  if (!catalog || !entry) return <Text style={styles.missing}>No se encontró en la compu</Text>;

  const byId = new Map(catalog.tracks.map((t) => [t.id, t]));
  const tracks = entry.trackIds.flatMap((tid) => byId.get(tid) ?? []);
  const coverId = entry.coverId ?? tracks.find((t) => t.coverId)?.coverId ?? null;
  const total = tracks.reduce((s, t) => s + t.durationMs, 0);
  const sel: Selection = { kind: kind === 'album' ? 'album' : 'playlist', id: id! };
  const marked = selection.some((s) => s.kind === sel.kind && s.id === sel.id);
  const onPhone = tracks.length > 0 && tracks.every((t) => downloadedIds.has(t.id));
  const inLibrary = tracks.some((t) => downloadedIds.has(t.id));

  function listen(track: Track) {
    if (preview.playingId === track.id) return preview.stop();
    const source = remoteTrack(track.id);
    if (!source) return;
    if (playing) player.toggle(); // la vista previa no se pisa con lo que estaba sonando
    preview.start(track.id, source, track.durationMs);
  }

  return (
    <View style={styles.screen}>
      <Stack.Screen options={{ title: '' }} />
      <FlatList
        data={tracks}
        keyExtractor={(t) => t.id}
        contentContainerStyle={[styles.list, { paddingBottom: insets.bottom + 24 }]}
        ListHeaderComponent={
          <View style={styles.header}>
            <Cover coverId={coverId} title={entry.title} size={200} remote />
            <View style={styles.info}>
              <Text style={styles.eyebrow}>{kind === 'album' ? 'Álbum' : 'Lista'}</Text>
              <Text font="display" style={styles.title} accessibilityRole="header">
                {entry.title}
              </Text>
              <Text style={styles.details}>
                {[
                  entry.subtitle,
                  plural(tracks.length, 'canción', 'canciones'),
                  formatDuration(total),
                  formatBytes(entrySize(catalog, entry.trackIds)),
                ].join(' · ')}
              </Text>
              {onPhone && <Text style={styles.ok}>Ya está en el celular</Text>}
            </View>
            <Button
              title={marked ? 'Marcado para el celular' : 'Marcar para el celular'}
              icon={marked ? 'checkbox' : 'square-outline'}
              variant={marked ? 'secondary' : 'primary'}
              onPress={() => toggle(sel)}
            />
            {inLibrary && (
              <Button
                title="Abrir en la biblioteca"
                icon="library-outline"
                onPress={() =>
                  kind === 'album'
                    ? router.push({ pathname: '/album/[id]', params: { id: id! } })
                    : router.push({ pathname: '/lista/[id]', params: { id: id! } })
                }
              />
            )}
            <Text style={styles.hint}>
              {online === true
                ? 'Tocá ▶ para escuchar 30 segundos sin bajar la canción.'
                : 'Conectate al WiFi de la compu para escuchar la vista previa.'}
            </Text>
          </View>
        }
        renderItem={({ item, index }) => {
          const on = preview.playingId === item.id;
          return (
            <View style={styles.row}>
              <Text font="mono" style={styles.num}>
                {item.trackNo ?? index + 1}
              </Text>
              <View style={styles.flex}>
                <Text style={[styles.rowTitle, on && styles.accent]} numberOfLines={1}>
                  {item.title}
                </Text>
                <Text style={styles.muted} numberOfLines={1}>
                  {item.artist} · {formatDuration(item.durationMs)}
                </Text>
              </View>
              {downloadedIds.has(item.id) && (
                <Ionicons
                  name="checkmark-circle"
                  size={16}
                  color={colors.ok}
                  accessibilityLabel="En el celular"
                />
              )}
              <Pressable
                style={({ pressed }) => [styles.play, on && styles.playOn, pressed && styles.pressed]}
                onPress={() => listen(item)}
                disabled={online !== true}
                accessibilityRole="button"
                accessibilityLabel={
                  on ? `Parar la vista previa de ${item.title}` : `Escuchar 30 s de ${item.title}`
                }
              >
                <Ionicons
                  name={on ? 'stop' : 'play'}
                  size={18}
                  color={on ? colors.accentText : online === true ? colors.text : colors.faint}
                />
              </Pressable>
            </View>
          );
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  missing: { padding: 24, color: colors.muted },
  list: { paddingHorizontal: 4, paddingBottom: 24 },
  header: { alignItems: 'center', gap: 14, paddingHorizontal: 16, paddingTop: 8, paddingBottom: 16 },
  info: { alignItems: 'center', gap: 4 },
  eyebrow: {
    fontSize: 12,
    fontWeight: '600',
    letterSpacing: 1,
    textTransform: 'uppercase',
    color: colors.muted,
  },
  title: { fontSize: 26, fontWeight: '800', textAlign: 'center', lineHeight: 30 },
  details: { color: colors.textSoft, textAlign: 'center' },
  ok: { color: colors.ok, fontWeight: '600' },
  hint: { color: colors.muted, fontSize: 13, textAlign: 'center' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 60, paddingHorizontal: 12 },
  num: { width: 28, textAlign: 'right', color: colors.faint },
  flex: { flex: 1, minWidth: 0 },
  rowTitle: { fontWeight: '600' },
  accent: { color: colors.accent },
  muted: { color: colors.muted, fontSize: 13 },
  play: {
    width: TOUCH,
    height: TOUCH,
    borderRadius: TOUCH / 2,
    backgroundColor: colors.surface3,
    alignItems: 'center',
    justifyContent: 'center',
  },
  playOn: { backgroundColor: colors.accent },
  pressed: { opacity: 0.8 },
});
