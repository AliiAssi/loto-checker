import type { Context } from 'hono';
import { UnauthorizedError } from '../application/exceptions';
import type { AuthContext } from '../application/services_interfaces/api.services.interface';
import type { Bindings } from '../core/env';
import type { AppContainer } from '../core/registry';

/** Hono's typing for this app: the Worker bindings, plus per-request variables. */
export interface AppEnv {
  Bindings: Bindings;
  Variables: {
    container: AppContainer;
    /** Set by the session middleware on signed-in routes. */
    auth?: AuthContext;
  };
}

/** The signed-in user on a route behind the session middleware. */
export function authOf(c: Context<AppEnv>): AuthContext {
  const auth = c.var.auth;
  if (!auth) throw new UnauthorizedError();
  return auth;
}
