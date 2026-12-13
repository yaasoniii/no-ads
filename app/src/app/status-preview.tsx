import { Ionicons } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useVideoPlayer, VideoView } from 'expo-video';
import React, { useState } from 'react';
import { Image, StyleSheet, Text, View } from 'react-native';
import Animated from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Button, IconButton } from '@/components/ui';
import { buzz } from '@/lib/haptics';
import type { StatusItem } from '@/lib/statuses';
import { fadeIn, pop } from '@/motion';
import { useStatuses } from '@/state/statuses';
import { colors, space } from '@/theme';

/** One status, full screen, with Save. Opened from the Status tab with `app` and `name`. */
export default function StatusPreview() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { app, name } = useLocalSearchParams<{ app: string; name: string }>();
  const { items, isSaved, save } = useStatuses();
  const item = items.find((i) => i.app === app && i.name === name);

  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  const close = () => (router.canGoBack() ? router.back() : router.replace('/status'));

  const onSave = async () => {
    if (!item) return;
    setSaving(true);
    setMessage(null);
    const error = await save(item);
    setSaving(false);
    if (error) {
      buzz('error');
      setMessage({ ok: false, text: error });
    } else {
      buzz('success');
      setMessage({ ok: true, text: 'Saved to the No Ads album in your gallery.' });
    }
  };

  const saved = item ? isSaved(item) : false;

  return (
    <View style={styles.screen}>
      {item ? (
        item.kind === 'video' ? (
          <StatusVideo item={item} />
        ) : (
          <Image source={{ uri: item.uri }} style={styles.media} resizeMode="contain" accessibilityLabel="Status photo" />
        )
      ) : (
        <Animated.View entering={fadeIn} style={styles.gone}>
          <Ionicons name="time-outline" size={44} color={colors.muted} />
          <Text style={styles.goneText}>This status is gone. WhatsApp removes them after 24 hours.</Text>
        </Animated.View>
      )}

      <View style={[styles.top, { paddingTop: insets.top + space.sm }]}>
        <IconButton icon="close" label="Close" onPress={close} color={colors.text} />
      </View>

      {item ? (
        <View style={[styles.bottom, { paddingBottom: insets.bottom + space.lg }]}>
          {message ? (
            <Animated.View entering={pop} style={styles.message} accessibilityLiveRegion="polite">
              <Ionicons
                name={message.ok ? 'checkmark-circle' : 'alert-circle'}
                size={18}
                color={message.ok ? colors.accent : colors.danger}
              />
              <Text style={[styles.messageText, { color: message.ok ? colors.accent : colors.danger }]}>
                {message.text}
              </Text>
            </Animated.View>
          ) : null}
          <Button
            label={saved ? 'Saved' : 'Save to gallery'}
            icon={saved ? 'checkmark' : 'download-outline'}
            variant={saved ? 'secondary' : 'primary'}
            onPress={onSave}
            loading={saving}
            disabled={saved}
          />
        </View>
      ) : null}
    </View>
  );
}

function StatusVideo({ item }: { item: StatusItem }) {
  const player = useVideoPlayer(item.uri, (p) => {
    p.loop = true;
    p.play();
  });
  return <VideoView player={player} style={styles.media} contentFit="contain" nativeControls />;
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#000' },
  media: { flex: 1 },
  top: { position: 'absolute', left: space.md, right: space.md, flexDirection: 'row' },
  bottom: {
    position: 'absolute',
    left: space.lg,
    right: space.lg,
    bottom: 0,
    gap: space.sm,
  },
  message: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    alignSelf: 'center',
    backgroundColor: 'rgba(14, 15, 19, 0.85)',
    paddingHorizontal: space.md,
    paddingVertical: space.sm,
    borderRadius: 999,
  },
  messageText: { fontSize: 14, fontWeight: '600', flexShrink: 1 },
  gone: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: space.md, paddingHorizontal: space.xl },
  goneText: { color: colors.muted, fontSize: 15, textAlign: 'center', lineHeight: 21 },
});
