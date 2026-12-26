import { Ionicons } from '@expo/vector-icons';
import { formatDuration, type Track } from '@dsmn/shared';
import { memo } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { trackMarks } from '../core/text.ts';
import { useCurrentTrackId } from '../state/PlayerContext.tsx';
import { PressableScale } from '../ui/PressableScale.tsx';
import { Text } from '../ui/Text.tsx';
import { colors, TOUCH } from '../ui/theme.ts';
import { Cover } from './Cover.tsx';

interface Props {
  track: Track;
  /** Número a la izquierda (posición en el álbum o la lista); sin número, la portada chica. */
  number?: number;
  /** Tocar la fila: normalmente reproduce la lista visible desde esta canción. */
  onPress(): void;
  /** Abre el menú de la canción (botón "⋯" o mantener apretada la fila). */
  onMenu(track: Track): void;
  /** Texto debajo del título; por defecto, el artista. */
  meta?: string;
  /** Modo "Elegir varias": tocar marca o desmarca (lo decide `onPress`), con un círculo en vez del número. */
  picking?: boolean;
  picked?: boolean;
}

function Equalizer() {
  return (
    <View style={styles.eq} accessibilityLabel="Sonando">
      <View style={[styles.bar, { height: 9 }]} />
      <View style={[styles.bar, { height: 14 }]} />
      <View style={[styles.bar, { height: 6 }]} />
    </View>
  );
}

/** Fila de canción: número o portada, título, marcas de versión, corazón si es favorita y el menú "⋯". */
export const TrackRow = memo(function TrackRow({
  track,
  number,
  onPress,
  onMenu,
  meta,
  picking = false,
  picked = false,
}: Props) {
  const active = useCurrentTrackId() === track.id;
  const marks = trackMarks(track);
  return (
    <View style={[styles.row, active && !picking && styles.rowActive, picked && styles.rowPicked]}>
      <PressableScale
        style={styles.main}
        onPress={onPress}
        onLongPress={picking ? undefined : () => onMenu(track)}
        accessibilityRole={picking ? 'checkbox' : 'button'}
        accessibilityState={picking ? { checked: picked } : undefined}
        accessibilityLabel={picking ? track.title : `Reproducir ${track.title}`}
        accessibilityHint={picking ? undefined : 'Mantené apretado para más opciones'}
      >
        <View style={styles.lead}>
          {picking ? (
            <Ionicons
              name={picked ? 'checkmark-circle' : 'ellipse-outline'}
              size={26}
              color={picked ? colors.accent : colors.muted}
            />
          ) : active ? (
            <Equalizer />
          ) : number !== undefined ? (
            <Text font="mono" style={styles.number}>
              {String(number).padStart(2, '0')}
            </Text>
          ) : (
            <Cover coverId={track.coverId} title={track.title} size={44} />
          )}
        </View>
        <View style={styles.text}>
          <Text style={[styles.title, active && styles.titleActive]} numberOfLines={1}>
            {track.title}
          </Text>
          <Text style={styles.meta} numberOfLines={1}>
            {meta ?? `${track.artist} · ${formatDuration(track.durationMs)}`}
          </Text>
          {marks && (
            <Text style={styles.marks} numberOfLines={1}>
              {marks}
            </Text>
          )}
        </View>
        {track.favoritedAt ? (
          <Ionicons name="heart" size={16} color={colors.accent} accessibilityLabel="Favorita" />
        ) : null}
      </PressableScale>
      {!picking && (
        <Pressable
          style={styles.more}
          onPress={() => onMenu(track)}
          accessibilityRole="button"
          accessibilityLabel={`Más opciones para ${track.title}`}
        >
          <Ionicons name="ellipsis-vertical" size={18} color={colors.muted} />
        </Pressable>
      )}
    </View>
  );
});

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', minHeight: 60, paddingLeft: 12, borderRadius: 14 },
  rowActive: { backgroundColor: colors.surface },
  rowPicked: { backgroundColor: colors.surface },
  main: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 60 },
  lead: { width: 44, alignItems: 'center', justifyContent: 'center' },
  number: { fontSize: 13, color: colors.faint },
  text: { flex: 1, minWidth: 0 },
  title: { fontSize: 15, fontWeight: '500' },
  titleActive: { color: colors.accent, fontWeight: '600' },
  meta: { fontSize: 13, color: colors.muted },
  marks: { fontSize: 12, color: colors.faint },
  more: { width: TOUCH, height: TOUCH, alignItems: 'center', justifyContent: 'center' },
  eq: { flexDirection: 'row', alignItems: 'flex-end', gap: 2, height: 14 },
  bar: { width: 3, borderRadius: 2, backgroundColor: colors.accent },
});
