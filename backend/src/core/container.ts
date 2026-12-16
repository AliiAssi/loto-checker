/**
 * A small typed dependency-injection container, the TypeScript twin of
 * ai-services' core/container.py. Keys are names in a registry type, so
 * `resolve('matchingService')` is checked at compile time.
 *
 * A container is built per request (Workers give each request its own env),
 * and singletons are created lazily, so unused services cost nothing.
 */
type Factory<R extends object, K extends keyof R> = (container: Container<R>) => R[K];

export class Container<R extends object> {
  private readonly factories = new Map<keyof R, Factory<R, keyof R>>();
  private readonly singletonKeys = new Set<keyof R>();
  private readonly instances = new Map<keyof R, R[keyof R]>();
  private readonly resolving = new Set<keyof R>();

  /** A new instance on every resolve. */
  bind<K extends keyof R>(key: K, factory: Factory<R, K>): this {
    this.factories.set(key, factory as Factory<R, keyof R>);
    this.singletonKeys.delete(key);
    this.instances.delete(key);
    return this;
  }

  /** One shared instance, created on first resolve. */
  singleton<K extends keyof R>(key: K, factory: Factory<R, K>): this {
    this.factories.set(key, factory as Factory<R, keyof R>);
    this.singletonKeys.add(key);
    this.instances.delete(key);
    return this;
  }

  has(key: keyof R): boolean {
    return this.factories.has(key);
  }

  resolve<K extends keyof R>(key: K): R[K] {
    if (this.instances.has(key)) return this.instances.get(key) as R[K];
    const factory = this.factories.get(key);
    if (!factory) throw new Error(`No binding found for "${String(key)}"`);
    if (this.resolving.has(key)) {
      throw new Error(`Circular dependency: ${[...this.resolving, key].map(String).join(' → ')}`);
    }
    this.resolving.add(key);
    try {
      const instance = factory(this) as R[K];
      if (this.singletonKeys.has(key)) this.instances.set(key, instance);
      return instance;
    } finally {
      this.resolving.delete(key);
    }
  }
}
