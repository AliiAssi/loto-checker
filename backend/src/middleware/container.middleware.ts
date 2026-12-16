import { createMiddleware } from 'hono/factory';
import { type ContainerFactory, buildContainer } from '../core/providers';
import type { AppEnv } from '../presentation/app-env';

/** Builds the request's DI container from the Worker env; controllers resolve services from it. */
export function containerMiddleware(makeContainer: ContainerFactory = buildContainer) {
  return createMiddleware<AppEnv>(async (c, next) => {
    c.set('container', makeContainer(c.env ?? {}));
    await next();
  });
}
