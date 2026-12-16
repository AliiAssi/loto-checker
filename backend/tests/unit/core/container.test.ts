import { describe, expect, it, vi } from 'vitest';
import { Container } from '../../../src/core/container';

interface TestRegistry {
  counter: { id: number };
  fresh: { id: number };
  a: string;
  b: string;
}

describe('Container', () => {
  it('creates singletons lazily, once', () => {
    let created = 0;
    const factory = vi.fn(() => ({ id: ++created }));
    const c = new Container<TestRegistry>().singleton('counter', factory);
    expect(factory).not.toHaveBeenCalled();
    expect(c.resolve('counter')).toBe(c.resolve('counter'));
    expect(factory).toHaveBeenCalledTimes(1);
  });

  it('bind gives a new instance every time', () => {
    let created = 0;
    const c = new Container<TestRegistry>().bind('fresh', () => ({ id: ++created }));
    expect(c.resolve('fresh')).not.toBe(c.resolve('fresh'));
  });

  it('lets factories resolve their dependencies', () => {
    const c = new Container<TestRegistry>().singleton('a', () => 'A').singleton('b', (x) => `${x.resolve('a')}B`);
    expect(c.resolve('b')).toBe('AB');
  });

  it('names a missing binding', () => {
    expect(() => new Container<TestRegistry>().resolve('a')).toThrow('No binding found for "a"');
  });

  it('detects circular dependencies', () => {
    const c = new Container<TestRegistry>()
      .singleton('a', (x) => x.resolve('b'))
      .singleton('b', (x) => x.resolve('a'));
    expect(() => c.resolve('a')).toThrow('Circular dependency: a → b → a');
  });
});
