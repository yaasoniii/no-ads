import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect, useRouter } from 'expo-router';
import React, { useCallback, useEffect, useState } from 'react';
import { Alert, AppState, Image, Pressable, RefreshControl, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import Animated from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Button, Card, usePressScale } from '@/components/ui';
import { STATUS_APPS, statusThumbnail, statusesAvailable, type StatusApp, type StatusItem } from '@/lib/statuses';
import { fadeIn, pop, rise } from '@/motion';
import { useStatuses } from '@/state/statuses';
import { colors, radius, space } from '@/theme';

const COLUMNS = 3;
const GAP = space.sm;

export default function StatusScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { width } = useWindowDimensions();
  const { loaded, connected, apps, items, refreshing, error, refresh, connect, isSaved } = useStatuses();

  // Statuses come and go all day: re-read the folder whenever the tab is opened, and when the
  // user comes back from WhatsApp.
  useFocusEffect(
    useCallback(() => {
      if (!loaded || !connected) return;
      void refresh();
      const sub = AppState.addEventListener('change', (s) => {
        if (s === 'active') void refresh();
      });
      return () => sub.remove();
    }, [loaded, connected, refresh]),
  );

  const allow = async (app: StatusApp) => {
    const result = await connect(app);
    if (!result.ok && 'reason' in result) Alert.alert('Wrong folder', result.reason);
  };

  const tile = (width - space.lg * 2 - GAP * (COLUMNS - 1)) / COLUMNS;
  const open = (item: StatusItem) =>
    router.push({ pathname: '/status-preview', params: { app: item.app, name: item.name } });

  if (!statusesAvailable) {
    return (
      <Screen top={insets.top}>
        <Empty icon="logo-whatsapp" title="Android only" body="Saving WhatsApp statuses needs the Android app." />
      </Screen>
    );
  }
  if (!loaded) return <View style={styles.flex} />;

  if (!connected) {
    return (
      <Screen top={insets.top}>
        <Animated.View entering={rise(1)}>
          <Card style={styles.connect}>
            <Ionicons name="logo-whatsapp" size={40} color={colors.accent} />
            <Text style={styles.connectTitle}>Save WhatsApp statuses</Text>
            <Text style={styles.body}>
              Photos and videos from statuses you&apos;ve viewed show up here, ready to save to your gallery.
            </Text>
            <Text style={styles.body}>
              No Ads needs your OK to read WhatsApp&apos;s statuses folder, once. Android opens that folder next: tap{' '}
              <Text style={styles.strong}>Use this folder</Text>, then <Text style={styles.strong}>Allow</Text>.
            </Text>
            <Button label="Allow access" icon="folder-open-outline" onPress={() => allow('whatsapp')} style={styles.stretch} />
            <Button
              label="Use WhatsApp Business"
              variant="ghost"
              onPress={() => allow('business')}
              style={styles.stretch}
            />
          </Card>
        </Animated.View>
      </Screen>
    );
  }

  const otherApp: StatusApp | null = !apps.includes('business')
    ? 'business'
    : !apps.includes('whatsapp')
      ? 'whatsapp'
      : null;

  return (
    <Animated.FlatList
      data={items}
      key={COLUMNS}
      numColumns={COLUMNS}
      keyExtractor={(item) => `${item.app}/${item.name}`}
      columnWrapperStyle={styles.row}
      contentContainerStyle={[styles.content, { paddingTop: insets.top + space.lg }]}
      refreshControl={
        <RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={colors.accent} colors={[colors.accent]} />
      }
      ListHeaderComponent={
        <Animated.View entering={rise(0)} style={styles.header}>
          <Text style={styles.title}>Status</Text>
          <Text style={styles.body}>
            Statuses you&apos;ve viewed in {apps.map((a) => STATUS_APPS[a].label).join(' and ')}, for 24 hours. Tap one
            to see it and save it.
          </Text>
          {error ? <Text style={styles.error}>{error}</Text> : null}
        </Animated.View>
      }
      ListEmptyComponent={
        refreshing ? undefined : (
          <Empty
            icon="eye-outline"
            title="No statuses yet"
            body="Open some statuses in WhatsApp, then come back here. Only the ones you've viewed appear."
          />
        )
      }
      ListFooterComponent={
        otherApp ? (
          <Button
            label={`Also show ${STATUS_APPS[otherApp].label}`}
            variant="ghost"
            onPress={() => allow(otherApp)}
            style={styles.footer}
          />
        ) : undefined
      }
      renderItem={({ item }) => <Tile item={item} size={tile} saved={isSaved(item)} onPress={() => open(item)} />}
    />
  );
}

