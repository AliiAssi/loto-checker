import { IdTokenError } from '../clients_interfaces/identity-push.interface';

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

// Signing keys change every few days; cache them per isolate for as long as their owner says.
const jwksCache = new Map<string, JwksCache>();

export interface SignedTokenOptions {
  /** Where the issuer publishes its signing keys. */
  jwksUrl: string;
  fetchImpl?: typeof fetch | undefined;
  clockSkewSec?: number | undefined;
}

/**
 * What an ID token says, once it is proven real without any library: its RS256 signature with WebCrypto
 * against the issuer's published keys, then its dates. The caller checks who issued it, and for whom.
 */
export async function readSignedToken(token: string, now: Date, o: SignedTokenOptions): Promise<Record<string, unknown>> {
  const parts = token.split('.');
  if (parts.length !== 3) throw new IdTokenError('malformed token');
  const [headerPart, payloadPart, signaturePart] = parts as [string, string, string];
  const header = decodeJson(headerPart);
  const claims = decodeJson(payloadPart);
  if (header.alg !== 'RS256' || typeof header.kid !== 'string') throw new IdTokenError('unexpected algorithm');

  const key = await signingKey(header.kid, now, o);
  const valid = await crypto.subtle.verify(
    'RSASSA-PKCS1-v1_5',
    key,
    base64UrlDecode(signaturePart),
    new TextEncoder().encode(`${headerPart}.${payloadPart}`),
  );
  if (!valid) throw new IdTokenError('bad signature');

  const skew = o.clockSkewSec ?? 60;
  const nowSec = Math.floor(now.getTime() / 1000);
  if (typeof claims.exp !== 'number' || claims.exp + skew < nowSec) throw new IdTokenError('expired');
  if (typeof claims.iat === 'number' && claims.iat - skew > nowSec) throw new IdTokenError('issued in the future');
  return claims;
}

async function signingKey(kid: string, now: Date, o: SignedTokenOptions): Promise<CryptoKey> {
  const cached = jwksCache.get(o.jwksUrl);
  if (cached && cached.expiresAt > now.getTime() && cached.keys.has(kid)) return cached.keys.get(kid) as CryptoKey;
  // Unknown key id: the issuer may have rotated keys, so refetch once.
  const key = (await fetchKeys(now, o)).keys.get(kid);
  if (!key) throw new IdTokenError('unknown signing key');
  return key;
}

async function fetchKeys(now: Date, o: SignedTokenOptions): Promise<JwksCache> {
  let res: Response;
  try {
    res = await (o.fetchImpl ?? fetch)(o.jwksUrl, { signal: AbortSignal.timeout(10_000) });
  } catch (err) {
    throw new IdTokenError(`could not fetch the signing keys: ${(err as Error).message}`);
  }
  if (!res.ok) throw new IdTokenError(`could not fetch the signing keys: HTTP ${res.status}`);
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
  jwksCache.set(o.jwksUrl, entry);
  return entry;
}
