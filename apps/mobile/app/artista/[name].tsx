import { formatDuration, type Track } from '@dsmn/shared';
import { Link, Stack, useLocalSearchParams } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import { FlatList, Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Cover } from '../../src/components/Cover.tsx';
import { MiniPlayer } from '../../src/components/MiniPlayer.tsx';
import { PlayButtons } from '../../src/components/PlayButtons.tsx';
import { TrackActions } from '../../src/components/TrackActions.tsx';
import { TrackRow } from '../../src/components/TrackRow.tsx';
import { libraryView } from '../../src/core/library.ts';
import { plural } from '../../src/core/text.ts';
import { useApp } from '../../src/state/AppContext.tsx';
import { usePlayer } from '../../src/state/PlayerContext.tsx';
import { Text } from '../../src/ui/Text.tsx';
import { colors } from '../../src/ui/theme.ts';

const ALBUM_SIZE = 132;

/** Un artista: todo lo suyo descargado para escucharlo de corrido o mezclado, con sus álbumes arriba. */
export default function ArtistScreen() {
  const { name } = useLocalSearchParams<{ name: string }>();
  const { catalog, downloadedIds } = useApp();
  const player = usePlayer();
  const insets = useSafeAreaInsets();
  const [menu, setMenu] = useState<Track | null>(null);
  const openMenu = useCallback((track: Track) => setMenu(track), []);
  const view = useMemo(
    () => (catalog ? libraryView(catalog, downloadedIds) : null),
    [catalog, downloadedIds],
  );
  const artist = view?.artists.find((a) => a.name === name);
  if (!view || !artist) return <Text style={styles.missing}>Artista no encontrado</Text>;

  const byId = new Map(view.tracks.map((t) => [t.id, t]));
  const tracks = artist.trackIds.flatMap((id) => byId.get(id) ?? []);
  const ids = tracks.map((t) => t.id);
  const albums = view.albums.filter((a) => artist.albumIds.includes(a.id));
  const albumTitle = new Map(view.albums.map((a) => [a.id, a.title]));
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
          <View>
            <View style={styles.header}>
              <View style={styles.photo}>
                <Cover coverId={artist.coverId} title={artist.name} size={180} />
              </View>
              <View style={styles.info}>
                <Text style={styles.eyebrow}>Artista</Text>
                <Text font="display" style={styles.title} accessibilityRole="header">
                  {artist.name}
                </Text>
                <Text style={styles.details}>
                  {[
                    plural(tracks.length, 'canción', 'canciones'),
                    plural(albums.length, 'álbum', 'álbumes'),
                    formatDuration(total),
                  ].join(' · ')}
                </Text>
              </View>
              <PlayButtons trackIds={ids} />
            </View>
            {albums.length > 1 && (
              <>
                <Text style={styles.section}>Álbumes</Text>
                <FlatList
                  horizontal
                  data={albums}
                  keyExtractor={(a) => a.id}
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={styles.albums}
                  renderItem={({ item }) => (
                    <Link href={{ pathname: '/album/[id]', params: { id: item.id } }} asChild>
                      <Pressable
                        style={({ pressed }) => [styles.album, pressed && styles.pressed]}
                        accessibilityLabel={`${item.title}, ${plural(item.trackIds.length, 'canción', 'canciones')}`}
                      >
                        <Cover coverId={item.coverId} title={item.title} size={ALBUM_SIZE} />
                        <Text style={styles.albumTitle} numberOfLines={1}>
                          {item.title}
                        </Text>
                      </Pressable>
                    </Link>
                  )}
                />
              </>
            )}
            <Text style={styles.section}>Canciones</Text>
          </View>
        }
        renderItem={({ item, index }) => (
          <TrackRow
            track={item}
            meta={[albumTitle.get(item.albumId), formatDuration(item.durationMs)].filter(Boolean).join(' · ')}
            onMenu={openMenu}
            onPress={() => player.playList(ids, index)}
          />
        )}
      />
      <TrackActions track={menu} showArtist={false} onClose={() => setMenu(null)} />
      <MiniPlayer standalone />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  missing: { padding: 24, color: colors.muted },
  list: { paddingHorizontal: 4, paddingBottom: 24 },
  header: { alignItems: 'center', gap: 16, paddingHorizontal: 16, paddingTop: 8, paddingBottom: 8 },
  photo: { borderRadius: 90, overflow: 'hidden' },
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
  section: { fontWeight: '700', fontSize: 17, paddingHorizontal: 16, marginTop: 20, marginBottom: 8 },
  albums: { paddingHorizontal: 16, gap: 12 },
  album: { width: ALBUM_SIZE },
  albumTitle: { marginTop: 6, fontWeight: '600', fontSize: 13 },
  pressed: { opacity: 0.8 },
});
