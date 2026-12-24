import { beforeAll, describe, expect, it } from 'vitest';
import { type FakeGitHub, PICK_WORKFLOW, createFakeGitHub } from '../../helpers/github';
import { nowSec } from '../../helpers/signer';

let github: FakeGitHub;
beforeAll(async () => {
  github = await createFakeGitHub();
});

describe('GitHubRunVerifier (real RS256 signatures)', () => {
  it('lets a run of our own workflow in', async () => {
    await expect(github.verifier().verify(await github.token(), new Date())).resolves.toBeUndefined();
  });

  it.each([
    ['another workflow of the repository', { workflow_ref: PICK_WORKFLOW.replace('suggestion', 'ci') }, 'not the workflow'],
    ['another branch', { workflow_ref: PICK_WORKFLOW.replace('main', 'test') }, 'not the workflow'],
    ['a pull request', { workflow_ref: PICK_WORKFLOW.replace('heads/main', 'pull/1/merge') }, 'not the workflow'],
    ['a repository that took over our name', { repository_id: '666' }, 'not the workflow'],
    ['a token made for another service', { aud: 'https://github.com/owner' }, 'token is for another app'],
    ['a token that Google signed', { iss: 'https://accounts.google.com' }, 'wrong issuer'],
    ['an old token', { exp: nowSec() - 120 }, 'expired'],
  ])('keeps out %s', async (_label, overrides, reason) => {
    await expect(github.verifier().verify(await github.token(overrides), new Date())).rejects.toThrow(reason);
  });

  it('keeps out a token that somebody else signed', async () => {
    const stranger = await createFakeGitHub(); // same key ID, another key
    await expect(github.verifier().verify(await stranger.token(), new Date())).rejects.toThrow('bad signature');
  });

  it('keeps everyone out when no workflow is configured', async () => {
    const token = await github.token({ workflow_ref: '', repository_id: '' });
    await expect(github.verifier('', '').verify(token, new Date())).rejects.toThrow('no GitHub workflow configured');
  });
});
