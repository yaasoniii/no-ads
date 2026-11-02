export type Mode = 'video' | 'audio';
export type JobState = 'queued' | 'extracting' | 'downloading' | 'processing' | 'done' | 'error';

export interface Job {
  id: string;
  status: JobState;
  /** 0..1, server-side progress (download + merge). */
  progress: number;
  mode: Mode;
  title: string | null;
  uploader: string | null;
  thumbnail: string | null;
  extractor: string | null;
  duration: number | null;
  filename: string | null;
  filesize: number | null;
  error: string | null;
}

export interface Health {
  status: string;
  version: string;
  yt_dlp: string;
  auth_required: boolean;
}

export interface ServerConfig {
  baseUrl: string;
  apiKey?: string | null;
}

export type ApiErrorKind =
  | 'network' // couldn't reach the server at all
  | 'timeout'
  | 'auth' // 401
  | 'bad_request' // 400/422: the link itself was refused
  | 'not_found' // 404: job expired
  | 'busy' // 429
  | 'job_failed' // the server tried and the site said no
  | 'server'; // 5xx / unexpected

export class ApiError extends Error {
  constructor(
    message: string,
    readonly kind: ApiErrorKind,
    readonly status?: number,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

export interface ApiClient {
  health(): Promise<Health>;
  createJob(url: string, mode: Mode, signal?: AbortSignal): Promise<Job>;
  getJob(id: string, signal?: AbortSignal): Promise<Job>;
  deleteJob(id: string): Promise<void>;
  fileUrl(id: string): string;
  authHeaders(): Record<string, string>;
}

const REQUEST_TIMEOUT_MS = 20_000;

/** Pull a human sentence out of FastAPI's `{"detail": ...}` (string, or a list for validation errors). */
export function messageFromBody(body: unknown, fallback: string): string {
  const detail = (body as { detail?: unknown } | null)?.detail;
  if (typeof detail === 'string' && detail.trim()) return detail;
  if (Array.isArray(detail)) {
    const first = detail[0] as { msg?: unknown } | undefined;
    if (typeof first?.msg === 'string') return first.msg;
  }
  return fallback;
}

export function createApiClient(config: ServerConfig, fetchImpl: typeof fetch = fetch): ApiClient {
  const base = config.baseUrl.replace(/\/+$/, '');
  const authHeaders = (): Record<string, string> => (config.apiKey ? { 'X-API-Key': config.apiKey } : {});

  async function request<T>(
    path: string,
    init: { method?: string; body?: unknown; signal?: AbortSignal; timeoutMs?: number } = {},
  ): Promise<T | undefined> {
    const controller = new AbortController();
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, init.timeoutMs ?? REQUEST_TIMEOUT_MS);
    const onOuterAbort = () => controller.abort();
    if (init.signal?.aborted) controller.abort();
    init.signal?.addEventListener('abort', onOuterAbort);

    let response: Response;
    try {
      response = await fetchImpl(`${base}${path}`, {
        method: init.method ?? 'GET',
        headers: {
          Accept: 'application/json',
          ...(init.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
          ...authHeaders(),
        },
        body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
        signal: controller.signal,
      });
    } catch (error) {
      if (init.signal?.aborted) throw error; // the caller cancelled; let them handle it
      if (timedOut) {
        throw new ApiError('The server took too long to answer.', 'timeout');
      }
      throw new ApiError(
        `Can't reach the server at ${base}. Check the address in Settings and that your phone can see it.`,
        'network',
      );
    } finally {
      clearTimeout(timer);
      init.signal?.removeEventListener('abort', onOuterAbort);
    }

    if (response.status === 204) return undefined;
    let body: unknown = null;
    try {
      body = await response.json();
    } catch {
      body = null;
    }

    if (response.ok) return body as T;

    switch (response.status) {
      case 401:
        throw new ApiError(
          config.apiKey
            ? 'The server rejected your API key. Check it in Settings.'
            : 'This server needs an API key. Add it in Settings.',
          'auth',
          401,
        );
      case 400:
      case 422:
        throw new ApiError(messageFromBody(body, 'That link was refused.'), 'bad_request', response.status);
      case 404:
        throw new ApiError('That download expired on the server. Try again.', 'not_found', 404);
      case 410:
        throw new ApiError(messageFromBody(body, 'The download failed.'), 'job_failed', 410);
      case 429:
        throw new ApiError(messageFromBody(body, 'The server is busy. Try again shortly.'), 'busy', 429);
      default:
        throw new ApiError(`The server had a problem (${response.status}).`, 'server', response.status);
    }
  }

  return {
    authHeaders,
    fileUrl: (id) => `${base}/api/jobs/${encodeURIComponent(id)}/file`,
    async health() {
      const health = await request<Health>('/health', { timeoutMs: 8_000 });
      if (!health || typeof health.status !== 'string') {
        throw new ApiError("That address answered, but it doesn't look like a No Ads server.", 'server');
      }
      return health;
    },
    async createJob(url, mode, signal) {
      const job = await request<Job>('/api/jobs', { method: 'POST', body: { url, mode }, signal });
      if (!job) throw new ApiError('The server sent an empty reply.', 'server');
      return job;
    },
    async getJob(id, signal) {
      const job = await request<Job>(`/api/jobs/${encodeURIComponent(id)}`, { signal });
      if (!job) throw new ApiError('The server sent an empty reply.', 'server');
      return job;
    },
    async deleteJob(id) {
      await request<void>(`/api/jobs/${encodeURIComponent(id)}`, { method: 'DELETE' });
    },
  };
}
