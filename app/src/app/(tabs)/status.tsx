import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect, useRouter } from 'expo-router';
import React, { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  Alert,
  AppState,
  BackHandler,
  FlatList,
  Image,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';
import Animated, {
  useAnimatedReaction,
  useAnimatedRef,
  useAnimatedScrollHandler,
  useReducedMotion,
  useSharedValue,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { SavedBadge, SavedBurst } from '@/components/SavedBurst';
import { Button, Card, Choices, IconButton, usePressScale } from '@/components/ui';
import { buzz, tap, tick } from '@/lib/haptics';
import {
  STATUS_APPS,
  shareStatuses,
  statusKey,
  statusesAvailable,
  type StatusApp,
  type StatusItem,
  type StatusKind,
} from '@/lib/statuses';
import { Rise } from '@/components/Rise';
import { fadeIn, pop } from '@/motion';
import { useStatuses } from '@/state/statuses';
import { useStatusThumbnail } from '@/components/useStatusThumbnail';
import { MAX_CONTENT, centered, colors, radius, space } from '@/theme';

const GAP = space.sm;
/** Tiles stay about this wide or wider: two columns on a phone, more on DeX or a tablet. */
const MIN_TILE = 150;
/** No selection. One shared instance, so clearing an empty selection changes nothing and
 *  re-renders nothing. */
const NONE: ReadonlySet<string> = new Set();
/** The pager's pages, in order: swipe left for videos. */
const KINDS: StatusKind[] = ['image', 'video'];

export default function StatusScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { width } = useWindowDimensions();
  const { loaded, connected, apps, items, refreshing, listed, error, refresh, connect, isSaved, save } = useStatuses();

  const [kind, setKind] = useState<StatusKind>('image');
  /** Keys of the selected statuses. Selection mode is on while this isn't empty. */
  const [picked, setSelected] = useState<ReadonlySet<string>>(NONE);
  const [saving, setSaving] = useState<{ done: number; total: number } | null>(null);

  const photos = useMemo(() => items.filter((i) => i.kind === 'image'), [items]);
  const videos = useMemo(() => items.filter((i) => i.kind === 'video'), [items]);
  const shown = kind === 'image' ? photos : videos;
  // Only what's still there: WhatsApp may delete a selected status while you're choosing.
  const kindOptions = useMemo(
    () => [
      { value: 'image' as const, label: `Photos (${photos.length})`, icon: 'image-outline' as const },
      { value: 'video' as const, label: `Videos (${videos.length})`, icon: 'videocam-outline' as const },
    ],
    [photos.length, videos.length],
  );
  // Measured against every status, not the page in view: a selection is cleared on a page
  // switch anyway, and this way a switch doesn't make a new set (which would re-render every
  // tile on both pages). Same instance back when nothing was dropped, for the same reason.
  const selected = useMemo(() => {
    if (picked.size === 0) return NONE;
    const present = new Set(items.map(statusKey));
    const kept = [...picked].filter((k) => present.has(k));
    return kept.length === picked.size ? picked : new Set(kept);
  }, [picked, items]);
  const selecting = selected.size > 0;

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

  // Back leaves selection mode before it leaves the screen.
  useFocusEffect(
    useCallback(() => {
      if (!selecting) return;
      const sub = BackHandler.addEventListener('hardwareBackPress', () => {
        setSelected(NONE);
        return true;
      });
      return () => sub.remove();
    }, [selecting]),
  );

  const allow = async (app: StatusApp) => {
    const result = await connect(app);
    if (!result.ok && 'reason' in result) Alert.alert('Wrong folder', result.reason);
  };

  // Photos and Videos are two pages side by side: swipe between them, or tap the switch.
  // `page` is the scroll position in pages (fractional mid-swipe); the switch's highlight
  // follows it, and `kind` changes as soon as the swipe is more than halfway over.
  const reduced = useReducedMotion();
  const pager = useAnimatedRef<Animated.ScrollView>();
  const page = useSharedValue(0);
  // Whether the finger moved the pager (as opposed to a tap on the switch, which ticks itself).
  const swiping = useSharedValue(false);
  const onPagerScroll = useAnimatedScrollHandler({
    onBeginDrag: () => swiping.set(true),
    onScroll: (e) => {
      if (width > 0) page.set(e.contentOffset.x / width);
    },
    onMomentumEnd: () => swiping.set(false),
  });
  const settleKind = useCallback((index: number) => {
    const next = KINDS[index];
    if (!next) return;
    setKind(next);
    setSelected(NONE);
  }, []);
  useAnimatedReaction(
    () => Math.round(page.get()),
    (now, before) => {
      if (before === null || now === before) return;
      scheduleOnRN(settleKind, now);
      // A swipe ticks as the page flips over, halfway: the same moment the switch changes.
      if (swiping.get()) scheduleOnRN(tick);
    },
  );
  // Keep the same page in view if the screen is resized (rotation, split screen).
  useEffect(() => {
    pager.current?.scrollTo({ x: KINDS.indexOf(kind) * width, animated: false });
    // Only on a new width: a change of kind scrolls on its own.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [width]);
  // A tap only starts the slide. The re-render follows from the scroll, halfway across, the
  // same as a swipe: doing it on the tap put React's work on the slide's first frame.
  const switchKind = (next: StatusKind) => {
    pager.current?.scrollTo({ x: KINDS.indexOf(next) * width, animated: !reduced });
  };

  const toggle = (item: StatusItem) => {
    const next = new Set(selected);
    const key = statusKey(item);
    if (next.has(key)) next.delete(key);
    else next.add(key);
    setSelected(next);
  };

  const onPress = (item: StatusItem) => {
    if (selecting) {
      tick();
      toggle(item);
      return;
    }
    router.push({ pathname: '/status-preview', params: { app: item.app, name: item.name, kind: item.kind } });
  };

  const onLongPress = (item: StatusItem) => {
    // Holding a tile starts selecting: a firm tap. Holding while already selecting just ticks one.
    if (selecting) tick();
    else tap('medium');
    toggle(item);
  };

  // Tiles get press handlers that never change, so a memoised tile re-renders only when its
  // own props do. They call whatever the latest handlers are.
  const handlers = useRef({ onPress, onLongPress });
  useLayoutEffect(() => {
    handlers.current = { onPress, onLongPress };
  });
  const pressTile = useCallback((item: StatusItem) => handlers.current.onPress(item), []);
  const holdTile = useCallback((item: StatusItem) => handlers.current.onLongPress(item), []);

  const allSelected = shown.length > 0 && shown.every((i) => selected.has(statusKey(i)));
  const selectAll = () => setSelected(allSelected ? NONE : new Set(shown.map(statusKey)));

  const [sharing, setSharing] = useState(false);
  const shareSelected = async () => {
    setSharing(true);
    try {
      const { skipped } = await shareStatuses(shown.filter((i) => selected.has(statusKey(i))));
      if (skipped > 0) {
        Alert.alert(
          skipped === 1 ? '1 status was left out' : `${skipped} statuses were left out`,
          'WhatsApp had already removed them (statuses last 24 hours). The rest were shared.',
        );
      }
    } catch (e) {
      Alert.alert("Couldn't share", e instanceof Error ? e.message : 'Something went wrong.');
    } finally {
      setSharing(false);
    }
  };

  const saveSelected = async () => {
    const picked = shown.filter((i) => selected.has(statusKey(i)));
    const todo = picked.filter((i) => !isSaved(i));
    let failed = 0;
    let lastError: string | null = null;
    setSaving({ done: 0, total: todo.length });
    for (const [n, item] of todo.entries()) {
      const error = await save(item);
      if (error) {
        failed += 1;
        lastError = error;
      }
      setSaving({ done: n + 1, total: todo.length });
    }
    setSaving(null);
    setSelected(NONE);
    if (failed > 0) {
      buzz('error');
      Alert.alert(
        failed === todo.length ? "Couldn't save" : `Saved ${todo.length - failed} of ${todo.length}`,
        lastError ?? 'Some statuses could not be saved.',
      );
    } else {
      buzz('success');
    }
  };

  const inner = Math.min(width, MAX_CONTENT) - space.lg * 2;
  const columns = Math.max(2, Math.min(6, Math.floor((inner + GAP) / (MIN_TILE + GAP))));
  const tile = (inner - GAP * (columns - 1)) / columns;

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
        <Rise index={1}>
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
            <Button label="Use WhatsApp Business" variant="ghost" onPress={() => allow('business')} style={styles.stretch} />
          </Card>
        </Rise>
      </Screen>
    );
  }

  const otherApp: StatusApp | null = !apps.includes('business')
    ? 'business'
    : !apps.includes('whatsapp')
      ? 'whatsapp'
      : null;
  const pickedCount = shown.filter((i) => selected.has(statusKey(i))).length;
  const unsavedPicked = shown.filter((i) => selected.has(statusKey(i)) && !isSaved(i)).length;

  const grid = (k: StatusKind) => (
    <FlatList
      // A FlatList can't change its column count in place: a new key remounts it.
      key={`${k}-${columns}`}
      style={{ width }}
      data={k === 'image' ? photos : videos}
      numColumns={columns}
      keyExtractor={statusKey}
      columnWrapperStyle={styles.row}
      extraData={selected}
      contentContainerStyle={[styles.content, styles.grid, selecting && styles.contentSelecting]}
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          onRefresh={() => refresh({ visible: true })}
          tintColor={colors.accent} colors={[colors.accent]} />
      }
      ListEmptyComponent={
        !listed || refreshing ? undefined : (
          <Empty
            icon={k === 'image' ? 'image-outline' : 'videocam-outline'}
            title={k === 'image' ? 'No photo statuses' : 'No video statuses'}
            body="Open some statuses in WhatsApp, then come back here. Only the ones you've viewed appear."
          />
        )
      }
      ListFooterComponent={
        otherApp && !selecting ? (
          <Button
            label={`Also show ${STATUS_APPS[otherApp].label}`}
            variant="ghost"
            onPress={() => allow(otherApp)}
            style={styles.footer}
          />
        ) : undefined
      }
      renderItem={({ item }) => (
        <Tile
          item={item}
          size={tile}
          saved={isSaved(item)}
          selecting={selecting}
          selected={selected.has(statusKey(item))}
          onPress={pressTile}
          onLongPress={holdTile}
        />
      )}
    />
  );

  return (
    <View style={styles.flex}>
      <Rise index={0} style={[styles.header, styles.headerFixed, { paddingTop: insets.top + space.lg }]}>
        {selecting ? (
          <View style={styles.selectBar}>
            <IconButton icon="close" label="Stop selecting" onPress={() => setSelected(NONE)} color={colors.text} />
            <Text style={styles.selectCount}>{pickedCount} selected</Text>
            <Button label={allSelected ? 'Select none' : 'Select all'} variant="ghost" onPress={selectAll} />
          </View>
        ) : (
          <>
            <Text style={styles.title}>Status</Text>
            <Text style={styles.body}>
              Statuses you&apos;ve viewed in {apps.map((a) => STATUS_APPS[a].label).join(' and ')}, for 24 hours.
              Tap to view, hold to select several, swipe for {kind === 'image' ? 'videos' : 'photos'}.
            </Text>
          </>
        )}
        <Choices
          value={kind}
          onChange={switchKind}
          position={page}
          options={kindOptions}
        />
        {error ? <Text style={styles.error}>{error}</Text> : null}
      </Rise>

      <Animated.ScrollView
        ref={pager}
        horizontal
        pagingEnabled
        // A selection belongs to one page: the pager holds still while you choose.
        scrollEnabled={!selecting}
        showsHorizontalScrollIndicator={false}
        onScroll={onPagerScroll}
        scrollEventThrottle={16}
        style={styles.flex}
      >
        {KINDS.map(grid)}
      </Animated.ScrollView>

      {selecting ? (
        <Animated.View entering={pop} style={styles.saveBar}>
          <Button
            label="Share"
            icon="share-social-outline"
            variant="secondary"
            onPress={shareSelected}
            loading={sharing}
            disabled={!!saving}
          />
          <View style={styles.saveButton}>
            <Button
              label={
                saving
                  ? `Saving ${saving.done + 1 > saving.total ? saving.total : saving.done + 1} of ${saving.total}…`
                  : unsavedPicked === 0
                    ? 'Already saved'
                    : `Save ${unsavedPicked}`
              }
              icon="download-outline"
              onPress={saveSelected}
              disabled={!!saving || sharing || unsavedPicked === 0}
            />
          </View>
        </Animated.View>
      ) : null}
    </View>
  );
}

