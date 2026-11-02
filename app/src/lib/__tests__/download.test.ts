import { ApiClient, ApiError, Job } from '../api';
import {
  DeviceOps,
  DownloadCancelled,
  Progress,
  SaveError,
  describeError,
  runDownload,
} from '../download';

const job = (over: Partial<Job> = {}): Job => ({
  id: 'job1', status: 'queued', progress: 0, mode: 'video', title: null, uploader: null,
  thumbnail: null, extractor: null, duration: null, filename: null, filesize: null, error: null,
  ...over,
});

function makeClient(sequence: (Job | Error)[], created: Job = job()) {
  const queue = [...sequence];
  const client = {
    createJob: jest.fn(async () => created),
    getJob: jest.fn(async () => {
      const next = queue.shift();
      if (!next) throw new Error('test ran out of job states');
      if (next instanceof Error) throw next;
      return next;
    }),
    deleteJob: jest.fn(async () => undefined),
    fileUrl: (id: string) => `http://srv/api/jobs/${id}/file`,
    authHeaders: () => ({ 'X-API-Key': 'k' }),
    health: jest.fn(),
  } satisfies ApiClient;
  return client;
}

function makeDevice(over: Partial<DeviceOps> = {}) {
  const device = {
    fetchFile: jest.fn(async ({ onProgress }) => {
      onProgress(0.5);
      onProgress(1);
      return 'file:///cache/noads-job1.mp4';
    }),
    save: jest.fn(async () => 'gallery' as const),
    remove: jest.fn(async () => undefined),
    ...over,
  } as unknown as jest.Mocked<DeviceOps>;
  return device;
}

const fast = { sleep: async () => undefined, pollIntervalMs: 0 };

async function run(client: ApiClient, device: DeviceOps, extra: Partial<Parameters<typeof runDownload>[0]> = {}) {
  const updates: Progress[] = [];
  const promise = runDownload({
    url: 'https://vm.tiktok.com/x', mode: 'video', client, device,
    onProgress: (p) => updates.push(p), ...fast, ...extra,
  });
  return { promise, updates };
}

describe('happy path', () => {
  it('creates, polls, transfers, saves, and cleans up both ends', async () => {
    const done = job({ status: 'done', progress: 1, title: 'Funny cat', filename: 'Funny cat.mp4' });
    const client = makeClient([
      job({ status: 'extracting' }),
      job({ status: 'downloading', progress: 0.5, title: 'Funny cat', thumbnail: 'http://t/x.jpg' }),
      done,
    ]);
    const device = makeDevice();
    const { promise, updates } = await run(client, device);
    const outcome = await promise;

    expect(outcome).toEqual({ job: done, destination: 'gallery' });
    expect(client.createJob).toHaveBeenCalledWith('https://vm.tiktok.com/x', 'video', undefined);
    expect(device.fetchFile).toHaveBeenCalledWith(
      expect.objectContaining({
        url: 'http://srv/api/jobs/job1/file',
        headers: { 'X-API-Key': 'k' },
        filename: 'noads-job1.mp4',
      }),
    );
    expect(device.save).toHaveBeenCalledWith({
      uri: 'file:///cache/noads-job1.mp4', mode: 'video', filename: 'Funny cat.mp4',
    });
    expect(device.remove).toHaveBeenCalledWith('file:///cache/noads-job1.mp4');
    expect(client.deleteJob).toHaveBeenCalledWith('job1');

    const phases = updates.map((u) => u.phase);
    expect(phases[0]).toBe('starting');
    expect(phases).toContain('preparing');
    expect(phases).toContain('downloading');
    expect(phases.at(-2)).toBe('saving');
    expect(phases.at(-1)).toBe('done');
    // progress never goes backwards and ends at 100%
    const fractions = updates.map((u) => u.fraction);
    expect(fractions).toEqual([...fractions].sort((a, b) => a - b));
    expect(fractions.at(-1)).toBe(1);
    // metadata is surfaced as soon as the server knows it
    expect(updates.find((u) => u.title === 'Funny cat')?.thumbnail).toBe('http://t/x.jpg');
  });

  it('uses the audio extension for audio downloads', async () => {
    const client = makeClient([job({ status: 'done', progress: 1, mode: 'audio', filename: 'Song.mp3' })], job({ mode: 'audio' }));
    const device = makeDevice({ save: jest.fn(async () => 'share-sheet' as const) });
    const { promise } = await run(client, device, { mode: 'audio' });
    const outcome = await promise;
    expect(outcome.destination).toBe('share-sheet');
    expect(device.fetchFile).toHaveBeenCalledWith(expect.objectContaining({ filename: 'noads-job1.mp3' }));
  });

  it('skips polling entirely if the first reply is already done', async () => {
    const client = makeClient([], job({ status: 'done', progress: 1, filename: 'a.mp4' }));
    const { promise } = await run(client, makeDevice());
    await promise;
    expect(client.getJob).not.toHaveBeenCalled();
  });
});

