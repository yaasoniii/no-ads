import { DeviceOps, DownloadCancelled, Progress, SaveError, describeError, runDownload } from '../download';
import { Engine, EngineError, EngineEvent, EngineResult } from '../engine';

type WithoutId<T> = T extends unknown ? Omit<T, 'id'> : never;

function makeEngine(
  events: WithoutId<EngineEvent>[] = [],
  outcome: EngineResult | Error = { path: '/data/cache/noads/a/v.mp4', size: 10, title: 'Clip' },
) {
  const engine = {
    download: jest.fn(async ({ id, onEvent }: Parameters<Engine['download']>[0]) => {
      for (const e of events) onEvent({ id, ...e } as EngineEvent);
      if (outcome instanceof Error) throw outcome;
      return outcome;
    }),
    cleanup: jest.fn(async () => undefined),
  } satisfies Engine;
  return engine;
}

function makeDevice(over: Partial<DeviceOps> = {}) {
  return {
    save: jest.fn(async () => ({ destination: 'gallery' as const, fileUri: 'content://media/external/video/media/7' })),
    ...over,
  } as jest.Mocked<DeviceOps>;
}

async function run(engine: Engine, device: DeviceOps, signal?: AbortSignal) {
  const updates: Progress[] = [];
  const promise = runDownload({
    id: 'a',
    url: 'https://vm.tiktok.com/x',
    options: { mode: 'video', quality: 'best' },
    engine,
    device,
    signal,
    onProgress: (p) => updates.push(p),
  });
  return { promise, updates };
}

describe('runDownload', () => {
  it('downloads, saves to the gallery, and cleans up', async () => {
    const engine = makeEngine([
      { type: 'meta', title: 'Clip', thumbnail: 'https://t/x.jpg' },
      { type: 'progress', fraction: 0.5 },
      { type: 'progress', fraction: 1 },
      { type: 'processing' },
    ]);
    const device = makeDevice();
    const { promise, updates } = await run(engine, device);
    const outcome = await promise;

    expect(outcome.destination).toBe('gallery');
    expect(outcome.fileUri).toBe('content://media/external/video/media/7');
    expect(device.save).toHaveBeenCalledWith(expect.objectContaining({ uri: 'file:///data/cache/noads/a/v.mp4', mode: 'video' }));
    expect(engine.cleanup).toHaveBeenCalledWith('a');
    expect(updates.at(-1)).toMatchObject({ phase: 'done', fraction: 1, title: 'Clip', thumbnail: 'https://t/x.jpg' });
    const fractions = updates.map((u) => u.fraction);
    expect([...fractions].sort((x, y) => x - y)).toEqual(fractions); // never goes backwards
  });

  it('passes engine failures through and still cleans up', async () => {
    const engine = makeEngine([], new EngineError('That video is unavailable.', 'failed'));
    const device = makeDevice();
    const { promise } = await run(engine, device);
    await expect(promise).rejects.toThrow('That video is unavailable.');
    expect(device.save).not.toHaveBeenCalled();
    expect(engine.cleanup).toHaveBeenCalledWith('a');
  });

  it('reports a save failure', async () => {
    const device = makeDevice({ save: jest.fn(async () => Promise.reject(new SaveError('No permission', 'permission'))) });
    const engine = makeEngine();
    const { promise } = await run(engine, device);
    await expect(promise).rejects.toBeInstanceOf(SaveError);
    expect(engine.cleanup).toHaveBeenCalled();
  });

  it('turns any error after cancelling into DownloadCancelled', async () => {
    const controller = new AbortController();
    const engine = makeEngine([], new Error('process killed'));
    engine.download.mockImplementationOnce(async () => {
      controller.abort();
      throw new Error('process killed');
    });
    const { promise } = await run(engine, makeDevice(), controller.signal);
    await expect(promise).rejects.toBeInstanceOf(DownloadCancelled);
  });

  it('does nothing when already cancelled', async () => {
    const controller = new AbortController();
    controller.abort();
    const engine = makeEngine();
    const { promise } = await run(engine, makeDevice(), controller.signal);
    await expect(promise).rejects.toBeInstanceOf(DownloadCancelled);
    expect(engine.download).not.toHaveBeenCalled();
  });
});

describe('describeError', () => {
  it('uses the message of errors meant for people', () => {
    expect(describeError(new EngineError('Nope.', 'failed'))).toBe('Nope.');
    expect(describeError(new SaveError('No room.', 'failed'))).toBe('No room.');
    expect(describeError(new DownloadCancelled())).toBe('Cancelled.');
    expect(describeError(new TypeError('x is undefined'))).toBe('Something went wrong. Please try again.');
  });
});
