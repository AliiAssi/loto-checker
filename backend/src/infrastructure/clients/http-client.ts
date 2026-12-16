export interface HttpResponseText {
  status: number;
  body: string;
}

export interface IHttpClient {
  getText(url: string): Promise<HttpResponseText>;
}

export class HttpError extends Error {
  constructor(
    readonly url: string,
    readonly status: number | null,
    message: string,
  ) {
    super(message);
    this.name = 'HttpError';
  }
}

/**
 * A plain desktop browser User-Agent: both results sites allow crawling (robots.txt) and serve
 * plain HTML. It must be a DESKTOP one: with a mobile User-Agent, lebanon-lotto.com redirects
 * /zeed/index.php to a mobile page (/m/...) with a different layout than the parsers expect.
 */
export const BROWSER_USER_AGENT =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';

/** GET with a timeout. Non-2xx answers become HttpError; the caller decides what a 200 means. */
export class FetchHttpClient implements IHttpClient {
  constructor(
    private readonly timeoutMs: number,
    private readonly fetchImpl: typeof fetch = (input, init) => fetch(input, init),
  ) {}

  async getText(url: string): Promise<HttpResponseText> {
    let res: Response;
    try {
      res = await this.fetchImpl(url, {
        headers: { 'User-Agent': BROWSER_USER_AGENT, Accept: 'text/html,application/xhtml+xml' },
        signal: AbortSignal.timeout(this.timeoutMs),
        redirect: 'follow',
      });
    } catch (err) {
      throw new HttpError(url, null, `request failed: ${(err as Error).message}`);
    }
    const body = await res.text();
    if (!res.ok) throw new HttpError(url, res.status, `HTTP ${res.status}`);
    return { status: res.status, body };
  }
}
