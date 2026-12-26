import { Ionicons } from '@expo/vector-icons';
import { formatDuration, type ArtistSections, type Track } from '@dsmn/shared';
import { Link, Stack, useLocalSearchParams } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import { FlatList, Pressable, SectionList, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Cover } from '../../src/components/Cover.tsx';
import { MiniPlayer } from '../../src/components/MiniPlayer.tsx';
import { PickBar } from '../../src/components/PickBar.tsx';
import { PlayButtons } from '../../src/components/PlayButtons.tsx';
import { TrackActions } from '../../src/components/TrackActions.tsx';
import { TrackRow } from '../../src/components/TrackRow.tsx';
import { libraryView } from '../../src/core/library.ts';
import { plural } from '../../src/core/text.ts';
import { useApp } from '../../src/state/AppContext.tsx';
import { usePicker } from '../../src/state/usePicker.ts';
import { usePlayer } from '../../src/state/PlayerContext.tsx';
import { Text } from '../../src/ui/Text.tsx';
import { colors } from '../../src/ui/theme.ts';

const ALBUM_SIZE = 132;

/** Las mismas secciones y títulos que la página de artista de la web. */
const SECTIONS: { key: keyof ArtistSections; title: string }[] = [
  { key: 'songs', title: 'Canciones' },
  { key: 'covers', title: 'Covers' },
  { key: 'remixes', title: 'Remixes' },
  { key: 'versions', title: 'Versiones de otros' },
  { key: 'appearsIn', title: 'Aparece en' },
];

interface Section {
  key: keyof ArtistSections;
  title: string;
  ids: string[];
  data: Track[];
}

/**
 * Un artista: lo suyo descargado, con sus álbumes arriba y separado en Canciones, Covers, Remixes, Versiones de otros
 * y Aparece en. Reproducir y Aleatorio usan lo propio (canciones y covers).
 */
export default function ArtistScreen() {
  const { name } = useLocalSearchParams<{ name: string }>();
  const { catalog, downloadedIds } = useApp();
  const player = usePlayer();
  const insets = useSafeAreaInsets();
  const [menu, setMenu] = useState<Track | null>(null);
  const openMenu = useCallback((track: Track) => setMenu(track), []);
  const picker = usePicker();
  const view = useMemo(
    () => (catalog ? libraryView(catalog, downloadedIds) : null),
    [catalog, downloadedIds],
  );
  const artist = view?.artists.find((a) => a.name === name);
  if (!view || !artist) return <Text style={styles.missing}>Artista no encontrado</Text>;

  const byId = new Map(view.tracks.map((t) => [t.id, t]));
  const tracksOf = (ids: string[]) => ids.flatMap((id) => byId.get(id) ?? []);
  const ids = tracksOf(artist.playIds).map((t) => t.id);
  const albums = view.albums.filter((a) => artist.albumIds.includes(a.id));
  const albumTitle = new Map(view.albums.map((a) => [a.id, a.title]));
  const total = tracksOf(ids).reduce((s, t) => s + t.durationMs, 0);
  const sections: Section[] = SECTIONS.map(({ key, title }) => {
    const data = tracksOf(artist.sections[key]);
    return { key, title, ids: data.map((t) => t.id), data };
  }).filter((sec) => sec.data.length > 0);

  return (
    <View style={styles.screen}>
      <Stack.Screen options={{ title: '' }} />
      <SectionList
        style={styles.screen}
        sections={sections}
        keyExtractor={(t, i) => `${t.id}:${i}`}
        stickySectionHeadersEnabled={false}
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
                    plural(ids.length, 'canción', 'canciones'),
                    albums.length > 0 ? plural(albums.length, 'álbum', 'álbumes') : null,
                    formatDuration(total),
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </Text>
              </View>
              {ids.length > 0 && <PlayButtons trackIds={ids} />}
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
          </View>
        }
        renderSectionHeader={({ section }) => (
          <View style={styles.sectionHead}>
            <Text style={styles.sectionTitle} accessibilityRole="header">
              {section.title}
            </Text>
            <Pressable
              style={({ pressed }) => [styles.sectionPlay, pressed && styles.pressed]}
              onPress={() => player.playList(section.ids, 0)}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel={`Reproducir ${section.title.toLowerCase()}`}
            >
              <Ionicons name="play" size={18} color={colors.text} />
            </Pressable>
          </View>
        )}
        renderItem={({ item, index, section }) => (
          <TrackRow
            track={item}
            meta={[
              section.key === 'songs' || section.key === 'covers'
                ? albumTitle.get(item.albumId)
                : item.artist,
              formatDuration(item.durationMs),
            ]
              .filter(Boolean)
              .join(' · ')}
            onMenu={openMenu}
            picking={picker.picking}
            picked={picker.picking && picker.picked.includes(item.id)}
            onPress={() => (picker.picking ? picker.toggle(item.id) : player.playList(section.ids, index))}
          />
        )}
      />
      <TrackActions
        track={menu}
        showArtist={false}
        onPickMany={(t) => picker.start(t.id)}
        onClose={() => setMenu(null)}
      />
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
  sectionHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingLeft: 16,
    paddingRight: 8,
    marginTop: 20,
    marginBottom: 4,
  },
  sectionTitle: { fontWeight: '700', fontSize: 17 },
  sectionPlay: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  albums: { paddingHorizontal: 16, gap: 12 },
  album: { width: ALBUM_SIZE },
  albumTitle: { marginTop: 6, fontWeight: '600', fontSize: 13 },
  pressed: { opacity: 0.8 },
});