describe('failures', () => {
  it('surfaces the server-reported reason and still cleans up', async () => {
    const client = makeClient([job({ status: 'error', error: 'This post needs a logged-in session.' })]);
    const device = makeDevice();
    const { promise } = await run(client, device);
    await expect(promise).rejects.toMatchObject({ kind: 'job_failed', message: 'This post needs a logged-in session.' });
    expect(device.fetchFile).not.toHaveBeenCalled();
    expect(client.deleteJob).toHaveBeenCalledWith('job1');
  });

  it('does not create a job when the server refuses the link', async () => {
    const client = makeClient([]);
    client.createJob.mockRejectedValue(new ApiError('Links to private or local addresses are not allowed.', 'bad_request', 400));
    const device = makeDevice();
    const { promise } = await run(client, device);
    await expect(promise).rejects.toMatchObject({ kind: 'bad_request' });
    expect(client.deleteJob).not.toHaveBeenCalled(); // nothing to clean up
  });

  it('survives a couple of network blips while polling', async () => {
    const blip = new ApiError('offline', 'network');
    const client = makeClient([blip, blip, job({ status: 'done', progress: 1, filename: 'a.mp4' })]);
    const { promise } = await run(client, makeDevice());
    await expect(promise).resolves.toBeTruthy();
  });

  it('gives up after repeated polling failures', async () => {
    const blip = new ApiError('offline', 'network');
    const client = makeClient([blip, blip, blip, blip, blip]);
    const device = makeDevice();
    const { promise } = await run(client, device);
    await expect(promise).rejects.toMatchObject({ kind: 'network' });
    expect(client.deleteJob).toHaveBeenCalled();
  });

  it('does not retry fatal polling errors (expired job, bad key)', async () => {
    for (const error of [new ApiError('gone', 'not_found', 404), new ApiError('key', 'auth', 401)]) {
      const client = makeClient([error, job({ status: 'done', filename: 'a.mp4' })]);
      const { promise } = await run(client, makeDevice());
      await expect(promise).rejects.toBe(error);
      expect(client.getJob).toHaveBeenCalledTimes(1);
    }
  });

  it('times out if the server never finishes', async () => {
    let t = 0;
    const client = makeClient(Array.from({ length: 50 }, () => job({ status: 'downloading', progress: 0.1 })));
    const { promise } = await run(client, makeDevice(), { now: () => (t += 60_000), maxWaitMs: 5 * 60_000 });
    await expect(promise).rejects.toMatchObject({ kind: 'timeout' });
  });

  it('turns a failed file transfer into a friendly network error and cleans up', async () => {
    const client = makeClient([job({ status: 'done', progress: 1, filename: 'a.mp4' })]);
    const device = makeDevice({ fetchFile: jest.fn(async () => { throw new Error('java.net.SocketException: boom'); }) });
    const { promise } = await run(client, device);
    const error = await promise.catch((e) => e);
    expect(error).toMatchObject({ kind: 'network' });
    expect(error.message).not.toMatch(/SocketException/);
    expect(device.save).not.toHaveBeenCalled();
    expect(client.deleteJob).toHaveBeenCalledWith('job1');
  });

  it('keeps the permission error and removes the temp file when saving is denied', async () => {
    const client = makeClient([job({ status: 'done', progress: 1, filename: 'a.mp4' })]);
    const denied = new SaveError('Allow photos access.', 'permission');
    const device = makeDevice({ save: jest.fn(async () => { throw denied; }) });
    const { promise } = await run(client, device);
    await expect(promise).rejects.toBe(denied);
    expect(device.remove).toHaveBeenCalledWith('file:///cache/noads-job1.mp4');
    expect(client.deleteJob).toHaveBeenCalledWith('job1');
  });

  it('cleanup failures never mask the real result', async () => {
    const client = makeClient([job({ status: 'done', progress: 1, filename: 'a.mp4' })]);
    client.deleteJob.mockRejectedValue(new Error('server gone'));
    const device = makeDevice({ remove: jest.fn(async () => { throw new Error('disk'); }) });
    const { promise } = await run(client, device);
    await expect(promise).resolves.toMatchObject({ destination: 'gallery' });
  });
});

describe('cancellation', () => {
  it('cancel during polling stops, deletes the server job, and throws DownloadCancelled', async () => {
    const controller = new AbortController();
    const client = makeClient(Array.from({ length: 10 }, () => job({ status: 'downloading', progress: 0.2 })));
    const device = makeDevice();
    const { promise } = await run(client, device, {
      signal: controller.signal,
      sleep: async () => { controller.abort(); },
    });
    await expect(promise).rejects.toBeInstanceOf(DownloadCancelled);
    expect(device.fetchFile).not.toHaveBeenCalled();
    expect(client.deleteJob).toHaveBeenCalledWith('job1');
  });

  it('cancel during the file transfer cleans up the partial file', async () => {
    const controller = new AbortController();
    const client = makeClient([job({ status: 'done', progress: 1, filename: 'a.mp4' })]);
    const device = makeDevice({
      fetchFile: jest.fn(async () => { controller.abort(); throw new Error('aborted'); }),
    });
    const { promise } = await run(client, device, { signal: controller.signal });
    await expect(promise).rejects.toBeInstanceOf(DownloadCancelled);
    expect(device.save).not.toHaveBeenCalled();
    expect(client.deleteJob).toHaveBeenCalledWith('job1');
  });

  it('an already-cancelled signal does nothing at all', async () => {
    const controller = new AbortController();
    controller.abort();
    const client = makeClient([]);
    const { promise } = await run(client, makeDevice(), { signal: controller.signal });
    await expect(promise).rejects.toBeInstanceOf(DownloadCancelled);
    expect(client.createJob).not.toHaveBeenCalled();
  });
});

describe('describeError', () => {
  it('uses our own messages and hides everything else', () => {
    expect(describeError(new ApiError('nope', 'server'))).toBe('nope');
    expect(describeError(new SaveError('no perm', 'permission'))).toBe('no perm');
    expect(describeError(new DownloadCancelled())).toBe('Cancelled.');
    expect(describeError(new Error('java.lang.NullPointerException at x.y'))).toBe(
      'Something went wrong. Please try again.',
    );
    expect(describeError('weird')).toBe('Something went wrong. Please try again.');
  });
});
