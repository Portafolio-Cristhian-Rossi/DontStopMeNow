import { formatDuration, type Track } from '@dsmn/shared';
import { Link, router, Stack, useLocalSearchParams } from 'expo-router';
import { useCallback, useState } from 'react';
import { FlatList, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AddToList } from '../../src/components/AddToList.tsx';
import { Cover } from '../../src/components/Cover.tsx';
import { MiniPlayer } from '../../src/components/MiniPlayer.tsx';
import { PickBar } from '../../src/components/PickBar.tsx';
import { PlayButtons } from '../../src/components/PlayButtons.tsx';
import { TrackActions } from '../../src/components/TrackActions.tsx';
import { TrackRow } from '../../src/components/TrackRow.tsx';
import { libraryView, moreFromArtist } from '../../src/core/library.ts';
import { plural } from '../../src/core/text.ts';
import { useApp } from '../../src/state/AppContext.tsx';
import { usePicker } from '../../src/state/usePicker.ts';
import { usePlayer } from '../../src/state/PlayerContext.tsx';
import { Button } from '../../src/ui/Button.tsx';
import { Text } from '../../src/ui/Text.tsx';
import { colors } from '../../src/ui/theme.ts';

export default function AlbumScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { catalog, downloadedIds } = useApp();
  const player = usePlayer();
  const insets = useSafeAreaInsets();
  const [menu, setMenu] = useState<Track | null>(null);
  const [adding, setAdding] = useState<string[] | null>(null);
  const openMenu = useCallback((track: Track) => setMenu(track), []);
  const picker = usePicker();
  const view = catalog ? libraryView(catalog, downloadedIds) : null;
  const album = view?.albums.find((a) => a.id === id);
  if (!catalog || !view || !album) return <Text style={styles.missing}>Álbum no encontrado</Text>;
  const more = moreFromArtist(view, album);

  const byId = new Map(catalog.tracks.map((t) => [t.id, t]));
  const tracks = album.trackIds.flatMap((tid) => byId.get(tid) ?? []);
  const ids = tracks.map((t) => t.id);
  const total = tracks.reduce((s, t) => s + t.durationMs, 0);

  return (
    <View style={styles.screen}>
      <Stack.Screen options={{ title: '' }} />
      <FlatList
        style={styles.screen}
        data={tracks}
        keyExtractor={(t) => t.id}
        contentContainerStyle={[styles.list, { paddingBottom: insets.bottom + 24 }]}
        ListHeaderComponent={
          <View style={styles.header}>
            <Cover coverId={album.coverId} title={album.title} size={220} />
            <View style={styles.info}>
              <Text style={styles.eyebrow}>Álbum</Text>
              <Text font="display" style={styles.title} accessibilityRole="header">
                {album.title}
              </Text>
              <Pressable
                onPress={() => router.push({ pathname: '/artista/[name]', params: { name: album.artist } })}
                accessibilityRole="link"
                accessibilityLabel={`Ir a ${album.artist}`}
              >
                <Text style={styles.artistLink}>{album.artist}</Text>
              </Pressable>
              <Text style={styles.details}>
                {[album.year, plural(tracks.length, 'canción', 'canciones'), formatDuration(total)]
                  .filter(Boolean)
                  .join(' · ')}
              </Text>
            </View>
            <PlayButtons trackIds={ids} />
            <Button title="Agregar a lista…" icon="add" onPress={() => setAdding(ids)} />
          </View>
        }
        ListFooterComponent={
          more.length > 0 ? (
            <View style={styles.more}>
              <Text font="display" style={styles.moreTitle} accessibilityRole="header">
                Más de {album.artist}
              </Text>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.moreRow}
              >
                {more.map((a) => (
                  <Link key={a.id} href={{ pathname: '/album/[id]', params: { id: a.id } }} asChild>
                    <Pressable style={styles.moreItem} accessibilityRole="link" accessibilityLabel={a.title}>
                      <Cover coverId={a.coverId} title={a.title} size={120} />
                      <Text style={styles.moreName} numberOfLines={2}>
                        {a.title}
                      </Text>
                      {a.year ? <Text style={styles.details}>{a.year}</Text> : null}
                    </Pressable>
                  </Link>
                ))}
              </ScrollView>
            </View>
          ) : undefined
        }
        renderItem={({ item, index }) => (
          <TrackRow
            track={item}
            number={item.trackNo ?? index + 1}
            meta={formatDuration(item.durationMs)}
            onMenu={openMenu}
            picking={picker.picking}
            picked={picker.picking && picker.picked.includes(item.id)}
            onPress={() => (picker.picking ? picker.toggle(item.id) : player.playList(ids, index))}
          />
        )}
      />
      <TrackActions
        track={menu}
        showAlbum={false}
        onPickMany={(t) => picker.start(t.id)}
        onClose={() => setMenu(null)}
      />
      <AddToList trackIds={adding} onClose={() => setAdding(null)} />
      {picker.picking ? (
        <PickBar trackIds={picker.picked} onClear={picker.clear} />
      ) : (
        <MiniPlayer standalone />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  missing: { padding: 24, color: colors.muted },
  list: { paddingHorizontal: 4, paddingBottom: 24 },
  header: { alignItems: 'center', gap: 16, paddingHorizontal: 16, paddingTop: 8, paddingBottom: 16 },
  info: { alignItems: 'center', gap: 4 },
  eyebrow: {
    fontSize: 12,
    fontWeight: '600',
    letterSpacing: 1,
    textTransform: 'uppercase',
    color: colors.muted,
  },
  title: { fontSize: 28, fontWeight: '800', textAlign: 'center', lineHeight: 32 },
  details: { color: colors.textSoft, textAlign: 'center' },
  more: { gap: 12, paddingTop: 24, paddingHorizontal: 12 },
  moreTitle: { fontSize: 20, fontWeight: '700' },
  moreRow: { gap: 12 },
  moreItem: { width: 120, gap: 4 },
  moreName: { fontSize: 14, fontWeight: '500' },
  artistLink: { color: colors.text, fontWeight: '600', textAlign: 'center', textDecorationLine: 'underline' },
});
