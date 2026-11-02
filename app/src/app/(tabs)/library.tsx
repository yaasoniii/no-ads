import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import React from 'react';
import { Alert, FlatList, Image, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Card, IconButton, PlatformIcon } from '@/components/ui';
import { timeAgo } from '@/lib/format';
import { PLATFORM_LABEL, displayUrl } from '@/lib/urls';
import { useDownloads } from '@/state/downloads';
import { useHistory } from '@/state/history';
import type { HistoryItem } from '@/state/storage';
import { colors, radius, space } from '@/theme';

export default function HistoryScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { items, remove, clear } = useHistory();
  const { setDraftUrl } = useDownloads();

  const again = (item: HistoryItem) => {
    setDraftUrl(item.url);
    router.navigate('/');
  };

  const confirmClear = () =>
    Alert.alert('Clear history?', 'This only clears the list. Videos already saved stay in your gallery.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Clear', style: 'destructive', onPress: clear },
    ]);

  return (
    <FlatList
      data={items}
      keyExtractor={(item) => item.id}
      contentContainerStyle={[styles.content, { paddingTop: insets.top + space.lg }]}
      ListHeaderComponent={
        <View style={styles.header}>
          <Text style={styles.title}>History</Text>
          {items.length > 0 ? <IconButton icon="trash-outline" label="Clear history" onPress={confirmClear} /> : null}
        </View>
      }
      ListEmptyComponent={
        <View style={styles.empty}>
          <Ionicons name="time-outline" size={44} color={colors.muted} />
          <Text style={styles.emptyTitle}>Nothing here yet</Text>
          <Text style={styles.emptyBody}>Videos you download will show up here so you can grab them again.</Text>
        </View>
      }
      renderItem={({ item }) => (
        <Card style={styles.row}>
          <View style={styles.thumb}>
            {item.thumbnail ? (
              <Image source={{ uri: item.thumbnail }} style={StyleSheet.absoluteFill} resizeMode="cover" accessibilityIgnoresInvertColors />
            ) : (
              <PlatformIcon platform={item.platform} size={22} />
            )}
          </View>
          <View style={styles.body}>
            <Text style={styles.itemTitle} numberOfLines={2}>
              {item.title || displayUrl(item.url)}
            </Text>
            <Text style={styles.meta} numberOfLines={1}>
              {PLATFORM_LABEL[item.platform]} · {item.mode === 'audio' ? 'Audio' : 'Video'} · {timeAgo(item.savedAt)}
            </Text>
          </View>
          <IconButton icon="refresh" label="Download again" onPress={() => again(item)} color={colors.text} />
          <IconButton icon="close" label="Remove from history" onPress={() => remove(item.id)} />
        </Card>
      )}
      ItemSeparatorComponent={() => <View style={{ height: space.md }} />}
    />
  );
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: space.lg, paddingBottom: space.xxl, flexGrow: 1 },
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
  body: { flex: 1, gap: 2, marginLeft: space.xs },
  itemTitle: { color: colors.text, fontSize: 15, fontWeight: '600' },
  meta: { color: colors.muted, fontSize: 12 },
  empty: { alignItems: 'center', paddingTop: space.xxl * 2, gap: space.sm, paddingHorizontal: space.xl },
  emptyTitle: { color: colors.text, fontSize: 18, fontWeight: '700' },
  emptyBody: { color: colors.muted, fontSize: 14, textAlign: 'center', lineHeight: 20 },
});
