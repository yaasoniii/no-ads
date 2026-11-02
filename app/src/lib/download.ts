import { ApiClient, ApiError, Job, Mode } from './api';

export type Phase = 'starting' | 'preparing' | 'downloading' | 'saving' | 'done';

export interface Progress {
  phase: Phase;
  /** 0..1 across the whole pipeline: server work, then phone transfer, then saving. */
  fraction: number;
  title?: string | null;
  thumbnail?: string | null;
  uploader?: string | null;
}

export class DownloadCancelled extends Error {
  constructor() {
    super('Cancelled');
    this.name = 'DownloadCancelled';
  }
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

export type SaveDestination = 'gallery' | 'share-sheet';

/** Everything that touches the phone itself. Injected so the pipeline can be tested without a device. */
export interface DeviceOps {
  /** Download `url` into app storage and return the local file URI. `onProgress` gets 0..1. */
  fetchFile(args: {
    url: string;
    headers: Record<string, string>;
    filename: string;
    onProgress: (fraction: number) => void;
    signal?: AbortSignal;
  }): Promise<string>;
  /** Put the file where the user can use it. Video goes to the gallery, audio to the share sheet. */
  save(args: { uri: string; mode: Mode; filename: string }): Promise<SaveDestination>;
  /** Delete a temporary local file. Must not throw. */
  remove(uri: string): Promise<void>;
}

export interface RunOptions {
  url: string;
  mode: Mode;
  client: ApiClient;
  device: DeviceOps;
  onProgress: (progress: Progress) => void;
  signal?: AbortSignal;
  pollIntervalMs?: number;
  /** Give up waiting for the server after this long. */
  maxWaitMs?: number;
  sleep?: (ms: number, signal?: AbortSignal) => Promise<void>;
  now?: () => number;
}

export interface Outcome {
  job: Job;
  destination: SaveDestination;
}

// Share of the progress bar given to each stage.
const SERVER_SHARE = 0.45;
const TRANSFER_SHARE = 0.5; // the remaining 0.05 is saving

const MAX_CONSECUTIVE_POLL_FAILURES = 4;

export const defaultSleep = (ms: number, signal?: AbortSignal): Promise<void> =>
  new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(new DownloadCancelled());
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(new DownloadCancelled());
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });

function extensionFor(job: Job, mode: Mode): string {
  const fromName = job.filename ? /\.([A-Za-z0-9]{1,5})$/.exec(job.filename)?.[1] : undefined;
  return (fromName ?? (mode === 'audio' ? 'mp3' : 'mp4')).toLowerCase();
}

/**
 * The whole trip: ask the server to fetch the video, wait for it, pull the file onto the
 * phone, save it, and clean up both ends. Throws `DownloadCancelled`, `ApiError` or `SaveError`.
 */
export async function runDownload(options: RunOptions): Promise<Outcome> {
  const {
    url,
    mode,
    client,
    device,
    onProgress,
    signal,
    pollIntervalMs = 800,
    maxWaitMs = 10 * 60_000,
    sleep = defaultSleep,
    now = Date.now,
  } = options;

  const throwIfCancelled = () => {
    if (signal?.aborted) throw new DownloadCancelled();
  };
  const report = (phase: Phase, fraction: number, job?: Job) =>
    onProgress({
      phase,
      fraction: Math.max(0, Math.min(1, fraction)),
      title: job?.title,
      thumbnail: job?.thumbnail,
      uploader: job?.uploader,
    });

  let jobId: string | null = null;
  let localUri: string | null = null;

  try {
    throwIfCancelled();
    report('starting', 0);
    let job = await client.createJob(url, mode, signal);
    jobId = job.id;

    // --- 1. wait for the server to fetch (and merge/convert) the media -------------------
    const deadline = now() + maxWaitMs;
    let pollFailures = 0;
    for (;;) {
      throwIfCancelled();
      if (job.status === 'error') {
        throw new ApiError(job.error ?? 'The download failed.', 'job_failed');
      }
      if (job.status === 'done') break;
      report(
        job.status === 'queued' || job.status === 'extracting' ? 'preparing' : 'downloading',
        job.progress * SERVER_SHARE,
        job,
      );
      if (now() > deadline) {
        throw new ApiError('The server is taking too long. Try again in a bit.', 'timeout');
      }
      await sleep(pollIntervalMs, signal);
      try {
        job = await client.getJob(jobId, signal);
        pollFailures = 0;
      } catch (error) {
        throwIfCancelled();
        const transient =
          error instanceof ApiError && ['network', 'timeout', 'server'].includes(error.kind);
        if (!transient || ++pollFailures >= MAX_CONSECUTIVE_POLL_FAILURES) throw error;
      }
    }

    // --- 2. pull the finished file onto the phone ---------------------------------------
    throwIfCancelled();
    report('downloading', SERVER_SHARE, job);
    const filename = `noads-${job.id}.${extensionFor(job, mode)}`;
    try {
      localUri = await device.fetchFile({
        url: client.fileUrl(job.id),
        headers: client.authHeaders(),
        filename,
        signal,
        onProgress: (f) => report('downloading', SERVER_SHARE + f * TRANSFER_SHARE, job),
      });
    } catch (error) {
      throwIfCancelled();
      if (error instanceof ApiError || error instanceof SaveError) throw error;
      throw new ApiError('Lost the connection while copying the file to your phone.', 'network');
    }

    // --- 3. save it ----------------------------------------------------------------------
    throwIfCancelled();
    report('saving', SERVER_SHARE + TRANSFER_SHARE, job);
    const destination = await device.save({ uri: localUri, mode, filename: job.filename ?? filename });
    report('done', 1, job);
    return { job, destination };
  } catch (error) {
    if (signal?.aborted && !(error instanceof DownloadCancelled)) throw new DownloadCancelled();
    throw error;
  } finally {
    // Best-effort cleanup on both ends, whatever happened above.
    if (localUri) await device.remove(localUri).catch(() => undefined);
    if (jobId) await client.deleteJob(jobId).catch(() => undefined);
  }
}

/** One sentence for the UI, whatever was thrown. */
export function describeError(error: unknown): string {
  if (error instanceof ApiError || error instanceof SaveError) return error.message;
  if (error instanceof DownloadCancelled) return 'Cancelled.';
  return 'Something went wrong. Please try again.';
}
