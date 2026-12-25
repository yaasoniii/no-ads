import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import React from 'react';
import { Alert, Image, Pressable, StyleSheet, Text, View } from 'react-native';
import Animated from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Card, IconButton, PlatformIcon, usePressScale } from '@/components/ui';
import { timeAgo } from '@/lib/format';
import { openSaved } from '@/lib/openSaved';
import { PLATFORM_LABEL, displayUrl } from '@/lib/urls';
import { useDownloads } from '@/state/downloads';
import { useHistory } from '@/state/history';
import type { HistoryItem } from '@/state/storage';
import { Rise } from '@/components/Rise';
import { reflow } from '@/motion';
import { centered, colors, radius, space } from '@/theme';

/** Rows that take part in the entrance: about a screenful. Rows further down appear as you
 *  scroll to them, without waiting for an entrance they'd never be seen playing. */
const RISING_ROWS = 8;
/** The stagger stops growing after this many steps, so a full screen settles in about 0.6s. */
const LAST_STEP = 6;

export default function HistoryScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { items, remove, clear } = useHistory();
  const { setDraftUrl, setDraftMode } = useDownloads();

  const again = (item: HistoryItem) => {
    setDraftUrl(item.url);
    setDraftMode(item.mode);
    router.navigate('/');
  };

  const confirmClear = () =>
    Alert.alert('Clear history?', 'This only clears the list. Videos and songs you saved stay on your phone.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Clear', style: 'destructive', onPress: clear },
    ]);

  return (
    <Animated.FlatList
      data={items}
      itemLayoutAnimation={reflow}
      keyExtractor={(item) => item.id}
      contentContainerStyle={[styles.content, { paddingTop: insets.top + space.lg }]}
      ListHeaderComponent={
        <Rise index={0} style={styles.header}>
          <Text style={styles.title}>History</Text>
          {items.length > 0 ? <IconButton icon="trash-outline" label="Clear history" onPress={confirmClear} /> : null}
        </Rise>
      }
      ListEmptyComponent={
        <Rise index={1} style={styles.empty}>
          <Ionicons name="time-outline" size={44} color={colors.muted} />
          <Text style={styles.emptyTitle}>Nothing here yet</Text>
          <Text style={styles.emptyBody}>Videos and songs you download show up here. Tap one to play it.</Text>
        </Rise>
      }
      renderItem={({ item, index }) => {
        const row = (
          <HistoryRow
            item={item}
            onOpen={() => openSaved(item.fileUri, () => again(item))}
            onAgain={() => again(item)}
            onRemove={() => remove(item.id)}
          />
        );
        // The title rises first, then the rows one after another, like the Download tab.
        return index < RISING_ROWS ? <Rise index={Math.min(index + 1, LAST_STEP)}>{row}</Rise> : row;
      }}
      ItemSeparatorComponent={() => <View style={{ height: space.md }} />}
    />
  );
}

function HistoryRow({
  item,
  onOpen,
  onAgain,
  onRemove,
}: {
  item: HistoryItem;
  onOpen: () => void;
  onAgain: () => void;
  onRemove: () => void;
}) {
  const press = usePressScale();
  const audio = item.mode === 'audio';
  return (
    <Animated.View style={press.style}>
      <Pressable
        onPress={onOpen}
        onPressIn={press.onPressIn}
        onPressOut={press.onPressOut}
        pressRetentionOffset={20}
        accessibilityRole="button"
        accessibilityLabel={`${audio ? 'Play' : 'Open'} ${item.title || displayUrl(item.url)}`}
      >
        <Card style={styles.row}>
          <View style={styles.thumb}>
            {item.thumbnail ? (
              <Image source={{ uri: item.thumbnail }} style={StyleSheet.absoluteFill} resizeMode="cover" accessibilityIgnoresInvertColors />
            ) : (
              <PlatformIcon platform={item.platform} size={22} />
            )}
            <View style={styles.badge}>
              <Ionicons name={audio ? 'musical-notes' : 'play'} size={14} color={colors.text} />
            </View>
          </View>
          <View style={styles.body}>
            <Text style={styles.itemTitle} numberOfLines={2}>
              {item.title || displayUrl(item.url)}
            </Text>
            <Text style={styles.meta} numberOfLines={1}>
              {PLATFORM_LABEL[item.platform]} · {audio ? 'Audio' : 'Video'} · {timeAgo(item.savedAt)}
            </Text>
          </View>
          <IconButton icon="refresh" label="Download again" onPress={onAgain} color={colors.text} />
          <IconButton icon="close" label="Remove from history" onPress={onRemove} />
        </Card>
      </Pressable>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: space.lg, ...centered, paddingBottom: space.xxl, flexGrow: 1 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: space.lg },
  title: { color: colors.text, fontSize: 30, fontWeight: '800' },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.sm, padding: space.md },
  thumb: {
    width: 52,
    height: 52,
    borderRadius: radius.sm,
    backgroundColor: colors.surfaceHigh,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  badge: {
    position: 'absolute',
    width: 26,
    height: 26,
    borderRadius: 13,
    backgroundColor: 'rgba(14, 15, 19, 0.6)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  body: { flex: 1, gap: 2, marginLeft: space.xs },
  itemTitle: { color: colors.text, fontSize: 15, fontWeight: '600' },
  meta: { color: colors.muted, fontSize: 12 },
  empty: { alignItems: 'center', paddingTop: space.xxl * 2, gap: space.sm, paddingHorizontal: space.xl },
  emptyTitle: { color: colors.text, fontSize: 18, fontWeight: '700' },
  emptyBody: { color: colors.muted, fontSize: 14, textAlign: 'center', lineHeight: 20 },
});
