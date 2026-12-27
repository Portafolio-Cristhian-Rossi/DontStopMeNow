import { formatBytes } from '@dsmn/shared';
import { router } from 'expo-router';
import { Alert, Linking, Pressable, StyleSheet, Switch, View } from 'react-native';
import { RelinkForm } from '../../src/components/RelinkForm.tsx';
import { CLEANUP_DAYS } from '../../src/core/cleanup.ts';
import { Text } from '../../src/ui/Text.tsx';
import { Button } from '../../src/ui/Button.tsx';
import { KeyboardAwareScrollView } from '../../src/ui/KeyboardAwareScrollView.tsx';
import { colors, radius, TOUCH } from '../../src/ui/theme.ts';
import { useApp } from '../../src/state/AppContext.tsx';
import { INSTALLED_VERSION, LATEST_APK_URL, useAppUpdate } from '../../src/state/useAppUpdate.ts';
import { plural } from '../../src/core/text.ts';

export default function Ajustes() {
  const {
    server,
    online,
    downloads,
    unpair,
    deleteAllDownloads,
    cleanup,
    setCleanup,
    cleanupHistory,
    remark,
    startSync,
    sync,
  } = useApp();
  const used = downloads.reduce((sum, d) => sum + d.size, 0);
  const update = useAppUpdate();
  const newer = update.status === 'done' && update.update.newer;

  function confirmUnpair() {
    Alert.alert('Desvincular', 'Lo que ya bajaste queda en el celular.', [
      { text: 'Cancelar', style: 'cancel' },
      {
        text: 'Desvincular',
        style: 'destructive',
        onPress: () => {
          void unpair().then(() => router.replace('/vincular'));
        },
      },
    ]);
  }

  function confirmDelete() {
    Alert.alert(
      'Borrar todo lo descargado',
      `Se liberan ${formatBytes(used)}. Podés volver a bajarlo después.`,
      [
        { text: 'Cancelar', style: 'cancel' },
        { text: 'Borrar', style: 'destructive', onPress: () => void deleteAllDownloads() },
      ],
    );
  }

  return (
    <KeyboardAwareScrollView contentContainerStyle={styles.container}>
      <Text style={styles.section}>Servidor</Text>
      <Text>{server?.name ?? 'Sin vincular'}</Text>
      <Text style={styles.muted}>{server?.url}</Text>
      <Text style={styles.muted}>
        {sync.running && online !== true
          ? 'Buscando…'
          : online === null
            ? 'Sin comprobar'
            : online
              ? 'Conectado'
              : 'No se encuentra en esta red'}
      </Text>
      {online === false && !sync.running && <RelinkForm />}
      <Button title="Desvincular" onPress={confirmUnpair} />

      <Text style={styles.section}>App</Text>
      <Text>Versión {INSTALLED_VERSION}</Text>
      <Text style={newer ? styles.accent : styles.muted}>
        {update.status === 'checking'
          ? 'Buscando si hay una versión nueva…'
          : update.status === 'unknown'
            ? 'No se pudo ver si hay una versión nueva (¿hay internet?)'
            : newer
              ? `Hay una versión nueva: ${update.update.latest}`
              : 'Estás al día'}
      </Text>
      <Button
        title="Descargar la última versión"
        icon="download-outline"
        variant={newer ? 'primary' : 'secondary'}
        onPress={() =>
          void Linking.openURL(update.status === 'done' ? update.update.downloadUrl : LATEST_APK_URL)
        }
      />
      <Text style={styles.muted}>
        Se baja el APK: abrilo para instalarlo encima. La música y el vínculo con la compu no se pierden.
      </Text>

      <Text style={styles.section}>Almacenamiento</Text>
      <Text>
        {plural(downloads.length, 'canción', 'canciones')} · {formatBytes(used)}
      </Text>
      <Button
        title="Borrar todo lo descargado"
        variant="danger"
        disabled={downloads.length === 0}
        onPress={confirmDelete}
      />

      <Text style={styles.section}>Limpieza automática</Text>
      <Text>Quitar lo que no escucho hace</Text>
      <View style={styles.chips} accessibilityRole="radiogroup">
        {[null, ...CLEANUP_DAYS].map((days) => {
          const on = cleanup.days === days;
          return (
            <Pressable
              key={days ?? 'nunca'}
              onPress={() => setCleanup({ ...cleanup, days })}
              accessibilityRole="radio"
              accessibilityState={{ checked: on }}
              style={[styles.chip, on && styles.chipOn]}
            >
              <Text style={[styles.chipText, on && styles.chipTextOn]}>
                {days === null ? 'Nunca' : `${days} días`}
              </Text>
            </Pressable>
          );
        })}
      </View>
      <View style={styles.switchRow}>
        <Text style={[styles.switchLabel, cleanup.days === null && styles.muted]}>Incluir listas</Text>
        <Switch
          value={cleanup.includePlaylists}
          disabled={cleanup.days === null}
          onValueChange={(includePlaylists) => setCleanup({ ...cleanup, includePlaylists })}
          trackColor={{ true: colors.accent }}
          accessibilityLabel="Incluir listas"
        />
      </View>
      <Text style={styles.muted}>
        Se quita del celular al sincronizar. Favoritas nunca se quitan. Lo quitado sigue en la compu.
      </Text>

      {cleanupHistory.length > 0 && (
        <>
          <Text style={styles.subsection}>Quitado últimamente</Text>
          {cleanupHistory.map((e) => (
            <View key={`${e.kind}:${e.id}`} style={styles.historyRow}>
              <View style={styles.historyText}>
                <Text numberOfLines={1}>{e.name}</Text>
                <Text style={styles.muted}>
                  {e.kind === 'album' ? 'Álbum' : 'Lista'} · {formatDay(e.removedAt)}
                </Text>
              </View>
              <Pressable
                onPress={() => {
                  remark([e]);
                  void startSync();
                }}
                accessibilityRole="button"
                accessibilityLabel={`Volver a marcar ${e.name}`}
                style={styles.remark}
              >
                <Text style={styles.remarkText}>Volver a marcar</Text>
              </Pressable>
            </View>
          ))}
        </>
      )}
    </KeyboardAwareScrollView>
  );
}

/** "26/12": el día en que se quitó. */
function formatDay(ms: number): string {
  const d = new Date(ms);
  return `${d.getDate()}/${d.getMonth() + 1}`;
}

const styles = StyleSheet.create({
  container: { padding: 16, gap: 8, paddingBottom: 32 },
  section: { fontSize: 17, fontWeight: '600', marginTop: 16 },
  subsection: { fontSize: 15, fontWeight: '600', marginTop: 8 },
  muted: { color: colors.muted },
  accent: { color: colors.accent, fontWeight: '600' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: {
    minHeight: TOUCH,
    paddingHorizontal: 16,
    justifyContent: 'center',
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: '#3A3B42',
  },
  chipOn: { backgroundColor: colors.accent, borderColor: colors.accent },
  chipText: { fontWeight: '500' },
  chipTextOn: { color: colors.accentText },
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: TOUCH,
  },
  switchLabel: { fontSize: 15 },
  historyRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  historyText: { flex: 1, minWidth: 0 },
  remark: { minHeight: TOUCH, justifyContent: 'center', paddingHorizontal: 8 },
  remarkText: { color: colors.accent, fontWeight: '600' },
});
