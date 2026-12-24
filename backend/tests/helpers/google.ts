import { GoogleIdTokenVerifier } from '../../src/infrastructure/clients/google/google-id-token.verifier';
import { type FakeSigner, createFakeSigner, nowSec } from './signer';

export const WEB_CLIENT_ID = 'web-client-id.apps.googleusercontent.com';

/** Stands in for Google. */
export async function createFakeGoogle(signer?: FakeSigner) {
  const { sign, jwksFetches, ...keys } = signer ?? (await createFakeSigner());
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

  return {
    claims,
    sign,
    /** A signed token for these claim overrides. */
    token: (overrides: Record<string, unknown> = {}) => sign(claims(overrides)),
    verifier: (audiences = [WEB_CLIENT_ID]) => new GoogleIdTokenVerifier({ audiences, ...keys }),
    jwksFetches,
  };
}

export type FakeGoogle = Awaited<ReturnType<typeof createFakeGoogle>>;
