import { ApiError, createApiClient, messageFromBody } from '../api';

type FetchMock = jest.MockedFunction<typeof fetch>;

function reply(status: number, body?: unknown): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => {
      if (body === undefined) throw new Error('no body');
      return body;
    },
  } as unknown as Response;
}

const JOB = {
  id: 'abc', status: 'queued', progress: 0, mode: 'video', title: null, uploader: null, thumbnail: null,
  extractor: null, duration: null, filename: null, filesize: null, error: null,
};

function setup(apiKey?: string) {
  const fetchMock: FetchMock = jest.fn();
  const client = createApiClient({ baseUrl: 'http://192.168.1.5:8000/', apiKey }, fetchMock);
  return { fetchMock, client };
}

describe('requests', () => {
  it('posts the job with JSON body, trims the base URL, and sends the API key', async () => {
    const { fetchMock, client } = setup('k3y');
    fetchMock.mockResolvedValue(reply(202, JOB));
    const job = await client.createJob('https://vm.tiktok.com/x', 'audio');
    expect(job.id).toBe('abc');
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe('http://192.168.1.5:8000/api/jobs');
    expect(init?.method).toBe('POST');
    expect(JSON.parse(init?.body as string)).toEqual({ url: 'https://vm.tiktok.com/x', mode: 'audio' });
    expect(init?.headers).toMatchObject({ 'X-API-Key': 'k3y', 'Content-Type': 'application/json' });
  });

  it('omits the key header when none is configured', async () => {
    const { fetchMock, client } = setup();
    fetchMock.mockResolvedValue(reply(200, JOB));
    await client.getJob('abc');
    expect(fetchMock.mock.calls[0]![1]?.headers).not.toHaveProperty('X-API-Key');
    expect(client.authHeaders()).toEqual({});
  });

  it('url-encodes job ids and exposes the file url', () => {
    const { client } = setup('k');
    expect(client.fileUrl('a/b c')).toBe('http://192.168.1.5:8000/api/jobs/a%2Fb%20c/file');
    expect(client.authHeaders()).toEqual({ 'X-API-Key': 'k' });
  });

  it('delete resolves on 204', async () => {
    const { fetchMock, client } = setup();
    fetchMock.mockResolvedValue(reply(204));
    await expect(client.deleteJob('abc')).resolves.toBeUndefined();
    expect(fetchMock.mock.calls[0]![1]?.method).toBe('DELETE');
  });

  it('health parses the server banner and rejects things that are not a No Ads server', async () => {
    const { fetchMock, client } = setup();
    fetchMock.mockResolvedValueOnce(reply(200, { status: 'ok', version: '0.1.0', yt_dlp: '2026.10.26', auth_required: true }));
    await expect(client.health()).resolves.toMatchObject({ auth_required: true, yt_dlp: '2026.10.26' });
    fetchMock.mockResolvedValueOnce(reply(200, { hello: 'world' }));
    await expect(client.health()).rejects.toMatchObject({ kind: 'server' });
    fetchMock.mockResolvedValueOnce(reply(200)); // not JSON (e.g. some router's web page)
    await expect(client.health()).rejects.toMatchObject({ kind: 'server' });
  });
});

describe('error mapping', () => {
  const cases: [number, unknown, string, RegExp][] = [
    [401, { detail: 'x' }, 'auth', /needs an API key/i],
    [400, { detail: 'Links to private or local addresses are not allowed.' }, 'bad_request', /private or local/],
    [422, { detail: [{ msg: 'Field required' }] }, 'bad_request', /Field required/],
    [404, { detail: 'gone' }, 'not_found', /expired/],
    [410, { detail: 'Private video.' }, 'job_failed', /Private video\./],
    [429, { detail: 'The server is busy.' }, 'busy', /busy/],
    [500, null, 'server', /problem \(500\)/],
    [502, undefined, 'server', /problem \(502\)/],
  ];
  it.each(cases)('HTTP %i -> %s', async (status, body, kind, message) => {
    const { fetchMock, client } = setup();
    fetchMock.mockResolvedValue(reply(status, body));
    const error = await client.getJob('abc').catch((e) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect(error.kind).toBe(kind);
    expect(error.message).toMatch(message);
  });

  it('says the key was rejected when one was sent', async () => {
    const { fetchMock, client } = setup('wrong');
    fetchMock.mockResolvedValue(reply(401, { detail: 'x' }));
    await expect(client.getJob('abc')).rejects.toThrow(/rejected your API key/);
  });

  it('maps a failed fetch to a friendly network error naming the address', async () => {
    const { fetchMock, client } = setup();
    fetchMock.mockRejectedValue(new TypeError('Network request failed'));
    const error = await client.getJob('abc').catch((e) => e);
    expect(error).toMatchObject({ kind: 'network' });
    expect(error.message).toContain('http://192.168.1.5:8000');
  });

  it('times out slow servers', async () => {
    jest.useFakeTimers();
    try {
      const { fetchMock, client } = setup();
      fetchMock.mockImplementation(
        (_u, init) =>
          new Promise((_resolve, reject) => {
            init?.signal?.addEventListener('abort', () => reject(new Error('aborted')));
          }),
      );
      const pending = client.getJob('abc').catch((e) => e);
      await jest.advanceTimersByTimeAsync(21_000);
      expect(await pending).toMatchObject({ kind: 'timeout' });
    } finally {
      jest.useRealTimers();
    }
  });

  it('rethrows (not remaps) when the caller aborts', async () => {
    const { fetchMock, client } = setup();
    fetchMock.mockImplementation(
      (_u, init) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => reject(new Error('aborted by caller')));
        }),
    );
    const controller = new AbortController();
    const pending = client.getJob('abc', controller.signal).catch((e) => e);
    controller.abort();
    const error = await pending;
    expect(error).not.toBeInstanceOf(ApiError);
    expect(error.message).toBe('aborted by caller');
  });
});

describe('messageFromBody', () => {
  it('prefers string detail, then first validation msg, then fallback', () => {
    expect(messageFromBody({ detail: 'nope' }, 'fb')).toBe('nope');
    expect(messageFromBody({ detail: [{ msg: 'bad' }] }, 'fb')).toBe('bad');
    expect(messageFromBody({ detail: '  ' }, 'fb')).toBe('fb');
    expect(messageFromBody(null, 'fb')).toBe('fb');
    expect(messageFromBody({ detail: [] }, 'fb')).toBe('fb');
  });
});
