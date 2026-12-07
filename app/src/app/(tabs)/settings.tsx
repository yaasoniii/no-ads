import { Ionicons } from '@expo/vector-icons';
import Constants from 'expo-constants';
import * as DocumentPicker from 'expo-document-picker';
import { File, Paths } from 'expo-file-system';
import React, { useState } from 'react';
import { ScrollView, StyleSheet, Switch, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Button, Card, Choices, SectionLabel } from '@/components/ui';
import type { Quality, UpdateChannel } from '@/lib/engine';
import { useEngine } from '@/state/engine';
import { useSettings } from '@/state/settings';
import { colors, space } from '@/theme';

type Result = { ok: boolean; text: string } | null;

const QUALITY_OPTIONS: { value: Quality; label: string }[] = [
  { value: 'best', label: 'Best' },
  { value: '1080', label: '1080p' },
  { value: '720', label: '720p' },
  { value: '480', label: '480p' },
];

const CHANNEL_OPTIONS: { value: UpdateChannel; label: string }[] = [
  { value: 'stable', label: 'Stable' },
  { value: 'nightly', label: 'Nightly' },
];

/** The file:// URI of a File as a plain path, which is what yt-dlp takes. */
const pathOf = (file: File) => decodeURIComponent(file.uri.replace(/^file:\/\//, ''));

export default function SettingsScreen() {
  const { loaded } = useSettings();
  return loaded ? <SettingsForm /> : <View style={styles.flex} />;
}

function SettingsForm() {
  const insets = useSafeAreaInsets();
  const { settings, update } = useSettings();
  const engine = useEngine();
  const [updateResult, setUpdateResult] = useState<Result>(null);
  const [cookiesResult, setCookiesResult] = useState<Result>(null);

  const engineLine =
    engine.status === 'ready'
      ? `yt-dlp ${engine.version ?? ''}`.trim()
      : engine.status === 'starting'
        ? 'Starting…'
        : engine.status === 'unavailable'
          ? 'Not available on this platform'
          : (engine.error ?? "Couldn't start");

  const updateNow = async () => {
    setUpdateResult(null);
    setUpdateResult(await engine.updateNow());
  };

  const importCookies = async () => {
    setCookiesResult(null);
    try {
      const picked = await DocumentPicker.getDocumentAsync({ type: ['text/plain', '*/*'], copyToCacheDirectory: true });
      if (picked.canceled || !picked.assets[0]) return;
      const source = new File(picked.assets[0].uri);
      const text = await source.text();
      // Netscape format: a header comment, or tab-separated lines with 7 fields.
      const looksRight =
        /^#\s*(Netscape )?HTTP Cookie File/im.test(text) ||
        text.split('\n').some((line) => line.split('\t').length === 7);
      if (!looksRight) {
        setCookiesResult({ ok: false, text: "That isn't a cookies.txt file (Netscape format)." });
        return;
      }
      const target = new File(Paths.document, 'cookies.txt');
      if (target.exists) target.delete();
      target.create();
      await target.write(text);
      try {
        source.delete();
      } catch {
        // cache copy; the OS clears it eventually
      }
      update({ cookiesPath: pathOf(target) });
      setCookiesResult({ ok: true, text: 'Cookies imported.' });
    } catch {
      setCookiesResult({ ok: false, text: "Couldn't read that file." });
    }
  };

  const removeCookies = () => {
    try {
      const target = new File(Paths.document, 'cookies.txt');
      if (target.exists) target.delete();
    } catch {
      // already gone
    }
    update({ cookiesPath: '' });
    setCookiesResult({ ok: true, text: 'Cookies removed.' });
  };

  return (
    <ScrollView contentContainerStyle={[styles.content, { paddingTop: insets.top + space.lg }]}>
      <Text style={styles.title}>Settings</Text>

      <View>
        <SectionLabel>Downloads</SectionLabel>
        <Card style={styles.group}>
          <Text style={styles.fieldLabel}>Video quality</Text>
          <Choices value={settings.quality} onChange={(quality) => update({ quality })} options={QUALITY_OPTIONS} />
          <Text style={styles.help}>
            The highest resolution to fetch. Lower saves data and space; if a video isn&apos;t offered that small, you get
            the smallest size it has.
          </Text>
        </Card>
      </View>

      <View>
        <SectionLabel>Downloader</SectionLabel>
        <Card style={styles.group}>
          <View style={styles.statusRow}>
            <Ionicons
              name={engine.status === 'ready' ? 'checkmark-circle' : engine.status === 'starting' ? 'time-outline' : 'alert-circle'}
              size={18}
              color={engine.status === 'ready' ? colors.accent : engine.status === 'starting' ? colors.muted : colors.danger}
            />
            <Text style={styles.statusText}>{engineLine}</Text>
          </View>
          <Text style={styles.help}>
            TikTok and Instagram change often. When downloads start failing, updating yt-dlp usually fixes it.
          </Text>
          <Button
            label="Update now"
            icon="refresh"
            variant="secondary"
            onPress={updateNow}
            loading={engine.updating}
            disabled={engine.status !== 'ready'}
          />
          {updateResult ? <ResultLine result={updateResult} /> : null}

          <View style={[styles.switchRow, styles.divider]}>
            <View style={styles.flex}>
              <Text style={styles.switchTitle}>Update automatically</Text>
              <Text style={styles.switchBody}>Check for a newer yt-dlp about once a day.</Text>
            </View>
            <Switch
              value={settings.autoUpdate}
              onValueChange={(v) => update({ autoUpdate: v })}
              trackColor={{ false: colors.border, true: colors.accent }}
              thumbColor={colors.text}
              accessibilityLabel="Update automatically"
            />
          </View>

          <Text style={[styles.fieldLabel, styles.divider]}>Update channel</Text>
          <Choices
            value={settings.updateChannel}
            onChange={(updateChannel) => update({ updateChannel })}
            options={CHANNEL_OPTIONS}
          />
          <Text style={styles.help}>Nightly gets site fixes days sooner, with a little more risk of new bugs.</Text>
        </Card>
      </View>

      <View>
        <SectionLabel>Logged-in posts</SectionLabel>
        <Card style={styles.group}>
          <Text style={styles.help}>
            Some Instagram posts only load for a logged-in account. Export a cookies.txt from a browser where you&apos;re
            logged in (with a &quot;Get cookies.txt&quot; extension) and import it here. It stays on this phone.
          </Text>
          <View style={styles.statusRow}>
            <Ionicons
              name={settings.cookiesPath ? 'key' : 'key-outline'}
              size={18}
              color={settings.cookiesPath ? colors.accent : colors.muted}
            />
            <Text style={styles.statusText}>{settings.cookiesPath ? 'Cookies file in use' : 'No cookies file'}</Text>
          </View>
          <Button
            label={settings.cookiesPath ? 'Replace cookies.txt' : 'Import cookies.txt'}
            icon="document-outline"
            variant="secondary"
            onPress={importCookies}
          />
          {settings.cookiesPath ? (
            <Button label="Remove cookies" icon="trash-outline" variant="secondary" onPress={removeCookies} />
          ) : null}
          {cookiesResult ? <ResultLine result={cookiesResult} /> : null}
        </Card>
      </View>

      <View>
        <SectionLabel>Sharing</SectionLabel>
        <Card style={styles.switchRow}>
          <View style={styles.flex}>
            <Text style={styles.switchTitle}>Download shared links automatically</Text>
            <Text style={styles.switchBody}>
              When you share a link to No Ads from another app, start downloading right away.
            </Text>
          </View>
          <Switch
            value={settings.autoDownloadShared}
            onValueChange={(v) => update({ autoDownloadShared: v })}
            trackColor={{ false: colors.border, true: colors.accent }}
            thumbColor={colors.text}
            accessibilityLabel="Download shared links automatically"
          />
        </Card>
      </View>

      <View>
        <SectionLabel>About</SectionLabel>
        <Card style={styles.group}>
          <Text style={styles.about}>
            No Ads downloads videos right on your phone with yt-dlp and ffmpeg, then saves them to your gallery. No server,
            and nothing is sent to anyone else.
          </Text>
          <Text style={styles.version}>Version {Constants.expoConfig?.version ?? '0.1.0'}</Text>
        </Card>
      </View>
    </ScrollView>
  );
}

function ResultLine({ result }: { result: NonNullable<Result> }) {
  const color = result.ok ? colors.accent : colors.danger;
  return (
    <View style={styles.statusRow} accessibilityLiveRegion="polite">
      <Ionicons name={result.ok ? 'checkmark-circle' : 'alert-circle'} size={18} color={color} />
      <Text style={[styles.resultText, { color }]}>{result.text}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  content: { paddingHorizontal: space.lg, paddingBottom: space.xxl, gap: space.xl },
  title: { color: colors.text, fontSize: 30, fontWeight: '800' },
  group: { gap: space.sm },
  fieldLabel: { color: colors.text, fontSize: 14, fontWeight: '600' },
  help: { color: colors.muted, fontSize: 13, lineHeight: 18 },
  statusRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  statusText: { color: colors.text, fontSize: 14, fontWeight: '600', flexShrink: 1 },
  resultText: { fontSize: 14, fontWeight: '600', flexShrink: 1 },
  divider: { marginTop: space.md },
  switchRow: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  switchTitle: { color: colors.text, fontSize: 15, fontWeight: '600' },
  switchBody: { color: colors.muted, fontSize: 13, marginTop: 2, lineHeight: 18 },
  about: { color: colors.muted, fontSize: 14, lineHeight: 20 },
  version: { color: colors.muted, fontSize: 12, textAlign: 'center', marginTop: space.xs },
});
