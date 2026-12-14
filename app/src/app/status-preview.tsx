import { Ionicons } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useVideoPlayer, VideoView } from 'expo-video';
import React, { useCallback, useMemo, useState } from 'react';
import { FlatList, Image, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import Animated from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { SavedBurst, useSavedBump } from '@/components/SavedBurst';
import { Button, IconButton } from '@/components/ui';
import { useStatusThumbnail } from '@/components/useStatusThumbnail';
import { buzz } from '@/lib/haptics';
import { shareStatuses, statusKey, type StatusItem } from '@/lib/statuses';
import { fadeIn, pop } from '@/motion';
import { useStatuses } from '@/state/statuses';
import { colors, space } from '@/theme';

/**
 * Statuses full screen, swiping left and right through the others of the same kind (photos or
 * videos), like a gallery. Opened from the Status tab with the tapped one's `app`, `name` and
 * `kind`.
 */
export default function StatusPreview() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { width } = useWindowDimensions();
  const params = useLocalSearchParams<{ app: string; name: string; kind: string }>();
  const { items, isSaved, save } = useStatuses();

  const pages = useMemo(() => items.filter((i) => i.kind === (params.kind === 'video' ? 'video' : 'image')), [
    items,
    params.kind,
  ]);
  // Follow the status by identity, so a refresh that adds or removes others doesn't jump pages.
  const [currentKey, setCurrentKey] = useState(`${params.app}/${params.name}`);
  const index = pages.findIndex((p) => statusKey(p) === currentKey);
  const current = index >= 0 ? pages[index] : undefined;
  // Where the pager opens; later page changes come from swiping.
  const [startIndex] = useState(() => Math.max(0, index));

  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  const close = () => (router.canGoBack() ? router.back() : router.replace('/status'));

  // FlatList needs the same function for its whole life; the setters it calls never change.
  const onViewable = useCallback(({ viewableItems }: { viewableItems: { item: StatusItem }[] }) => {
    const visible = viewableItems[0]?.item;
    if (!visible) return;
    setCurrentKey(statusKey(visible));
    setMessage(null);
  }, []);

  const [sharing, setSharing] = useState(false);
  const onShare = async () => {
    // One share at a time: a double tap would otherwise open the share sheet twice.
    if (!current || sharing) return;
    setSharing(true);
    try {
      await shareStatuses([current]);
    } catch (e) {
      setMessage({ ok: false, text: e instanceof Error ? e.message : "Couldn't share it." });
    } finally {
      setSharing(false);
    }
  };

  const onSave = async () => {
    if (!current) return;
    setSaving(true);
    setMessage(null);
    const error = await save(current);
    setSaving(false);
    if (error) {
      buzz('error');
      setMessage({ ok: false, text: error });
    } else {
      buzz('success');
      setMessage({ ok: true, text: 'Saved to the No Ads album in your gallery.' });
    }
  };

  const renderPage = useCallback(
    ({ item }: { item: StatusItem }) => (
      // Clear of the close button above and the Save bar below, so video controls stay reachable.
      <View style={{ width, paddingTop: insets.top + 56, paddingBottom: insets.bottom + 96 }}>
        {item.kind === 'video' ? (
          <VideoPage item={item} active={statusKey(item) === currentKey} />
        ) : (
          <Image source={{ uri: item.uri }} style={styles.media} resizeMode="contain" accessibilityLabel="Status photo" />
        )}
      </View>
    ),
    [width, currentKey, insets.top, insets.bottom],
  );

  const saved = current ? isSaved(current) : false;

  return (
    <View style={styles.screen}>
      {current ? (
        <FlatList
          data={pages}
          keyExtractor={statusKey}
          renderItem={renderPage}
          extraData={currentKey}
          horizontal
          pagingEnabled
          showsHorizontalScrollIndicator={false}
          initialScrollIndex={startIndex}
          getItemLayout={(_, i) => ({ length: width, offset: width * i, index: i })}
          onViewableItemsChanged={onViewable}
          viewabilityConfig={{ itemVisiblePercentThreshold: 60 }}
          windowSize={3}
          initialNumToRender={1}
          maxToRenderPerBatch={2}
        />
      ) : (
        <Animated.View entering={fadeIn} style={styles.gone}>
          <Ionicons name="time-outline" size={44} color={colors.muted} />
          <Text style={styles.goneText}>This status is gone. WhatsApp removes them after 24 hours.</Text>
        </Animated.View>
      )}

      <View style={[styles.top, { paddingTop: insets.top + space.sm }]}>
        <IconButton icon="close" label="Close" onPress={close} color={colors.text} />
        {current && pages.length > 1 ? (
          <Text style={styles.counter} accessibilityLabel={`Status ${index + 1} of ${pages.length}`}>
            {index + 1} / {pages.length}
          </Text>
        ) : null}
        <View style={styles.flex} />
        {current ? <IconButton icon="share-social-outline" label="Share" onPress={onShare} color={colors.text} /> : null}
      </View>

      {current ? (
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
          <SaveButton key={currentKey} saved={saved} saving={saving} onSave={onSave} />
        </View>
      ) : null}
    </View>
  );
}

