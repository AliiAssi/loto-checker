import {
  type GoogleIdentity,
  type IGoogleIdTokenVerifier,
  IdTokenError,
} from '../../clients_interfaces/identity-push.interface';

export const GOOGLE_JWKS_URL = 'https://www.googleapis.com/oauth2/v3/certs';
const GOOGLE_ISSUERS = new Set(['accounts.google.com', 'https://accounts.google.com']);

function base64UrlDecode(part: string): Uint8Array {
  const base64 = part.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(part.length / 4) * 4, '=');
  const binary = atob(base64);
  return Uint8Array.from(binary, (c) => c.charCodeAt(0));
}

function decodeJson(part: string): Record<string, unknown> {
  try {
    return JSON.parse(new TextDecoder().decode(base64UrlDecode(part)));
  } catch {
    throw new IdTokenError('malformed token');
  }
}

interface JwksCache {
  keys: Map<string, CryptoKey>;
  expiresAt: number;
}

// Google's signing keys change every few days; cache them per isolate for as long as Google says.
const jwksCache = new Map<string, JwksCache>();

export interface GoogleVerifierOptions {
  /** OAuth client IDs whose tokens we accept (the Web client ID; Android tokens carry it too). */
  audiences: string[];
  jwksUrl?: string;
  fetchImpl?: typeof fetch;
  clockSkewSec?: number;
}

/**
 * Verifies a Google Sign-In ID token without any library: RS256 signature with WebCrypto
 * against Google's published keys, then issuer, audience, expiry and a verified email.
 */
export class GoogleIdTokenVerifier implements IGoogleIdTokenVerifier {
  private readonly jwksUrl: string;

  constructor(private readonly o: GoogleVerifierOptions) {
    this.jwksUrl = o.jwksUrl ?? GOOGLE_JWKS_URL;
  }

  async verify(idToken: string, now: Date): Promise<GoogleIdentity> {
    if (this.o.audiences.length === 0) throw new IdTokenError('no Google client IDs configured');
    const parts = idToken.split('.');
    if (parts.length !== 3) throw new IdTokenError('malformed token');
    const [headerPart, payloadPart, signaturePart] = parts as [string, string, string];
    const header = decodeJson(headerPart);
    const claims = decodeJson(payloadPart);
    if (header.alg !== 'RS256' || typeof header.kid !== 'string') throw new IdTokenError('unexpected algorithm');

    const key = await this.signingKey(header.kid, now);
    const valid = await crypto.subtle.verify(
      'RSASSA-PKCS1-v1_5',
      key,
      base64UrlDecode(signaturePart),
      new TextEncoder().encode(`${headerPart}.${payloadPart}`),
    );
    if (!valid) throw new IdTokenError('bad signature');

    const skew = this.o.clockSkewSec ?? 60;
    const nowSec = Math.floor(now.getTime() / 1000);
    if (typeof claims.iss !== 'string' || !GOOGLE_ISSUERS.has(claims.iss)) throw new IdTokenError('wrong issuer');
    const audiences = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
    if (!audiences.some((a) => typeof a === 'string' && this.o.audiences.includes(a))) {
      throw new IdTokenError('token is for another app');
    }
    if (typeof claims.exp !== 'number' || claims.exp + skew < nowSec) throw new IdTokenError('expired');
    if (typeof claims.iat === 'number' && claims.iat - skew > nowSec) throw new IdTokenError('issued in the future');
    if (typeof claims.sub !== 'string' || !claims.sub) throw new IdTokenError('no subject');
    if (typeof claims.email !== 'string' || !(claims.email_verified === true || claims.email_verified === 'true')) {
      throw new IdTokenError('email not verified');
    }
    return {
      sub: claims.sub,
      email: claims.email.toLowerCase(),
      name: typeof claims.name === 'string' ? claims.name : null,
      picture: typeof claims.picture === 'string' ? claims.picture : null,
    };
  }

  private async signingKey(kid: string, now: Date): Promise<CryptoKey> {
    const cached = jwksCache.get(this.jwksUrl);
    if (cached && cached.expiresAt > now.getTime() && cached.keys.has(kid)) return cached.keys.get(kid) as CryptoKey;
    // Unknown key id: Google may have rotated keys, so refetch once.
    const fresh = await this.fetchKeys(now);
    const key = fresh.keys.get(kid);
    if (!key) throw new IdTokenError('unknown signing key');
    return key;
  }

  private async fetchKeys(now: Date): Promise<JwksCache> {
    let res: Response;
    try {
      res = await (this.o.fetchImpl ?? fetch)(this.jwksUrl, { signal: AbortSignal.timeout(10_000) });
    } catch (err) {
      throw new IdTokenError(`could not fetch Google keys: ${(err as Error).message}`);
    }
    if (!res.ok) throw new IdTokenError(`could not fetch Google keys: HTTP ${res.status}`);
    const body = (await res.json()) as { keys?: (JsonWebKey & { kid?: string })[] };
    const keys = new Map<string, CryptoKey>();
    for (const jwk of body.keys ?? []) {
      if (!jwk.kid || jwk.kty !== 'RSA') continue;
      keys.set(
        jwk.kid,
        await crypto.subtle.importKey('jwk', jwk, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']),
      );
    }
    const maxAge = Number(/max-age=(\d+)/.exec(res.headers.get('cache-control') ?? '')?.[1] ?? 3600);
    const entry = { keys, expiresAt: now.getTime() + maxAge * 1000 };
    jwksCache.set(this.jwksUrl, entry);
    return entry;
  }
}