const Tile = memo(function Tile({
  item,
  size,
  saved,
  selecting,
  selected,
  onPress,
  onLongPress,
}: {
  item: StatusItem;
  size: number;
  saved: boolean;
  selecting: boolean;
  selected: boolean;
  onPress: (item: StatusItem) => void;
  onLongPress: (item: StatusItem) => void;
}) {
  const press = usePressScale();
  const thumb = useStatusThumbnail(item);
  return (
    <Animated.View style={press.style}>
      <Pressable
        onPress={() => onPress(item)}
        onLongPress={() => onLongPress(item)}
        delayLongPress={300}
        onPressIn={press.onPressIn}
        onPressOut={press.onPressOut}
        accessibilityRole={selecting ? 'checkbox' : 'button'}
        accessibilityState={selecting ? { checked: selected } : undefined}
        accessibilityLabel={`${item.kind === 'video' ? 'Video' : 'Photo'} status${saved ? ', saved' : ''}`}
        accessibilityHint={selecting ? undefined : 'Hold to select several'}
        style={[styles.tile, { width: size, height: (size * 4) / 3 }, selected && styles.tileSelected]}
      >
        {thumb ? (
          <Image source={{ uri: thumb }} style={StyleSheet.absoluteFill} resizeMode="cover" accessibilityIgnoresInvertColors />
        ) : (
          <Ionicons name={item.kind === 'video' ? 'videocam-outline' : 'image-outline'} size={26} color={colors.muted} />
        )}
        {selected ? <View style={styles.selectedTint} /> : null}
        {item.kind === 'video' ? (
          <View style={styles.playBadge}>
            <Ionicons name="play" size={14} color={colors.text} />
          </View>
        ) : null}
        <View pointerEvents="none" style={styles.savedSpot}>
          <SavedBurst active={saved} size={44} />
          <SavedBadge saved={saved} style={styles.savedBadge}>
            <Ionicons name="checkmark" size={14} color={colors.onAccent} />
          </SavedBadge>
        </View>
        {selecting ? (
          <View style={[styles.selectCircle, selected && styles.selectCircleOn]}>
            {selected ? <Ionicons name="checkmark" size={16} color={colors.onAccent} /> : null}
          </View>
        ) : null}
      </Pressable>
    </Animated.View>
  );
});

