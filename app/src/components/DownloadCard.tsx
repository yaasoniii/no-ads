import { Ionicons } from '@expo/vector-icons';
import React from 'react';
import { Image, StyleSheet, Text, View } from 'react-native';

import { statusText } from '@/lib/format';
import { displayUrl } from '@/lib/urls';
import { ActiveDownload } from '@/state/downloadsReducer';
import { colors, radius, space } from '@/theme';

import { Card, IconButton, PlatformIcon, ProgressBar } from './ui';

export function DownloadCard({
  item,
  onCancel,
  onDismiss,
  onRetry,
}: {
  item: ActiveDownload;
  onCancel: () => void;
  onDismiss: () => void;
  onRetry: () => void;
}) {
  const failed = item.phase === 'error';
  const done = item.phase === 'done';
  const status = statusText({
    phase: item.phase,
    fraction: item.fraction,
    platform: item.platform,
    mode: item.mode,
    destination: item.destination,
    error: item.error,
  });

  return (
    <Card style={styles.card}>
      <View style={styles.row}>
        <View style={styles.thumb}>
          {item.thumbnail ? (
            <Image source={{ uri: item.thumbnail }} style={StyleSheet.absoluteFill} resizeMode="cover" accessibilityIgnoresInvertColors />
          ) : (
            <PlatformIcon platform={item.platform} size={24} />
          )}
        </View>
        <View style={styles.body}>
          <Text style={styles.title} numberOfLines={2}>
            {item.title ?? displayUrl(item.url)}
          </Text>
          <View style={styles.statusRow}>
            {done ? <Ionicons name="checkmark-circle" size={16} color={colors.accent} /> : null}
            {failed ? <Ionicons name="alert-circle" size={16} color={colors.danger} /> : null}
            <Text
              style={[styles.status, done && { color: colors.accent }, failed && { color: colors.danger }]}
              numberOfLines={failed ? 4 : 1}
              accessibilityLiveRegion="polite"
            >
              {status}
            </Text>
          </View>
        </View>
        <View style={styles.actions}>
          {failed ? <IconButton icon="refresh" label="Try again" onPress={onRetry} color={colors.text} /> : null}
          <IconButton
            icon="close"
            label={done || failed ? 'Dismiss' : 'Cancel download'}
            onPress={done || failed ? onDismiss : onCancel}
          />
        </View>
      </View>
      {!done && !failed ? <ProgressBar fraction={item.fraction} /> : null}
    </Card>
  );
}

const styles = StyleSheet.create({
  card: { gap: space.md, padding: space.md },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  thumb: {
    width: 56,
    height: 56,
    borderRadius: radius.sm,
    backgroundColor: colors.surfaceHigh,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  body: { flex: 1, gap: 4 },
  title: { color: colors.text, fontSize: 15, fontWeight: '600' },
  statusRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 4 },
  status: { color: colors.muted, fontSize: 13, flexShrink: 1 },
  actions: { flexDirection: 'row' },
});