/**
 * Save, celebrating the moment it works. Keyed by the status on screen, so swiping to one that
 * was saved earlier shows "Saved" quietly instead of celebrating again.
 */
function SaveButton({ saved, saving, onSave }: { saved: boolean; saving: boolean; onSave: () => void }) {
  const bump = useSavedBump(saved);
  return (
    <Animated.View style={bump}>
      <Button
        label={saved ? 'Saved' : 'Save to gallery'}
        icon={saved ? 'checkmark' : 'download-outline'}
        variant={saved ? 'secondary' : 'primary'}
        onPress={onSave}
        loading={saving}
        disabled={saved}
      />
      <SavedBurst active={saved} size={140} />
    </Animated.View>
  );
}

/** Only the page on screen gets a player; the others show a still frame. */
function VideoPage({ item, active }: { item: StatusItem; active: boolean }) {
  const thumb = useStatusThumbnail(item);
  if (active) return <StatusVideo item={item} poster={thumb} />;
  return thumb ? (
    <Image source={{ uri: thumb }} style={styles.media} resizeMode="contain" accessibilityIgnoresInvertColors />
  ) : (
    <View style={styles.media} />
  );
}

/**
 * The playing video, with its still frame on top until the player has drawn a frame of its own.
 * A photo posted with music is a video of one still frame, which the player can fail to show:
 * the poster keeps the photo on screen while the music plays.
 */
function StatusVideo({ item, poster }: { item: StatusItem; poster: string | null }) {
  const [drawn, setDrawn] = useState(false);
  const player = useVideoPlayer(item.uri, (p) => {
    p.loop = true;
    p.play();
  });
  return (
    <View style={styles.media}>
      <VideoView
        player={player}
        style={styles.media}
        contentFit="contain"
        nativeControls
        // TextureView draws a single-frame video that SurfaceView can leave black.
        surfaceType="textureView"
        onFirstFrameRender={() => setDrawn(true)}
      />
      {poster && !drawn ? (
        <Image
          source={{ uri: poster }}
          style={StyleSheet.absoluteFill}
          resizeMode="contain"
          pointerEvents="none"
          accessibilityIgnoresInvertColors
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#000' },
  flex: { flex: 1 },
  media: { flex: 1 },
  top: {
    position: 'absolute',
    left: space.md,
    right: space.md,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
  },
  counter: {
    color: colors.text,
    fontSize: 14,
    fontWeight: '600',
    backgroundColor: 'rgba(14, 15, 19, 0.6)',
    paddingHorizontal: space.md,
    paddingVertical: 4,
    borderRadius: 999,
    overflow: 'hidden',
  },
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
