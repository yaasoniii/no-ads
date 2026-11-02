import { ActiveDownload, downloadsReducer, isBusy } from './downloadsReducer';

const dl = (over: Partial<ActiveDownload> = {}): ActiveDownload => ({
  id: 'a', url: 'https://vm.tiktok.com/x', mode: 'video', platform: 'tiktok', phase: 'starting', fraction: 0, ...over,
});

describe('downloadsReducer', () => {
  it('adds newest first and replaces a duplicate id', () => {
    let s = downloadsReducer([], { type: 'add', download: dl({ id: 'a' }) });
    s = downloadsReducer(s, { type: 'add', download: dl({ id: 'b' }) });
    expect(s.map((d) => d.id)).toEqual(['b', 'a']);
    s = downloadsReducer(s, { type: 'add', download: dl({ id: 'a', url: 'https://retry' }) });
    expect(s.map((d) => d.id)).toEqual(['a', 'b']);
    expect(s[0]!.url).toBe('https://retry');
  });

  it('applies progress, keeps metadata once known, and never goes backwards', () => {
    let s = [dl()];
    s = downloadsReducer(s, { type: 'progress', id: 'a', progress: { phase: 'downloading', fraction: 0.4, title: 'Cat', thumbnail: 't.jpg' } });
    expect(s[0]).toMatchObject({ phase: 'downloading', fraction: 0.4, title: 'Cat', thumbnail: 't.jpg' });
    s = downloadsReducer(s, { type: 'progress', id: 'a', progress: { phase: 'downloading', fraction: 0.2 } });
    expect(s[0]).toMatchObject({ fraction: 0.4, title: 'Cat', thumbnail: 't.jpg' });
  });

  it('ignores progress for unknown ids and for finished/failed downloads', () => {
    const s = [dl({ id: 'a', phase: 'done', fraction: 1 }), dl({ id: 'b', phase: 'error', error: 'x' })];
    const next = downloadsReducer(s, { type: 'progress', id: 'a', progress: { phase: 'downloading', fraction: 0.1 } });
    expect(next).toEqual(s);
    expect(downloadsReducer(s, { type: 'progress', id: 'zzz', progress: { phase: 'saving', fraction: 0.9 } })).toEqual(s);
  });

  it('finish marks done at 100% with destination; fail records the error', () => {
    let s = downloadsReducer([dl()], { type: 'finished', id: 'a', destination: 'gallery' });
    expect(s[0]).toMatchObject({ phase: 'done', fraction: 1, destination: 'gallery' });
    s = downloadsReducer([dl({ fraction: 0.5 })], { type: 'failed', id: 'a', error: 'Private video.' });
    expect(s[0]).toMatchObject({ phase: 'error', error: 'Private video.', fraction: 0.5 });
  });

  it('removes', () => {
    expect(downloadsReducer([dl(), dl({ id: 'b' })], { type: 'remove', id: 'a' }).map((d) => d.id)).toEqual(['b']);
  });

  it('isBusy', () => {
    expect(isBusy(dl({ phase: 'downloading' }))).toBe(true);
    expect(isBusy(dl({ phase: 'done' }))).toBe(false);
    expect(isBusy(dl({ phase: 'error' }))).toBe(false);
  });
});
