const b64url = (bytes: Uint8Array | string) =>
  Buffer.from(typeof bytes === 'string' ? new TextEncoder().encode(bytes) : bytes)
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');

export const nowSec = () => Math.floor(Date.now() / 1000);

/**
 * Stands in for whoever signs ID tokens (Google, GitHub): a real RSA key pair publishes its public key
 * as JWKS and signs tokens, so the verifiers' real WebCrypto path is exercised.
 */
export async function createFakeSigner(kid = 'test-key-1') {
  const { privateKey, publicKey } = (await crypto.subtle.generateKey(
    { name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' },
    true,
    ['sign', 'verify'],
  )) as CryptoKeyPair;
  const jwk = { ...(await crypto.subtle.exportKey('jwk', publicKey)), kid, alg: 'RS256', use: 'sig' };
  let jwksFetches = 0;
  return {
    jwksUrl: `https://keys.test/${crypto.randomUUID()}`, // its own cache entry per signer
    fetchImpl: (async () => {
      jwksFetches++;
      return new Response(JSON.stringify({ keys: [jwk] }), { headers: { 'cache-control': 'public, max-age=3600' } });
    }) as unknown as typeof fetch,
    jwksFetches: () => jwksFetches,
    sign: async (payload: Record<string, unknown>, headerKid = kid) => {
      const head = b64url(JSON.stringify({ alg: 'RS256', kid: headerKid, typ: 'JWT' }));
      const body = b64url(JSON.stringify(payload));
      const signature = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', privateKey, new TextEncoder().encode(`${head}.${body}`));
      return `${head}.${body}.${b64url(new Uint8Array(signature))}`;
    },
  };
}

export type FakeSigner = Awaited<ReturnType<typeof createFakeSigner>>;
