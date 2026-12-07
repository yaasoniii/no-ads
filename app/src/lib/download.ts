import { DownloadCancelled, Engine, EngineError, EngineOptions, EngineResult, Mode } from './engine';

export { DownloadCancelled };

export type Phase = 'starting' | 'preparing' | 'downloading' | 'saving' | 'done';

export interface Progress {
  phase: Phase;
  /** 0..1 across the whole pipeline: fetching, then converting, then saving. */
  fraction: number;
  title?: string | null;
  thumbnail?: string | null;
  uploader?: string | null;
}

export type SaveErrorKind = 'permission' | 'unavailable' | 'failed';

export class SaveError extends Error {
  constructor(
    message: string,
    readonly kind: SaveErrorKind,
  ) {
    super(message);
    this.name = 'SaveError';
  }
}

export type SaveDestination = 'gallery' | 'downloads' | 'share-sheet';

export interface Saved {
  destination: SaveDestination;
  /** content:// URI of the saved file, for opening it later. Null when there isn't one (share sheet). */
  fileUri: string | null;
}

/** Everything that touches the phone's gallery. Injected so the pipeline can be tested without a device. */
export interface DeviceOps {
  /**
   * Put the file where the user can use it: video in the gallery, audio in Downloads (or the
   * share sheet where that isn't possible). `title` names the saved audio file.
   */
  save(args: { uri: string; mode: Mode; title?: string | null }): Promise<Saved>;
}

export interface RunOptions {
  id: string;
  url: string;
  options: EngineOptions;
  engine: Engine;
  device: DeviceOps;
  onProgress: (progress: Progress) => void;
  signal?: AbortSignal;
}

export interface Outcome extends Saved {
  result: EngineResult;
}

// Share of the progress bar given to each stage.
const FETCH_SHARE = 0.9; // the rest is converting + saving
const PROCESSING_AT = 0.93;

const toUri = (path: string) => (path.startsWith('file://') ? path : `file://${path}`);

/**
 * The whole trip on the phone: yt-dlp fetches the video, ffmpeg merges/converts it, then it's
 * saved and the working files are deleted. Throws `DownloadCancelled`, `EngineError` or `SaveError`.
 */
export async function runDownload(run: RunOptions): Promise<Outcome> {
  const { id, url, options, engine, device, onProgress, signal } = run;

  let meta: Pick<Progress, 'title' | 'thumbnail' | 'uploader'> = {};
  const report = (phase: Phase, fraction: number) =>
    onProgress({ phase, fraction: Math.max(0, Math.min(1, fraction)), ...meta });
  const throwIfCancelled = () => {
    if (signal?.aborted) throw new DownloadCancelled();
  };

  try {
    throwIfCancelled();
    report('preparing', 0);
    const result = await engine.download({
      id,
      url,
      options,
      signal,
      onEvent: (event) => {
        switch (event.type) {
          case 'meta':
            meta = { title: event.title ?? null, thumbnail: event.thumbnail ?? null, uploader: event.uploader ?? null };
            report('downloading', 0);
            break;
          case 'progress':
            report('downloading', event.fraction * FETCH_SHARE);
            break;
          case 'processing':
            report('downloading', PROCESSING_AT);
            break;
        }
      },
    });
    meta = {
      title: result.title ?? meta.title ?? null,
      thumbnail: result.thumbnail ?? meta.thumbnail ?? null,
      uploader: result.uploader ?? meta.uploader ?? null,
    };

    throwIfCancelled();
    report('saving', 0.97);
    const saved = await device.save({ uri: toUri(result.path), mode: options.mode, title: meta.title });
    report('done', 1);
    return { result, ...saved };
  } catch (error) {
    if (signal?.aborted && !(error instanceof DownloadCancelled)) throw new DownloadCancelled();
    throw error;
  } finally {
    await engine.cleanup(id).catch(() => undefined);
  }
}

/** One sentence for the UI, whatever was thrown. */
export function describeError(error: unknown): string {
  if (error instanceof EngineError || error instanceof SaveError) return error.message;
  if (error instanceof DownloadCancelled) return 'Cancelled.';
  return 'Something went wrong. Please try again.';
}
