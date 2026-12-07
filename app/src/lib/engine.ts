import { NoAdsEngine, type EngineEvent, type EngineResult } from '../../modules/noads-engine/src';

export type Mode = 'video' | 'audio';
export type Quality = 'best' | '1080' | '720' | '480';
export type UpdateChannel = 'stable' | 'nightly';

export interface EngineOptions {
  mode: Mode;
  quality: Quality;
  cookiesPath?: string | null;
}

export type { EngineEvent, EngineResult };

export type EngineErrorKind =
  | 'unavailable' // no engine on this platform/build
  | 'init' // the engine couldn't start
  | 'failed'; // yt-dlp tried and the site said no

export class EngineError extends Error {
  constructor(
    message: string,
    readonly kind: EngineErrorKind,
  ) {
    super(message);
    this.name = 'EngineError';
  }
}

/** What the download pipeline needs. The real one runs yt-dlp on the phone. */
export interface Engine {
  download(args: {
    id: string;
    url: string;
    options: EngineOptions;
    onEvent: (event: EngineEvent) => void;
    signal?: AbortSignal;
  }): Promise<EngineResult>;
  /** Delete the working files for one download. Must not throw. */
  cleanup(id: string): Promise<void>;
}

export const engineAvailable = NoAdsEngine != null;

const ANSI = /\x1b\[[0-9;]*[A-Za-z]/g;

/** Turn a raw yt-dlp error line into something a person can act on. */
export function friendlyError(message: string): string {
  let clean = (message || '').replace(ANSI, '').trim();
  clean = clean.replace(/^ERROR:\s*/, '');
  clean = clean.replace(/^\[[^\]]+\]\s*[\w-]+:\s*/, ''); // "[TikTok] 123: " prefix
  clean = clean.replace(/\s*\(caused by .*\)\s*$/, '');
  const lowered = clean.toLowerCase();
  const has = (...needles: string[]) => needles.some((n) => lowered.includes(n));

  if (has('unsupported url')) return "That link isn't supported, or it doesn't point to a video.";
  if (has('login required', 'log in', 'sign in', 'cookies', 'private')) {
    return 'This post needs a logged-in session (or is private). Add a cookies file in Settings.';
  }
  if (has('429', 'rate-limit', 'rate limit', 'too many requests')) {
    return 'The site is rate-limiting you. Try again in a few minutes.';
  }
  if (has('unable to download webpage', 'failed to resolve', 'network is unreachable', 'timed out', 'connection')) {
    return "Couldn't reach the site. Check your internet connection.";
  }
  if (has('http error 404')) return "That link doesn't exist anymore (404). Check it and try again.";
  if (has('http error 403')) {
    return 'The site refused the request (403). Try updating the downloader in Settings.';
  }
  if (has('video unavailable', 'not available', 'has been removed')) {
    return 'That video is unavailable (removed, region-locked, or private).';
  }
  if (has('unable to extract', 'unable to parse', 'extractor')) {
    return 'The site changed how it works. Update the downloader in Settings and try again.';
  }
  return clean.slice(0, 300) || 'The download failed.';
}

const MAX_HEIGHT: Record<Quality, number | null> = { best: null, '1080': 1080, '720': 720, '480': 480 };

/** Start the engine early (unpacks Python on first run). Resolves to the yt-dlp version. */
export async function initializeEngine(): Promise<string | null> {
  if (!NoAdsEngine) throw new EngineError('Downloading on the phone needs Android.', 'unavailable');
  try {
    return (await NoAdsEngine.initialize()).version ?? null;
  } catch (error) {
    throw new EngineError(errorMessage(error) ?? "The downloader couldn't start.", 'init');
  }
}

export async function updateEngine(
  channel: UpdateChannel,
): Promise<{ status: 'updated' | 'up-to-date'; version: string | null }> {
  if (!NoAdsEngine) throw new EngineError('Downloading on the phone needs Android.', 'unavailable');
  try {
    return await NoAdsEngine.update(channel);
  } catch (error) {
    throw new EngineError(`Update failed: ${errorMessage(error) ?? 'no connection?'}`, 'failed');
  }
}

/** Copy a finished file into Download/No Ads (Android 10+). Resolves to its content:// URI. */
export async function saveToDownloads(path: string, name: string): Promise<string> {
  if (!NoAdsEngine) throw new EngineError('Saving to Downloads needs Android.', 'unavailable');
  return NoAdsEngine.saveToDownloads(path, name);
}

export type OpenErrorKind = 'missing' | 'no-app' | 'failed';

export class OpenError extends Error {
  constructor(
    message: string,
    readonly kind: OpenErrorKind,
  ) {
    super(message);
    this.name = 'OpenError';
  }
}

/** Open a saved video or song in the phone's player. Throws `OpenError`. */
export async function openFile(uri: string): Promise<void> {
  if (!NoAdsEngine) throw new OpenError('Opening files needs the Android app.', 'failed');
  try {
    await NoAdsEngine.openFile(uri);
  } catch (error) {
    const code = errorCode(error);
    const kind: OpenErrorKind = code === 'ERR_NOT_FOUND' ? 'missing' : code === 'ERR_NO_APP' ? 'no-app' : 'failed';
    throw new OpenError(errorMessage(error) ?? "Couldn't open the file.", kind);
  }
}

function errorMessage(error: unknown): string | null {
  return error instanceof Error && error.message ? error.message : null;
}

function errorCode(error: unknown): string | undefined {
  return (error as { code?: unknown } | null)?.code as string | undefined;
}

export class DownloadCancelled extends Error {
  constructor() {
    super('Cancelled');
    this.name = 'DownloadCancelled';
  }
}

/** The real engine: yt-dlp + ffmpeg in the app, via the noads-engine native module. */
export const nativeEngine: Engine = {
  async download({ id, url, options, onEvent, signal }) {
    const native = NoAdsEngine;
    if (!native) throw new EngineError('Downloading on the phone needs Android.', 'unavailable');
    if (signal?.aborted) throw new DownloadCancelled();

    const subscription = native.addListener('onProgress', (event) => {
      if (event.id === id) onEvent(event);
    });
    const onAbort = () => native.cancel(id);
    signal?.addEventListener('abort', onAbort, { once: true });
    try {
      return await native.download(id, url, {
        mode: options.mode,
        maxHeight: MAX_HEIGHT[options.quality],
        cookiesPath: options.cookiesPath ?? null,
      });
    } catch (error) {
      if (signal?.aborted || errorCode(error) === 'ERR_CANCELLED') throw new DownloadCancelled();
      if (errorCode(error) === 'ERR_INIT') {
        throw new EngineError(errorMessage(error) ?? "The downloader couldn't start.", 'init');
      }
      throw new EngineError(friendlyError(errorMessage(error) ?? ''), 'failed');
    } finally {
      subscription.remove();
      signal?.removeEventListener('abort', onAbort);
    }
  },
  async cleanup(id) {
    await NoAdsEngine?.cleanup(id).catch(() => undefined);
  },
};
