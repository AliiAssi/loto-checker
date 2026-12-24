import {
  type GoogleIdentity,
  type IGoogleIdTokenVerifier,
  IdTokenError,
} from '../../clients_interfaces/identity-push.interface';
import { type SignedTokenOptions, readSignedToken } from '../signed-token';

export const GOOGLE_JWKS_URL = 'https://www.googleapis.com/oauth2/v3/certs';
const GOOGLE_ISSUERS = new Set(['accounts.google.com', 'https://accounts.google.com']);

export interface GoogleVerifierOptions extends Partial<SignedTokenOptions> {
  /** OAuth client IDs whose tokens we accept (the Web client ID; Android tokens carry it too). */
  audiences: string[];
}

/** Verifies a Google Sign-In ID token: that Google signed it, then issuer, audience and a verified email. */
export class GoogleIdTokenVerifier implements IGoogleIdTokenVerifier {
  constructor(private readonly o: GoogleVerifierOptions) {}

  async verify(idToken: string, now: Date): Promise<GoogleIdentity> {
    if (this.o.audiences.length === 0) throw new IdTokenError('no Google client IDs configured');
    const claims = await readSignedToken(idToken, now, { jwksUrl: GOOGLE_JWKS_URL, ...this.o });
    if (typeof claims.iss !== 'string' || !GOOGLE_ISSUERS.has(claims.iss)) throw new IdTokenError('wrong issuer');
    const audiences = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
    if (!audiences.some((a) => typeof a === 'string' && this.o.audiences.includes(a))) {
      throw new IdTokenError('token is for another app');
    }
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
}
