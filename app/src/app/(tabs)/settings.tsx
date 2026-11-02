import { Ionicons } from '@expo/vector-icons';
import Constants from 'expo-constants';
import React, { useState } from 'react';
import { KeyboardAvoidingView, Linking, Platform, ScrollView, StyleSheet, Switch, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Button, Card, IconButton, SectionLabel } from '@/components/ui';
import { ApiError, createApiClient } from '@/lib/api';
import { describeError } from '@/lib/download';
import { isInsecureRemote, normalizeServerUrl } from '@/lib/urls';
import { useSettings } from '@/state/settings';
import { colors, radius, space } from '@/theme';

const REPO_URL = 'https://github.com/yaasoniii/no-ads';

type TestResult = { ok: boolean; text: string } | null;

export default function SettingsScreen() {
  const { loaded } = useSettings();
  // The form's boxes start from the saved values, so don't mount it until they're read from disk.
  return loaded ? <SettingsForm /> : <View style={styles.flex} />;
}

function SettingsForm() {
  const insets = useSafeAreaInsets();
  const { settings, update } = useSettings();
  const [urlDraft, setUrlDraft] = useState(settings.serverUrl);
  const [keyDraft, setKeyDraft] = useState(settings.apiKey);
  const [showKey, setShowKey] = useState(false);
  const [urlError, setUrlError] = useState<string | null>(null);
  const [testing, setTesting] = useState(false);
  const [result, setResult] = useState<TestResult>(null);

  /** Validate and persist what's in the boxes. Returns the cleaned server URL, or null if unusable. */
  const commit = (): string | null => {
    const trimmedKey = keyDraft.trim();
    if (!urlDraft.trim()) {
      setUrlError(null);
      update({ serverUrl: '', apiKey: trimmedKey });
      return null;
    }
    const normalized = normalizeServerUrl(urlDraft);
    if (!normalized) {
      setUrlError("That doesn't look like an address. Try something like 192.168.1.20:8000");
      return null;
    }
    setUrlError(null);
    setUrlDraft(normalized);
    setKeyDraft(trimmedKey);
    update({ serverUrl: normalized, apiKey: trimmedKey });
    return normalized;
  };

  const test = async () => {
    setResult(null);
    const baseUrl = commit();
    if (!baseUrl) {
      setResult({ ok: false, text: 'Enter your server address first.' });
      return;
    }
    setTesting(true);
    try {
      const client = createApiClient({ baseUrl, apiKey: keyDraft.trim() || null });
      const health = await client.health();
      if (health.auth_required) {
        if (!keyDraft.trim()) throw new ApiError('This server needs an API key. Add it above.', 'auth', 401);
        // /health is public, so check the key against a protected endpoint. 404 = key accepted.
        await client.getJob('connection-test').catch((e: unknown) => {
          if (!(e instanceof ApiError) || e.kind !== 'not_found') throw e;
        });
      }
      setResult({ ok: true, text: `Connected · yt-dlp ${health.yt_dlp}` });
    } catch (error) {
      setResult({ ok: false, text: describeError(error) });
    } finally {
      setTesting(false);
    }
  };

  const insecure = isInsecureRemote(normalizeServerUrl(urlDraft) ?? '');

  return (
    <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView
        contentContainerStyle={[styles.content, { paddingTop: insets.top + space.lg }]}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
      >
        <Text style={styles.title}>Settings</Text>

        <View>
          <SectionLabel>Your server</SectionLabel>
          <Card style={styles.group}>
            <Text style={styles.fieldLabel}>Address</Text>
            <TextInput
              value={urlDraft}
              onChangeText={(t) => {
                setUrlDraft(t);
                setUrlError(null);
                setResult(null);
              }}
              onEndEditing={commit}
              placeholder="192.168.1.20:8000"
              placeholderTextColor={colors.muted}
              style={styles.input}
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType="url"
              accessibilityLabel="Server address"
            />
            {urlError ? <Text style={styles.error}>{urlError}</Text> : null}
            {insecure ? (
              <View style={styles.warning}>
                <Ionicons name="warning-outline" size={18} color={colors.warn} />
                <Text style={styles.warningText}>
                  This address uses plain http over the internet, so your API key can be read in transit. Use https.
                </Text>
              </View>
            ) : null}

            <Text style={[styles.fieldLabel, { marginTop: space.sm }]}>API key (optional)</Text>
            <View style={styles.keyRow}>
              <TextInput
                value={keyDraft}
                onChangeText={(t) => {
                  setKeyDraft(t);
                  setResult(null);
                }}
                onEndEditing={commit}
                placeholder="Only if you set one on the server"
                placeholderTextColor={colors.muted}
                style={[styles.input, styles.keyInput]}
                autoCapitalize="none"
                autoCorrect={false}
                secureTextEntry={!showKey}
                accessibilityLabel="API key"
              />
              <IconButton icon={showKey ? 'eye-off-outline' : 'eye-outline'} label={showKey ? 'Hide key' : 'Show key'} onPress={() => setShowKey((s) => !s)} />
            </View>

            <Button label="Test connection" icon="pulse-outline" variant="secondary" onPress={test} loading={testing} />
            {result ? (
              <View style={styles.resultRow} accessibilityLiveRegion="polite">
                <Ionicons
                  name={result.ok ? 'checkmark-circle' : 'alert-circle'}
                  size={18}
                  color={result.ok ? colors.accent : colors.danger}
                />
                <Text style={[styles.resultText, { color: result.ok ? colors.accent : colors.danger }]}>{result.text}</Text>
              </View>
            ) : null}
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
              No Ads fetches videos through a small server that you run yourself, then saves them to your phone. Nothing is sent to anyone else.
            </Text>
            <Button label="Server setup guide" icon="open-outline" variant="secondary" onPress={() => Linking.openURL(`${REPO_URL}#readme`)} />
            <Text style={styles.version}>Version {Constants.expoConfig?.version ?? '0.1.0'}</Text>
          </Card>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  content: { paddingHorizontal: space.lg, paddingBottom: space.xxl, gap: space.xl },
  title: { color: colors.text, fontSize: 30, fontWeight: '800' },
  group: { gap: space.sm },
  fieldLabel: { color: colors.text, fontSize: 14, fontWeight: '600' },
  input: {
    backgroundColor: colors.bg,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    color: colors.text,
    fontSize: 16,
    paddingHorizontal: space.md,
    minHeight: 48,
  },
  keyRow: { flexDirection: 'row', alignItems: 'center', gap: space.xs },
  keyInput: { flex: 1 },
  error: { color: colors.danger, fontSize: 13 },
  warning: { flexDirection: 'row', gap: space.sm, alignItems: 'flex-start' },
  warningText: { color: colors.warn, fontSize: 13, flex: 1, lineHeight: 18 },
  resultRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  resultText: { fontSize: 14, fontWeight: '600', flexShrink: 1 },
  switchRow: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  switchTitle: { color: colors.text, fontSize: 15, fontWeight: '600' },
  switchBody: { color: colors.muted, fontSize: 13, marginTop: 2, lineHeight: 18 },
  about: { color: colors.muted, fontSize: 14, lineHeight: 20 },
  version: { color: colors.muted, fontSize: 12, textAlign: 'center', marginTop: space.xs },
});
