import { coverColors, initials } from '@dsmn/shared';
import { useState } from 'react';
import { Image, StyleSheet, View } from 'react-native';
import { useApp } from '../state/AppContext.tsx';
import { Text } from '../ui/Text.tsx';

/**
 * Portada guardada en el celular; con `remote`, si no está guardada y la compu está conectada, la pide a la
 * compu. Si no hay (o no carga), las iniciales sobre un color que sale del título (el mismo que muestra la web).
 */
export function Cover({
  coverId,
  title,
  size = 56,
  remote = false,
}: {
  coverId: string | null;
  title: string;
  size?: number;
  /** Puede traerla de la compu (Descargas: lo que todavía no se bajó). */
  remote?: boolean;
}) {
  const { coverUri, remoteCover } = useApp();
  const [failed, setFailed] = useState<string | null>(null);
  const local = coverUri(coverId);
  const source = local ? { uri: local } : remote ? remoteCover(coverId) : null;
  const box = { width: size, height: size, borderRadius: Math.max(6, size / 7) };
  if (source && failed !== source.uri) {
    return <Image style={[styles.base, box]} source={source} onError={() => setFailed(source.uri)} />;
  }
  const { background, color } = coverColors(title);
  return (
    <View style={[styles.base, box, { backgroundColor: background }]}>
      <Text font="display" style={{ color, fontSize: size / 2.8, fontWeight: '800' }}>
        {initials(title)}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  base: { alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
});
