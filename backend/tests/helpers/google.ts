import { GoogleIdTokenVerifier } from '../../src/infrastructure/clients/google/google-id-token.verifier';

export const WEB_CLIENT_ID = 'web-client-id.apps.googleusercontent.com';

const b64url = (bytes: Uint8Array | string) =>
  Buffer.from(typeof bytes === 'string' ? new TextEncoder().encode(bytes) : bytes)
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');

/**
 * Stands in for Google: a real RSA key pair publishes its public key as JWKS and signs
 * ID tokens, so the verifier's real WebCrypto path is exercised.
 */
export async function createFakeGoogle(kid = 'test-key-1') {
  const { privateKey, publicKey } = (await crypto.subtle.generateKey(
    { name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' },
    true,
    ['sign', 'verify'],
  )) as CryptoKeyPair;
  const jwk = { ...(await crypto.subtle.exportKey('jwk', publicKey)), kid, alg: 'RS256', use: 'sig' };
  const jwksUrl = `https://google-keys.test/${crypto.randomUUID()}`; // its own cache entry per test file
  let jwksFetches = 0;
  const fetchImpl = (async () => {
    jwksFetches++;
    return new Response(JSON.stringify({ keys: [jwk] }), { headers: { 'cache-control': 'public, max-age=3600' } });
  }) as unknown as typeof fetch;

  const nowSec = () => Math.floor(Date.now() / 1000);
  const claims = (overrides: Record<string, unknown> = {}) => ({
    iss: 'https://accounts.google.com',
    aud: WEB_CLIENT_ID,
    azp: 'android-client-id.apps.googleusercontent.com',
    sub: '100000000000000000001',
    email: 'customer@example.com',
    email_verified: true,
    name: 'Abu Ali',
    picture: 'https://lh3.googleusercontent.com/a/photo',
    iat: nowSec(),
    exp: nowSec() + 3600,
    ...overrides,
  });

  const sign = async (payload: Record<string, unknown>, headerKid = kid) => {
    const head = b64url(JSON.stringify({ alg: 'RS256', kid: headerKid, typ: 'JWT' }));
    const body = b64url(JSON.stringify(payload));
    const signature = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', privateKey, new TextEncoder().encode(`${head}.${body}`));
    return `${head}.${body}.${b64url(new Uint8Array(signature))}`;
  };

  return {
    claims,
    sign,
    /** A signed token for these claim overrides. */
    token: (overrides: Record<string, unknown> = {}) => sign(claims(overrides)),
    verifier: (audiences = [WEB_CLIENT_ID]) => new GoogleIdTokenVerifier({ audiences, jwksUrl, fetchImpl }),
    jwksFetches: () => jwksFetches,
  };
}

export type FakeGoogle = Awaited<ReturnType<typeof createFakeGoogle>>;
