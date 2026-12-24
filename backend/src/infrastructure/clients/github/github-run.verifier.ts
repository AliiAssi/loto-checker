import { type IGitHubRunVerifier, IdTokenError } from '../../clients_interfaces/identity-push.interface';
import { type SignedTokenOptions, readSignedToken } from '../signed-token';

const ISSUER = 'https://token.actions.githubusercontent.com';
/** What the run asks its token for (predictor/pick.py), so a token made for another service is no use here. */
const AUDIENCE = 'ticket-checker-api';

export interface GitHubRunOptions extends Partial<SignedTokenOptions> {
  /** The workflow file and branch, e.g. "owner/repo/.github/workflows/file.yml@refs/heads/main". */
  workflow: string;
  /** The repository's ID: unlike its name, nobody else can ever get it. */
  repositoryId: string;
}

/**
 * GitHub signs a token that lasts minutes for each run of a workflow, saying which repository, file and
 * branch it comes from. That lets our own workflow in without a secret to store, renew or leak.
 */
export class GitHubRunVerifier implements IGitHubRunVerifier {
  constructor(private readonly o: GitHubRunOptions) {}

  async verify(token: string, now: Date): Promise<void> {
    const { workflow, repositoryId } = this.o;
    if (!workflow || !repositoryId) throw new IdTokenError('no GitHub workflow configured');
    const claims = await readSignedToken(token, now, { jwksUrl: `${ISSUER}/.well-known/jwks`, ...this.o });
    if (claims.iss !== ISSUER) throw new IdTokenError('wrong issuer');
    if (claims.aud !== AUDIENCE) throw new IdTokenError('token is for another app');
    if (claims.repository_id !== repositoryId || claims.workflow_ref !== workflow) {
      throw new IdTokenError('not the workflow we expect');
    }
  }
}
