import { WARMUP_SHARE, barFraction, formatDuration, isWarmingUp, statusText, timeAgo } from '../format';

describe('statusText', () => {
  const base = { fraction: 0, platform: 'tiktok' as const, mode: 'video' as const };
  it('describes each phase', () => {
    expect(statusText({ ...base, phase: 'starting' })).toBe('Starting…');
    expect(statusText({ ...base, phase: 'preparing' })).toBe('Fetching from TikTok…');
    expect(statusText({ ...base, phase: 'preparing', platform: 'instagram' })).toBe('Fetching from Instagram…');
    expect(statusText({ ...base, phase: 'downloading', fraction: 0.456 })).toBe('Downloading · 55%');
    expect(statusText({ ...base, phase: 'saving' })).toBe('Saving to your gallery…');
    expect(statusText({ ...base, phase: 'saving', mode: 'audio' })).toBe('Saving to Downloads…');
    expect(statusText({ ...base, phase: 'done', destination: 'gallery' })).toBe('Saved to your gallery');
    expect(statusText({ ...base, phase: 'done', destination: 'share-sheet', mode: 'audio' })).toBe('Audio ready');
    expect(statusText({ ...base, phase: 'done', destination: 'downloads', mode: 'audio' })).toBe('Saved to Downloads');
    expect(statusText({ ...base, phase: 'error', error: 'Private video.' })).toBe('Private video.');
    expect(statusText({ ...base, phase: 'error' })).toBe('Something went wrong.');
  });
  it('clamps silly fractions', () => {
    expect(statusText({ ...base, phase: 'downloading', fraction: 7 })).toBe('Downloading · 100%');
    expect(statusText({ ...base, phase: 'downloading', fraction: -1 })).toBe('Downloading · 18%');
  });
});

describe('barFraction', () => {
  it('starts where the warm-up ends and fills the rest with real progress', () => {
    expect(barFraction(0)).toBe(WARMUP_SHARE);
    expect(barFraction(1)).toBe(1);
    expect(barFraction(0.5)).toBeCloseTo(WARMUP_SHARE + (1 - WARMUP_SHARE) / 2);
    expect(barFraction(-1)).toBe(WARMUP_SHARE);
    expect(barFraction(2)).toBe(1);
  });

  it('warms up only before the site answers', () => {
    expect(isWarmingUp('starting')).toBe(true);
    expect(isWarmingUp('preparing')).toBe(true);
    expect(isWarmingUp('downloading')).toBe(false);
    expect(isWarmingUp('done')).toBe(false);
  });
});

describe('timeAgo', () => {
  const now = new Date('2026-11-02T12:00:00Z').getTime();
  it.each([
    [0, 'just now'], [30, 'just now'], [60, '1 min ago'], [59 * 60, '59 min ago'],
    [3600, '1 h ago'], [5 * 3600, '5 h ago'], [86400, '1 d ago'], [3 * 86400, '3 d ago'],
  ])('%i seconds ago -> %s', (secondsAgo, expected) => {
    expect(timeAgo(now - secondsAgo * 1000, now)).toBe(expected);
  });
  it('falls back to a date after a week and tolerates clock skew', () => {
    expect(timeAgo(now - 30 * 86400 * 1000, now)).toMatch(/\d/);
    expect(timeAgo(now + 5000, now)).toBe('just now');
  });
});

describe('formatDuration', () => {
  it.each([
    [12.5, '0:13'], [59, '0:59'], [60, '1:00'], [125, '2:05'], [3725, '1:02:05'],
    [null, ''], [undefined, ''], [-3, ''], [NaN, ''],
  ])('%p -> %p', (input, expected) => {
    expect(formatDuration(input as number | null | undefined)).toBe(expected);
  });
});