function Screen({ top, children }: { top: number; children: React.ReactNode }) {
  return (
    <View style={[styles.content, styles.flex, { paddingTop: top + space.lg }]}>
      <Rise index={0} style={styles.header}>
        <Text style={styles.title}>Status</Text>
      </Rise>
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
  content: { paddingHorizontal: space.lg, ...centered, paddingBottom: space.xxl, flexGrow: 1 },
  contentSelecting: { paddingBottom: 96 },
  header: { gap: space.md, marginBottom: space.lg },
  headerFixed: { paddingHorizontal: space.lg, ...centered, marginBottom: 0, paddingBottom: space.md },
  grid: { paddingTop: space.sm },
  title: { color: colors.text, fontSize: 30, fontWeight: '800' },
  body: { color: colors.muted, fontSize: 14, lineHeight: 20 },
  strong: { color: colors.text, fontWeight: '700' },
  error: { color: colors.danger, fontSize: 14, fontWeight: '600' },
  selectBar: { flexDirection: 'row', alignItems: 'center', gap: space.sm, minHeight: 44 },
  selectCount: { flex: 1, color: colors.text, fontSize: 20, fontWeight: '700' },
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
    borderWidth: 2,
    borderColor: 'transparent',
  },
  tileSelected: { borderColor: colors.accent },
  selectedTint: { ...StyleSheet.absoluteFill, backgroundColor: 'rgba(52, 211, 153, 0.18)' },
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
  savedSpot: { position: 'absolute', left: 6, top: 6, width: 22, height: 22 },
  savedBadge: {
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: colors.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  selectCircle: {
    position: 'absolute',
    right: 6,
    top: 6,
    width: 24,
    height: 24,
    borderRadius: 12,
    borderWidth: 2,
    borderColor: colors.text,
    backgroundColor: 'rgba(14, 15, 19, 0.35)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  selectCircleOn: { backgroundColor: colors.accent, borderColor: colors.accent },
  saveBar: { position: 'absolute', left: space.lg, right: space.lg, bottom: space.lg, flexDirection: 'row', gap: space.sm },
  saveButton: { flex: 1 },
  footer: { marginTop: space.lg },
  empty: { alignItems: 'center', paddingTop: space.xxl * 2, gap: space.sm, paddingHorizontal: space.xl },
  emptyTitle: { color: colors.text, fontSize: 18, fontWeight: '700' },
  emptyBody: { color: colors.muted, fontSize: 14, textAlign: 'center', lineHeight: 20 },
});
