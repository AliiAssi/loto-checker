import { GitHubRunVerifier } from '../../src/infrastructure/clients/github/github-run.verifier';
import { type FakeSigner, createFakeSigner, nowSec } from './signer';

export const PICK_WORKFLOW = 'owner/loto/.github/workflows/suggestion.yml@refs/heads/main';
export const PICK_REPOSITORY_ID = '4242';

/** Stands in for GitHub, which signs a token for each run of a workflow. */
export async function createFakeGitHub(signer?: FakeSigner) {
  const { sign, jwksUrl, fetchImpl } = signer ?? (await createFakeSigner());
  return {
    /** The token of a run of our workflow, with these claims changed. */
    token: (overrides: Record<string, unknown> = {}) =>
      sign({
        iss: 'https://token.actions.githubusercontent.com',
        aud: 'ticket-checker-api',
        sub: 'repo:owner/loto:ref:refs/heads/main',
        repository_id: PICK_REPOSITORY_ID,
        workflow_ref: PICK_WORKFLOW,
        event_name: 'schedule',
        iat: nowSec(),
        exp: nowSec() + 300,
        ...overrides,
      }),
    verifier: (workflow = PICK_WORKFLOW, repositoryId = PICK_REPOSITORY_ID) =>
      new GitHubRunVerifier({ workflow, repositoryId, jwksUrl, fetchImpl }),
  };
}

export type FakeGitHub = Awaited<ReturnType<typeof createFakeGitHub>>;
