import { Ionicons } from '@expo/vector-icons';
import React, { useEffect } from 'react';
import { StyleSheet, Text, View, ViewStyle } from 'react-native';
import Animated, {
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSequence,
  withTiming,
} from 'react-native-reanimated';

import { statusText } from '@/lib/format';
import { displayUrl } from '@/lib/urls';
import { cardEnter, cardExit, fadeIn, reflow, usePopIn } from '@/motion';
import { ActiveDownload } from '@/state/downloadsReducer';
import { colors, radius, space } from '@/theme';

import { DownloadProgress } from './DownloadProgress';
import { SavedBurst, useSavedBump } from './SavedBurst';
import { Card, IconButton, PlatformIcon } from './ui';

export function DownloadCard({
  item,
  onCancel,
  onDismiss,
  onRetry,
  onOpen,
}: {
  item: ActiveDownload;
  onCancel: () => void;
  onDismiss: () => void;
  onRetry: () => void;
  onOpen: () => void;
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

  // A short shake when it fails, alongside the error haptic.
  const reduced = useReducedMotion();
  const shake = useSharedValue(0);
  useEffect(() => {
    if (!failed || reduced) return;
    const step = (x: number) => withTiming(x, { duration: 55 });
    shake.set(withSequence(step(-7), step(6), step(-4), step(2), step(0)));
  }, [failed, reduced, shake]);
  const shakeStyle = useAnimatedStyle(() => ({ transform: [{ translateX: shake.get() }] }));
  // And a little lift when it lands, with the burst on the check mark.
  const bump = useSavedBump(done);

  const title = item.title ?? displayUrl(item.url);

  return (
    <Animated.View entering={cardEnter} exiting={cardExit} layout={reflow} style={shakeStyle}>
      <Animated.View style={bump}>
        <Card style={[styles.card, done && styles.cardDone, failed && styles.cardFailed]}>
          <View style={styles.row}>
            <View>
              {/* Outside the thumbnail's clipping, and always mounted, so it can play when it lands. */}
              <SavedBurst active={done} size={84} />
              <View style={styles.thumb}>
                <PlatformIcon platform={item.platform} size={24} />
                {item.thumbnail ? (
                  // Keyed by the image, so it fades in when the site's thumbnail arrives.
                  <Animated.Image
                    key={item.thumbnail}
                    entering={fadeIn}
                    source={{ uri: item.thumbnail }}
                    style={StyleSheet.absoluteFill}
                    resizeMode="cover"
                    accessibilityIgnoresInvertColors
                  />
                ) : null}
              </View>
            </View>
            <View style={styles.body}>
              {/* Keyed by the text, so the real title fades in over the link. */}
              <Animated.Text key={title} entering={fadeIn} style={styles.title} numberOfLines={2}>
                {title}
              </Animated.Text>
              <View style={styles.statusRow}>
                {done ? <StatusIcon name="checkmark-circle" color={colors.accent} /> : null}
                {failed ? <StatusIcon name="alert-circle" color={colors.danger} /> : null}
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
              {done && item.fileUri ? (
                <PopIn>
                  <IconButton
                    icon={item.mode === 'audio' ? 'musical-notes' : 'play'}
                    label={item.mode === 'audio' ? 'Play' : 'Open video'}
                    onPress={onOpen}
                    color={colors.accent}
                  />
                </PopIn>
              ) : null}
              {failed ? <IconButton icon="refresh" label="Try again" onPress={onRetry} color={colors.text} /> : null}
              <IconButton
                icon="close"
                label={done || failed ? 'Dismiss' : 'Cancel download'}
                onPress={done || failed ? onDismiss : onCancel}
              />
            </View>
          </View>
          {!failed ? (
            <Animated.View exiting={cardExit}>
              <DownloadProgress phase={item.phase} fraction={item.fraction} />
            </Animated.View>
          ) : null}
        </Card>
      </Animated.View>
    </Animated.View>
  );
}

/** The check or alert beside the status line. Like the play button, it pops in without a layout
 *  animation, since the title above often arrives (and wraps) at the same moment, moving the row. */
function StatusIcon({ name, color }: { name: React.ComponentProps<typeof Ionicons>['name']; color: string }) {
  return (
    <PopIn style={styles.statusIcon}>
      <Ionicons name={name} size={16} color={color} />
    </PopIn>
  );
}

function PopIn({ style, children }: { style?: ViewStyle; children: React.ReactNode }) {
  const pop = usePopIn();
  return <Animated.View style={[style, pop]}>{children}</Animated.View>;
}

const styles = StyleSheet.create({
  card: { gap: space.md, padding: space.md },
  cardDone: { borderColor: 'rgba(52, 211, 153, 0.45)' },
  cardFailed: { borderColor: 'rgba(248, 113, 113, 0.45)' },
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
  status: { color: colors.muted, fontSize: 13, lineHeight: 18, flexShrink: 1 },
  // Centred on the first line of the status text, however many lines it wraps to.
  statusIcon: { height: 18, justifyContent: 'center' },
  actions: { flexDirection: 'row' },
});
