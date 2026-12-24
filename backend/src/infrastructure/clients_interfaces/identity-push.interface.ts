/** Who a Google ID token says the person is (only after its signature and claims check out). */
export interface GoogleIdentity {
  sub: string;
  email: string;
  name: string | null;
  picture: string | null;
}

export class IdTokenError extends Error {
  constructor(readonly reason: string) {
    super(`ID token rejected: ${reason}`);
    this.name = 'IdTokenError';
  }
}

export interface IGoogleIdTokenVerifier {
  /** Throws IdTokenError when the token can't be trusted. */
  verify(idToken: string, now: Date): Promise<GoogleIdentity>;
}

export interface IGitHubRunVerifier {
  /** Throws IdTokenError unless GitHub signed this token for a run of our own workflow. */
  verify(token: string, now: Date): Promise<void>;
}

export interface PushMessage {
  to: string;
  title?: string;
  body: string;
  data?: Record<string, unknown>;
}

export interface PushSendResult {
  to: string;
  ok: boolean;
  error?: string;
  /** The app was uninstalled or the token expired: stop using it. */
  deviceGone: boolean;
}

export interface IPushSender {
  /** One answer per message, in the same order. Never throws: a failed request is a failed answer for each message. */
  send(messages: PushMessage[]): Promise<PushSendResult[]>;
}