function Tile({ item, size, saved, onPress }: { item: StatusItem; size: number; saved: boolean; onPress: () => void }) {
  const press = usePressScale();
  const [thumb, setThumb] = useState<string | null>(item.kind === 'image' ? item.uri : null);

  useEffect(() => {
    if (item.kind === 'image') return;
    let cancelled = false;
    statusThumbnail(item).then((uri) => {
      if (!cancelled) setThumb(uri);
    });
    return () => {
      cancelled = true;
    };
  }, [item]);

  return (
    <Animated.View style={press.style}>
      <Pressable
        onPress={onPress}
        onPressIn={press.onPressIn}
        onPressOut={press.onPressOut}
        accessibilityRole="button"
        accessibilityLabel={`${item.kind === 'video' ? 'Video' : 'Photo'} status${saved ? ', saved' : ''}`}
        style={[styles.tile, { width: size, height: (size * 4) / 3 }]}
      >
        {thumb ? (
          <Image source={{ uri: thumb }} style={StyleSheet.absoluteFill} resizeMode="cover" accessibilityIgnoresInvertColors />
        ) : (
          <Ionicons name={item.kind === 'video' ? 'videocam-outline' : 'image-outline'} size={26} color={colors.muted} />
        )}
        {item.kind === 'video' ? (
          <View style={styles.playBadge}>
            <Ionicons name="play" size={14} color={colors.text} />
          </View>
        ) : null}
        {saved ? (
          <Animated.View entering={pop} style={styles.savedBadge}>
            <Ionicons name="checkmark" size={14} color={colors.onAccent} />
          </Animated.View>
        ) : null}
      </Pressable>
    </Animated.View>
  );
}

function Screen({ top, children }: { top: number; children: React.ReactNode }) {
  return (
    <View style={[styles.content, styles.flex, { paddingTop: top + space.lg }]}>
      <Animated.View entering={rise(0)} style={styles.header}>
        <Text style={styles.title}>Status</Text>
      </Animated.View>
      {children}
    </View>
  );
}

function Empty({ icon, title, body }: { icon: React.ComponentProps<typeof Ionicons>['name']; title: string; body: string }) {
  return (
    <Animated.View entering={fadeIn} style={styles.empty}>
      <Ionicons name={icon} size={44} color={colors.muted} />
      <Text style={styles.emptyTitle}>{title}</Text>
      <Text style={styles.emptyBody}>{body}</Text>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  content: { paddingHorizontal: space.lg, paddingBottom: space.xxl, flexGrow: 1 },
  header: { gap: space.sm, marginBottom: space.lg },
  title: { color: colors.text, fontSize: 30, fontWeight: '800' },
  body: { color: colors.muted, fontSize: 14, lineHeight: 20 },
  strong: { color: colors.text, fontWeight: '700' },
  error: { color: colors.danger, fontSize: 14, fontWeight: '600' },
  connect: { alignItems: 'center', gap: space.md, paddingVertical: space.xl },
  connectTitle: { color: colors.text, fontSize: 20, fontWeight: '700' },
  stretch: { alignSelf: 'stretch' },
  row: { gap: GAP, marginBottom: GAP },
  tile: {
    borderRadius: radius.sm,
    backgroundColor: colors.surfaceHigh,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
  playBadge: {
    position: 'absolute',
    left: 6,
    bottom: 6,
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: 'rgba(14, 15, 19, 0.6)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  savedBadge: {
    position: 'absolute',
    right: 6,
    top: 6,
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: colors.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  footer: { marginTop: space.lg },
  empty: { alignItems: 'center', paddingTop: space.xxl * 2, gap: space.sm, paddingHorizontal: space.xl },
  emptyTitle: { color: colors.text, fontSize: 18, fontWeight: '700' },
  emptyBody: { color: colors.muted, fontSize: 14, textAlign: 'center', lineHeight: 20 },
});
