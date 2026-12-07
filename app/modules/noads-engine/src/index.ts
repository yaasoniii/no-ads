import { requireOptionalNativeModule, type EventSubscription } from 'expo';

export type EngineEvent =
  | { id: string; type: 'meta'; title?: string; uploader?: string; thumbnail?: string }
  | { id: string; type: 'progress'; fraction: number }
  | { id: string; type: 'processing' };

export interface EngineResult {
  path: string;
  size: number;
  title?: string;
  uploader?: string;
  thumbnail?: string;
  extractor?: string;
  duration?: number;
}

export interface NativeDownloadOptions {
  mode: 'video' | 'audio';
  maxHeight?: number | null;
  cookiesPath?: string | null;
}

interface NoAdsEngineNative {
  initialize(): Promise<{ version: string | null }>;
  download(id: string, url: string, options: NativeDownloadOptions): Promise<EngineResult>;
  cancel(id: string): boolean;
  update(channel: 'stable' | 'nightly'): Promise<{ status: 'updated' | 'up-to-date'; version: string | null }>;
  cleanup(id: string): Promise<void>;
  /** Copy a file into Download/No Ads (Android 10+). Resolves to its content:// URI. */
  saveToDownloads(path: string, name: string): Promise<string>;
  /** Open a saved file (content:// URI) in the app that handles its type. */
  openFile(uri: string): Promise<void>;
  addListener(event: 'onProgress', listener: (event: EngineEvent) => void): EventSubscription;
}

/** Null where the engine doesn't exist (iOS, web, Jest, Expo Go). */
export const NoAdsEngine = requireOptionalNativeModule<NoAdsEngineNative>('NoAdsEngine');
