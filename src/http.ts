import type { Fetcher } from './types.js';
export class HttpClient {
  origin: URL;
  authorization: string;
  fetcher: Fetcher;
  constructor(origin: string, authorization: string, fetcher: Fetcher = fetch) {
    this.origin = new URL(origin);
    if (this.origin.protocol !== 'https:') throw new Error('HTTPS required');
    this.authorization = authorization;
    this.fetcher = fetcher;
  }
  async request<T = unknown>(
    route: string,
    { method = 'GET', body }: { method?: string; body?: unknown } = {},
  ): Promise<T> {
    const url = new URL(route, this.origin);
    if (url.origin !== this.origin.origin)
      throw new Error('Cross-origin API request refused');
    for (let attempt = 0; attempt < 3; attempt++) {
      let response;
      try {
        response = await this.fetcher(url, {
          method,
          redirect: 'error',
          signal: AbortSignal.timeout(30000),
          headers: {
            Accept: 'application/json',
            'Content-Type': 'application/json',
            Authorization: this.authorization,
          },
          body: body === undefined ? undefined : JSON.stringify(body),
        });
      } catch {
        throw new Error(
          `${method} ${url.pathname} transport failure${method === 'GET' ? '' : '; writes may have an uncertain outcome'}`,
        );
      }
      if (
        method === 'GET' &&
        [429, 502, 503, 504].includes(response.status) &&
        attempt < 2
      ) {
        const secs = Math.min(
          5,
          Math.max(
            1,
            Number(response.headers.get('retry-after')) || attempt + 1,
          ),
        );
        await new Promise((r) => setTimeout(r, secs * 1000));
        continue;
      }
      if (!response.ok)
        throw new Error(
          `${method} ${url.pathname} HTTP ${response.status}; response body withheld to avoid leaking data`,
        );
      if (response.status === 204) return null as T;
      return response.json() as Promise<T>;
    }
    throw new Error('Request attempts exhausted');
  }
}
export const basic = (user: string, key: string) =>
  'Basic ' + Buffer.from(`${user}:${key}`).toString('base64');
