import AsyncStorage from '@react-native-async-storage/async-storage';

import type { Mode, Quality, UpdateChannel } from '@/lib/engine';
import type { Platform as SitePlatform } from '@/lib/urls';

export interface Settings {
  /** Highest video resolution to fetch. */
  quality: Quality;
  /** Start downloading as soon as a link is shared to the app. */
  autoDownloadShared: boolean;
  /** Check for a newer yt-dlp about once a day. Sites change often, so this keeps downloads working. */
  autoUpdate: boolean;
  updateChannel: UpdateChannel;
  /** When yt-dlp was last updated or checked (ms). */
  lastUpdateCheck: number;
  /** Imported cookies.txt (in app storage) for posts that need a login, or empty. */
  cookiesPath: string;
}

export const DEFAULT_SETTINGS: Settings = {
  quality: 'best',
  autoDownloadShared: true,
  autoUpdate: true,
  updateChannel: 'stable',
  lastUpdateCheck: 0,
  cookiesPath: '',
};

export interface HistoryItem {
  id: string;
  url: string;
  title: string;
  thumbnail: string | null;
  platform: SitePlatform;
  mode: Mode;
  savedAt: number;
  /** content:// URI of the saved file. Missing on items saved before this was recorded. */
  fileUri?: string | null;
}

export const HISTORY_LIMIT = 100;

const SETTINGS_KEY = 'noads.settings.v2';
const HISTORY_KEY = 'noads.history.v1';

const QUALITIES: Quality[] = ['best', '1080', '720', '480'];
const CHANNELS: UpdateChannel[] = ['stable', 'nightly'];

/** Read saved settings, keeping only values of the right shape. */
export function parseSettings(raw: unknown): Settings {
  const p = (raw && typeof raw === 'object' ? raw : {}) as Partial<Record<keyof Settings, unknown>>;
  const pick = <K extends keyof Settings>(key: K, ok: (v: unknown) => boolean): Settings[K] =>
    (ok(p[key]) ? p[key] : DEFAULT_SETTINGS[key]) as Settings[K];
  return {
    quality: pick('quality', (v) => QUALITIES.includes(v as Quality)),
    autoDownloadShared: pick('autoDownloadShared', (v) => typeof v === 'boolean'),
    autoUpdate: pick('autoUpdate', (v) => typeof v === 'boolean'),
    updateChannel: pick('updateChannel', (v) => CHANNELS.includes(v as UpdateChannel)),
    lastUpdateCheck: pick('lastUpdateCheck', (v) => typeof v === 'number' && Number.isFinite(v)),
    cookiesPath: pick('cookiesPath', (v) => typeof v === 'string'),
  };
}

export async function loadSettings(): Promise<Settings> {
  try {
    const raw = await AsyncStorage.getItem(SETTINGS_KEY);
    return parseSettings(raw ? JSON.parse(raw) : {});
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export async function saveSettings(settings: Settings): Promise<void> {
  try {
    await AsyncStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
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
