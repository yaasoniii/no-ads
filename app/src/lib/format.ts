import type { Mode } from './engine';
import type { Phase, SaveDestination } from './download';
import { PLATFORM_LABEL, type Platform } from './urls';

export type CardPhase = Phase | 'error';

/**
 * How much of the bar the warm-up gets. Before any bytes arrive (the site is still being asked
 * for the video) the bar fills to here on its own; real progress then fills the rest.
 */
export const WARMUP_SHARE = 0.18;

/** True while the site hasn't answered yet, so the bar is still warming up. */
export const isWarmingUp = (phase: CardPhase) => phase === 'starting' || phase === 'preparing';

/** Where the bar sits for real progress `fraction` (0..1), after the warm-up share. */
export function barFraction(fraction: number): number {
  const f = Math.max(0, Math.min(1, fraction));
  return WARMUP_SHARE + (1 - WARMUP_SHARE) * f;
}

/** The one line of status text shown on a download card. */
export function statusText(args: {
  phase: CardPhase;
  fraction: number;
  platform: Platform;
  mode: Mode;
  destination?: SaveDestination;
  error?: string;
}): string {
  const { phase, fraction, platform, mode, destination, error } = args;
  // The same number the bar shows, so the text and the bar never disagree.
  const pct = `${Math.round(barFraction(fraction) * 100)}%`;
  switch (phase) {
    case 'starting':
      return 'Starting…';
    case 'preparing':
      return `Fetching from ${PLATFORM_LABEL[platform]}…`;
    case 'downloading':
      return `Downloading · ${pct}`;
    case 'saving':
      return mode === 'audio' ? 'Saving to Downloads…' : 'Saving to your gallery…';
    case 'done':
      if (destination === 'downloads') return 'Saved to Downloads';
      return destination === 'share-sheet' ? 'Audio ready' : 'Saved to your gallery';
    case 'error':
      return error ?? 'Something went wrong.';
  }
}

/** "just now", "5 min ago", "3 h ago", "2 d ago", then a date. */
export function timeAgo(timestamp: number, now: number = Date.now()): string {
  const seconds = Math.max(0, Math.round((now - timestamp) / 1000));
  if (seconds < 45) return 'just now';
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  const days = Math.round(hours / 24);
  if (days < 7) return `${days} d ago`;
  return new Date(timestamp).toLocaleDateString();
}

/** 12.5 -> "0:13", 3725 -> "1:02:05" */
export function formatDuration(seconds: number | null | undefined): string {
  if (seconds == null || !Number.isFinite(seconds) || seconds < 0) return '';
  const total = Math.round(seconds);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`;
}
