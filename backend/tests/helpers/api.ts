import type { Hono } from 'hono';
import { createApp } from '../../src/app';
import type { Bindings } from '../../src/core/env';
import type { IVisionProvider } from '../../src/infrastructure/clients_interfaces/vision-provider.interface';
import type { AppEnv } from '../../src/presentation/app-env';
import { FakePushSender, buildTestContainer } from './container';
import type { TestD1 } from './d1';
import { type FakeHttpClient, realSitesToday } from './fixtures';
import { type FakeGitHub, PICK_REPOSITORY_ID, PICK_WORKFLOW, createFakeGitHub } from './github';
import { type FakeGoogle, WEB_CLIENT_ID, createFakeGoogle } from './google';
import { createFakeSigner } from './signer';
import { golden, reads } from './vision';

export const ADMIN_TOKEN = 'test-admin-token-0123456789';
export const ADMIN_EMAIL = 'admin@example.com';

/** An image body for /v1/scan (the fake vision models don't look at it). */
export const SCAN_BODY = JSON.stringify({ imageBase64: 'A'.repeat(200) });

export interface ApiHarness {
  app: Hono<AppEnv>;
  google: FakeGoogle;
  github: FakeGitHub;
  push: FakePushSender;
  http: FakeHttpClient;
  /** The vision models the next requests use (default: two models reading the golden ticket). */
  vision: IVisionProvider[];
  env: Bindings;
  call(path: string, init?: RequestInit & { token?: string; json?: unknown }): Promise<Response>;
  /** Signs in through POST /v1/auth/google with a fake-Google token; returns the session token. */
  signIn(claims?: Record<string, unknown>, options?: { platform?: string; acceptedPrivacy?: boolean }): Promise<{ token: string; user: { id: string; role: string; status: string } }>;
}

/** The whole API on a real local D1, with Google, GitHub, push, the results sites and the AI models faked. */
export async function createApiHarness(d1: TestD1, env: Bindings = {}): Promise<ApiHarness> {
  const signer = await createFakeSigner();
  const google = await createFakeGoogle(signer);
  const github = await createFakeGitHub(signer);
  const push = new FakePushSender();
  const http = realSitesToday();
  const harness: ApiHarness = {
    app: undefined as unknown as Hono<AppEnv>,
    google,
    github,
    push,
    http,
    vision: [reads('groq', 'a', golden()), reads('gemini', 'b', golden())],
    env: { GOOGLE_CLIENT_IDS: WEB_CLIENT_ID, ADMIN_TOKEN, ADMIN_EMAILS: ADMIN_EMAIL, PICK_WORKFLOW, PICK_REPOSITORY_ID, ...env },
    async call(path, init = {}) {
      const { token, json, ...rest } = init;
      const headers = new Headers(rest.headers);
      if (token) headers.set('Authorization', `Bearer ${token}`);
      if (json !== undefined) headers.set('Content-Type', 'application/json');
      return harness.app.request(path, { ...rest, headers, ...(json !== undefined ? { body: JSON.stringify(json) } : {}) }, harness.env);
    },
    async signIn(claims = {}, options = {}) {
      const res = await harness.call('/v1/auth/google', {
        method: 'POST',
        json: {
          idToken: await google.token(claims),
          platform: options.platform ?? 'android',
          acceptedPrivacy: options.acceptedPrivacy ?? true,
        },
      });
      if (res.status !== 200) throw new Error(`sign-in failed: ${res.status} ${await res.text()}`);
      return (await res.json()) as { token: string; user: { id: string; role: string; status: string } };
    },
  };
  harness.app = createApp({
    makeContainer: (requestEnv) => {
      const container = buildTestContainer({ db: d1.db, http, env: requestEnv, push });
      container.singleton('googleVerifier', (c) => google.verifier(c.resolve('config').api.googleClientIds));
      container.singleton('githubRunVerifier', (c) => github.verifier(c.resolve('config').picks.workflow, c.resolve('config').picks.repositoryId));
      container.singleton('visionProviders', () => harness.vision);
      return container;
    },
  });
  return harness;
}
