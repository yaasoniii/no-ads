import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

import type { Mode } from '@/lib/api';
import type { Platform as SitePlatform } from '@/lib/urls';

export interface Settings {
  /** e.g. "http://192.168.1.20:8000". Empty until the user sets it up. */
  serverUrl: string;
  apiKey: string;
  /** Start downloading as soon as a link is shared to the app. */
  autoDownloadShared: boolean;
}

export const DEFAULT_SETTINGS: Settings = { serverUrl: '', apiKey: '', autoDownloadShared: true };

export interface HistoryItem {
  id: string;
  url: string;
  title: string;
  thumbnail: string | null;
  platform: SitePlatform;
  mode: Mode;
  savedAt: number;
}

export const HISTORY_LIMIT = 100;

const SETTINGS_KEY = 'noads.settings.v1';
const HISTORY_KEY = 'noads.history.v1';
const API_KEY_KEY = 'noads.apiKey';

// The API key is a credential, so on phones it goes in the Keychain / Keystore. The web
// preview has no secure store and falls back to plain storage.
const useSecureStore = Platform.OS !== 'web';

export async function loadSettings(): Promise<Settings> {
  try {
    const raw = await AsyncStorage.getItem(SETTINGS_KEY);
    const parsed = raw ? (JSON.parse(raw) as Partial<Settings>) : {};
    const apiKey = useSecureStore
      ? ((await SecureStore.getItemAsync(API_KEY_KEY)) ?? '')
      : (parsed.apiKey ?? '');
    return {
      serverUrl: typeof parsed.serverUrl === 'string' ? parsed.serverUrl : DEFAULT_SETTINGS.serverUrl,
      apiKey,
      autoDownloadShared:
        typeof parsed.autoDownloadShared === 'boolean' ? parsed.autoDownloadShared : DEFAULT_SETTINGS.autoDownloadShared,
    };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export async function saveSettings(settings: Settings): Promise<void> {
  const { apiKey, ...rest } = settings;
  try {
    if (useSecureStore) {
      await AsyncStorage.setItem(SETTINGS_KEY, JSON.stringify(rest));
      if (apiKey) await SecureStore.setItemAsync(API_KEY_KEY, apiKey);
      else await SecureStore.deleteItemAsync(API_KEY_KEY);
    } else {
      await AsyncStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
    }
  } catch {
    // Storage full or locked: the in-memory settings still work for this session.
  }
}

const isHistoryItem = (x: unknown): x is HistoryItem => {
  const o = x as Partial<HistoryItem> | null;
  return (
    !!o &&
    typeof o.id === 'string' &&
    typeof o.url === 'string' &&
    typeof o.title === 'string' &&
    typeof o.savedAt === 'number' &&
    (o.mode === 'video' || o.mode === 'audio')
  );
};

export async function loadHistory(): Promise<HistoryItem[]> {
  try {
    const raw = await AsyncStorage.getItem(HISTORY_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.filter(isHistoryItem).slice(0, HISTORY_LIMIT) : [];
  } catch {
    return [];
  }
}

export async function saveHistory(items: HistoryItem[]): Promise<void> {
  try {
    await AsyncStorage.setItem(HISTORY_KEY, JSON.stringify(items.slice(0, HISTORY_LIMIT)));
  } catch {
    // non-fatal
  }
}
