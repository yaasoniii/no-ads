import type { Mode } from '@/lib/engine';
import type { CardPhase, } from '@/lib/format';
import type { Progress, SaveDestination } from '@/lib/download';
import type { Platform } from '@/lib/urls';

export interface ActiveDownload {
  id: string;
  url: string;
  mode: Mode;
  platform: Platform;
  phase: CardPhase;
  fraction: number;
  title?: string | null;
  thumbnail?: string | null;
  uploader?: string | null;
  destination?: SaveDestination;
  /** Where the finished file was saved, for opening it. */
  fileUri?: string | null;
  error?: string;
}

export type DownloadAction =
  | { type: 'add'; download: ActiveDownload }
  | { type: 'progress'; id: string; progress: Progress }
  | { type: 'finished'; id: string; destination: SaveDestination; fileUri?: string | null }
  | { type: 'failed'; id: string; error: string }
  | { type: 'remove'; id: string };

export function downloadsReducer(state: ActiveDownload[], action: DownloadAction): ActiveDownload[] {
  switch (action.type) {
    case 'add':
      // Newest first. Re-adding the same id replaces it (used by retry).
      return [action.download, ...state.filter((d) => d.id !== action.download.id)];
    case 'progress':
      return state.map((d) =>
        d.id !== action.id || d.phase === 'error' || d.phase === 'done'
          ? d
          : {
              ...d,
              phase: action.progress.phase,
              // never let the bar jump backwards
              fraction: Math.max(d.fraction, action.progress.fraction),
              title: action.progress.title ?? d.title,
              thumbnail: action.progress.thumbnail ?? d.thumbnail,
              uploader: action.progress.uploader ?? d.uploader,
            },
      );
    case 'finished':
      return state.map((d) =>
        d.id === action.id ? { ...d, phase: 'done', fraction: 1, destination: action.destination, fileUri: action.fileUri ?? null, error: undefined } : d,
      );
    case 'failed':
      return state.map((d) => (d.id === action.id ? { ...d, phase: 'error', error: action.error } : d));
    case 'remove':
      return state.filter((d) => d.id !== action.id);
  }
}

/** True while a download is still working (not finished, not failed). */
export const isBusy = (d: ActiveDownload) => d.phase !== 'done' && d.phase !== 'error';
