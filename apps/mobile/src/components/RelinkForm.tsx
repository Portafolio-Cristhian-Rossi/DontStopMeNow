import { router } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { describeRelinkProblem } from '../core/discovery.ts';
import { useApp } from '../state/AppContext.tsx';
import { Button } from '../ui/Button.tsx';
import { Text } from '../ui/Text.tsx';
import { TextInput } from '../ui/TextInput.tsx';
import { colors } from '../ui/theme.ts';

/**
 * Cuando no se encontró la compu ni por mDNS ni buscando en la red: cuenta que ya se buscó, deja buscar de nuevo y
 * escribir la dirección nueva (sigue el mismo vínculo, sin QR). Volver a vincular queda como último recurso.
 */
export function RelinkForm() {
  const { server, sync, startSync, relink, unpair } = useApp();
  const [address, setAddress] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  if (!server) return null;

  async function connect() {
    if (!server || address.trim() === '') return;
    setBusy(true);
    setError(null);
    try {
      const check = await relink(address);
      if (check.kind !== 'ok') setError(describeRelinkProblem(check, server.name, address));
      else setAddress('');
    } finally {
      setBusy(false);
    }
  }

  return (
    <View style={styles.box}>
      <Text style={styles.muted}>
        Lo busqué en este WiFi y no aparece. Fijate que la compu esté prendida con DontStopMeNow abierto.
      </Text>
      <Button
        title={sync.running ? 'Buscando…' : 'Buscar de nuevo'}
        icon="refresh"
        disabled={sync.running}
        onPress={() => void startSync()}
      />
      <Text style={styles.label}>¿La compu cambió de red? Escribí su dirección nueva</Text>
      <Text style={styles.small}>Está en la web de DontStopMeNow, en Dispositivos. No hace falta el QR.</Text>
      <TextInput
        font="mono"
        value={address}
        onChangeText={(text) => {
          setAddress(text);
          setError(null);
        }}
        placeholder="192.168.1.8:4747"
        autoCapitalize="none"
        autoCorrect={false}
        keyboardType="url"
        returnKeyType="go"
        onSubmitEditing={() => void connect()}
        accessibilityLabel="Dirección nueva de la compu"
        style={error ? styles.inputError : undefined}
      />
      {error && <Text style={styles.errorText}>{error}</Text>}
      <Button
        title={busy ? 'Conectando…' : 'Conectar'}
        variant="primary"
        disabled={busy || address.trim() === ''}
        onPress={() => void connect()}
      />
      <Button
        title="Volver a vincular con el QR"
        icon="qr-code-outline"
        onPress={() => void unpair().then(() => router.replace('/vincular'))}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  box: { gap: 10 },
  muted: { color: colors.muted, fontSize: 13 },
  small: { color: colors.muted, fontSize: 12 },
  label: { fontSize: 14, fontWeight: '600', marginTop: 4 },
  inputError: { borderColor: '#FF8A73' },
  errorText: { color: '#FFB4A3', fontSize: 13 },
});
