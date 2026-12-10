export const USER_AGENT = 'TailCVJobsCrawler/1.0 (+https://tailcvtrackjobs.github.io)';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export type FetchOpts = {
  headers?: Record<string, string>;
  timeoutMs?: number;
  retries?: number;
  /** Minimum gap between two requests to the same host. */
  hostGapMs?: number;
};

const nextSlot = new Map<string, number>();

/** Wait for this host's next free slot, so requests to one host are spaced out. */
async function hostTurn(host: string, gap: number) {
  const now = Date.now();
  const at = Math.max(now, nextSlot.get(host) ?? 0);
  nextSlot.set(host, at + gap);
  if (at > now) await sleep(at - now);
}

export class HttpError extends Error {
  constructor(public status: number, url: string) {
    super(`HTTP ${status} for ${url}`);
  }
}

/**
 * GET JSON politely: our User-Agent, a per-host gap, a timeout, and retries with exponential
 * backoff on network errors, 429 and 5xx (honouring Retry-After). 404 and other 4xx fail at once.
 */
export async function getJson<T = unknown>(url: string, opts: FetchOpts = {}): Promise<T> {
  const { timeoutMs = 20_000, retries = 3, hostGapMs = 150 } = opts;
  const host = new URL(url).host;
  let lastErr: unknown;
  for (let attempt = 0; attempt <= retries; attempt++) {
    await hostTurn(host, hostGapMs);
    try {
      const res = await fetch(url, {
        headers: { 'User-Agent': USER_AGENT, Accept: 'application/json', ...opts.headers },
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (res.ok) return (await res.json()) as T;
      lastErr = new HttpError(res.status, url);
      if (res.status !== 429 && res.status < 500) throw lastErr;
      const ra = Number(res.headers.get('retry-after'));
      if (attempt < retries) await sleep(Number.isFinite(ra) && ra > 0 ? Math.min(ra, 60) * 1000 : backoff(attempt));
    } catch (e) {
      if (e instanceof HttpError && e.status !== 429 && e.status < 500) throw e;
      lastErr = e;
      if (attempt < retries) await sleep(backoff(attempt));
    }
  }
  throw lastErr;
}

const backoff = (attempt: number) => 1000 * 2 ** attempt + Math.random() * 500;

/** Map over items with at most `limit` running at once; results keep input order. */
export async function mapPool<T, R>(items: T[], limit: number, fn: (item: T, i: number) => Promise<R>): Promise<R[]> {
  const out = new Array<R>(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i], i);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return out;
}
