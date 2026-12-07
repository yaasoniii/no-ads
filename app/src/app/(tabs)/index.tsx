import { Ionicons } from '@expo/vector-icons';
import * as Clipboard from 'expo-clipboard';
import React, { useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { DownloadCard } from '@/components/DownloadCard';
import { Button, Card, IconButton, PlatformIcon, Segmented } from '@/components/ui';
import type { Mode } from '@/lib/engine';
import { PLATFORM_LABEL, findLink, platformOf } from '@/lib/urls';
import { useDownloads } from '@/state/downloads';
import { useEngine } from '@/state/engine';
import { colors, radius, space } from '@/theme';

export default function DownloadScreen() {
  const insets = useSafeAreaInsets();
  const engine = useEngine();
  const { active, draftUrl, setDraftUrl, start, cancel, dismiss, retry } = useDownloads();
  const [mode, setMode] = useState<Mode>('video');
  const [message, setMessage] = useState<string | null>(null);

  const link = findLink(draftUrl);
  const platform = link ? platformOf(link) : null;
  const blocked = engine.status === 'unavailable' || engine.status === 'error';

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
        <View style={styles.brandRow}>
          <View style={styles.logo}>
            <Ionicons name="arrow-down" size={20} color={colors.onAccent} />
          </View>
          <Text style={styles.brand}>No Ads</Text>
        </View>
        <Text style={styles.headline}>Paste a link.{'\n'}Keep the video.</Text>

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

        <Card style={styles.composer}>
          <View style={styles.inputRow}>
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
            {draftUrl ? <IconButton icon="close-circle" label="Clear link" onPress={() => onChangeText('')} /> : null}
          </View>

          <View style={styles.hintRow}>
            {platform ? (
              <View style={styles.chip}>
                <PlatformIcon platform={platform} size={16} color={colors.accent} />
                <Text style={styles.chipText}>{platform === 'other' ? 'Link found' : `${PLATFORM_LABEL[platform]} link`}</Text>
              </View>
            ) : (
              <Button label="Paste" icon="clipboard-outline" variant="secondary" onPress={paste} style={styles.pasteButton} />
            )}
          </View>

          <Segmented value={mode} onChange={setMode} />
          <Button label="Download" icon="download" onPress={submit} disabled={blocked} />
          {message ? (
            <Text style={styles.error} accessibilityLiveRegion="polite">
              {message}
            </Text>
          ) : null}
        </Card>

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
              />
            ))}
          </View>
        ) : (
          <Card style={styles.tip}>
            <Ionicons name="share-outline" size={22} color={colors.accent} />
            <View style={styles.flex}>
              <Text style={styles.tipTitle}>Faster: use the Share button</Text>
              <Text style={styles.tipBody}>
                In TikTok or Instagram, tap Share, then pick No Ads. The video lands in your gallery, no pasting needed.
              </Text>
            </View>
          </Card>
        )}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  content: { paddingHorizontal: space.lg, paddingBottom: space.xxl, gap: space.lg },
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
