import { Ionicons } from '@expo/vector-icons';
import * as Clipboard from 'expo-clipboard';
import * as Haptics from 'expo-haptics';
import React, { useEffect, useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import Animated, { interpolateColor, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { DownloadCard } from '@/components/DownloadCard';
import { Button, Card, IconButton, PlatformIcon, Segmented } from '@/components/ui';
import { openSaved } from '@/lib/openSaved';
import { PLATFORM_LABEL, findLink, platformOf } from '@/lib/urls';
import { useDownloads } from '@/state/downloads';
import { useEngine } from '@/state/engine';
import { EASE_OUT, cardExit, fadeIn, fadeOut, pop, rise, useRiseIn } from '@/motion';
import { centered, colors, radius, space } from '@/theme';

export default function DownloadScreen() {
  const insets = useSafeAreaInsets();
  const engine = useEngine();
  const { active, draftUrl, setDraftUrl, draftMode: mode, setDraftMode: setMode, start, cancel, dismiss, retry } =
    useDownloads();
  const [message, setMessage] = useState<string | null>(null);

  const link = findLink(draftUrl);
  const platform = link ? platformOf(link) : null;
  const blocked = engine.status === 'unavailable' || engine.status === 'error';

  // The link box lights up the moment it holds a link.
  const linked = useSharedValue(0);
  useEffect(() => {
    linked.set(withTiming(link ? 1 : 0, { duration: 200, easing: EASE_OUT }));
  }, [link, linked]);
  const inputStyle = useAnimatedStyle(() => ({
    borderColor: interpolateColor(linked.get(), [0, 1], [colors.border, colors.accent]),
  }));

  const onChangeText = (text: string) => {
    setMessage(null);
    setDraftUrl(text);
  };

  const paste = async () => {
    try {
      const text = await Clipboard.getStringAsync();
      if (!text.trim()) {
        setMessage('Your clipboard is empty. Copy a link first.');
        return;
      }
      setDraftUrl(text.trim());
      setMessage(findLink(text) ? null : "The clipboard doesn't contain a link.");
    } catch {
      setMessage("Couldn't read the clipboard. Paste into the box instead.");
    }
  };

  const submit = () => {
    if (!link) {
      setMessage(draftUrl.trim() ? "That doesn't look like a link." : 'Paste a link first.');
      return;
    }
    const result = start(link, mode);
    if (result.ok) {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => undefined);
      setDraftUrl('');
      setMessage(null);
    } else {
      setMessage(result.reason);
    }
  };

  return (
    <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView
        contentContainerStyle={[styles.content, { paddingTop: insets.top + space.lg }]}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
      >
        <Animated.View entering={rise(0)} style={styles.brandRow}>
          <View style={styles.logo}>
            <Ionicons name="arrow-down" size={20} color={colors.onAccent} />
          </View>
          <Text style={styles.brand}>No Ads</Text>
        </Animated.View>
        <Animated.Text entering={rise(1)} style={styles.headline}>Paste a link.{'\n'}Keep the video.</Animated.Text>

        {blocked ? (
          <Card style={styles.notice}>
            <Ionicons name="warning-outline" size={22} color={colors.warn} />
            <View style={styles.flex}>
              <Text style={styles.noticeTitle}>
                {engine.status === 'unavailable' ? 'Android only' : "The downloader couldn't start"}
              </Text>
              <Text style={styles.noticeBody}>
                {engine.status === 'unavailable'
                  ? 'No Ads downloads on the phone itself, which needs the Android app.'
                  : (engine.error ?? 'Restart the app and try again.')}
              </Text>
            </View>
          </Card>
        ) : engine.status === 'starting' ? (
          <Text style={styles.starting}>Getting the downloader ready… (the first launch takes a few seconds)</Text>
        ) : null}

        <Animated.View entering={rise(2)}>
          <Card style={styles.composer}>
            <Animated.View style={[styles.inputRow, inputStyle]}>
              <TextInput
                value={draftUrl}
                onChangeText={onChangeText}
                onSubmitEditing={submit}
                placeholder="Paste a TikTok or Instagram link"
                placeholderTextColor={colors.muted}
                style={styles.input}
                autoCapitalize="none"
                autoCorrect={false}
                keyboardType="url"
                returnKeyType="go"
                accessibilityLabel="Video link"
              />
              {draftUrl ? (
                <Animated.View entering={fadeIn} exiting={fadeOut}>
                  <IconButton icon="close-circle" label="Clear link" onPress={() => onChangeText('')} />
                </Animated.View>
              ) : null}
            </Animated.View>

            <View style={styles.hintRow}>
              {platform ? (
                <Animated.View key="chip" entering={pop} style={styles.chip}>
                  <PlatformIcon platform={platform} size={16} color={colors.accent} />
                  <Text style={styles.chipText}>{platform === 'other' ? 'Link found' : `${PLATFORM_LABEL[platform]} link`}</Text>
                </Animated.View>
              ) : (
                <Animated.View key="paste" entering={fadeIn}>
                  <Button label="Paste" icon="clipboard-outline" variant="secondary" onPress={paste} style={styles.pasteButton} />
                </Animated.View>
              )}
            </View>

            <Segmented value={mode} onChange={setMode} />
            <Button label="Download" icon="download" onPress={submit} disabled={blocked} />
            {message ? (
              <Animated.Text entering={fadeIn} style={styles.error} accessibilityLiveRegion="polite">
                {message}
              </Animated.Text>
            ) : null}
          </Card>
        </Animated.View>

        {active.length > 0 ? (
          <View style={styles.list}>
            {active.map((item) => (
              <DownloadCard
                key={item.id}
                item={item}
                onCancel={() => cancel(item.id)}
                onDismiss={() => dismiss(item.id)}
                onRetry={() => {
                  const r = retry(item.id);
                  if (!r.ok) setMessage(r.reason);
                }}
                onOpen={() => openSaved(item.fileUri)}
              />
            ))}
          </View>
        ) : (
          <ShareTip />
        )}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

/** The share tip under the composer. It rises in with a style, not an `entering` layout animation:
 *  the composer above changes height (Paste button vs link chip, an error line), and a layout
 *  animation could leave the tip stranded on top of the Download button. */
function ShareTip() {
  const style = useRiseIn(3);
  return (
    <Animated.View exiting={cardExit} style={style}>
      <Card style={styles.tip}>
        <Ionicons name="share-outline" size={22} color={colors.accent} />
        <View style={styles.flex}>
          <Text style={styles.tipTitle}>Faster: use the Share button</Text>
          <Text style={styles.tipBody}>
            In TikTok or Instagram, tap Share, then pick No Ads. The video lands in your gallery, no pasting needed.
          </Text>
        </View>
      </Card>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  content: { paddingHorizontal: space.lg, ...centered, paddingBottom: space.xxl, gap: space.lg },
  brandRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  logo: {
    width: 32,
    height: 32,
    borderRadius: 10,
    backgroundColor: colors.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  brand: { color: colors.text, fontSize: 18, fontWeight: '800', letterSpacing: 0.2 },
  headline: { color: colors.text, fontSize: 34, lineHeight: 40, fontWeight: '800' },
  composer: { gap: space.md },
  inputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.bg,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    paddingLeft: space.md,
    paddingRight: space.xs,
    minHeight: 52,
  },
  input: { flex: 1, color: colors.text, fontSize: 16, paddingVertical: space.md },
  hintRow: { flexDirection: 'row' },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: 'rgba(52, 211, 153, 0.12)',
    borderRadius: radius.pill,
    paddingHorizontal: space.md,
    paddingVertical: 6,
  },
  chipText: { color: colors.accent, fontSize: 13, fontWeight: '700' },
  pasteButton: { minHeight: 40, paddingHorizontal: space.md },
  error: { color: colors.danger, fontSize: 14 },
  list: { gap: space.md },
  notice: { flexDirection: 'row', alignItems: 'center', gap: space.md, borderColor: colors.warn },
  noticeTitle: { color: colors.text, fontSize: 15, fontWeight: '700' },
  noticeBody: { color: colors.muted, fontSize: 13, marginTop: 2 },
  starting: { color: colors.muted, fontSize: 13 },
  tip: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  tipTitle: { color: colors.text, fontSize: 15, fontWeight: '700' },
  tipBody: { color: colors.muted, fontSize: 13, marginTop: 2, lineHeight: 18 },
});
