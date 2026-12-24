/**
 * The database as one run on Cloudflare sees it: counts queries the way D1's limit does (a batch is
 * one), and can be made to fail. From then on every query fails, as when a run is over its limit.
 */
export class MeteredD1 {
  queries = 0;
  /** Asked at every query, that one already counted. */
  failWhen: () => boolean = () => false;
  private failed = false;

  constructor(private readonly inner: D1Database) {}

  /** To hand to the container as its database. */
  get db(): D1Database {
    return this as unknown as D1Database;
  }

  prepare(sql: string): MeteredStatement {
    return new MeteredStatement(this.inner.prepare(sql), this);
  }

  batch(statements: MeteredStatement[]): Promise<unknown> {
    return this.query(() => this.inner.batch(statements.map((s) => s.inner)));
  }

  async query<T>(send: () => Promise<T>): Promise<T> {
    this.queries++;
    this.failed ||= this.failWhen();
    if (this.failed) throw new Error('D1_ERROR: Too many API requests by single Worker invocation.');
    return send();
  }
}

class MeteredStatement {
  constructor(
    readonly inner: D1PreparedStatement,
    private readonly meter: MeteredD1,
  ) {}

  bind(...values: unknown[]): MeteredStatement {
    return new MeteredStatement(this.inner.bind(...values), this.meter);
  }

  first(): Promise<unknown> {
    return this.meter.query(() => this.inner.first());
  }

  all(): Promise<unknown> {
    return this.meter.query(() => this.inner.all());
  }

  run(): Promise<unknown> {
    return this.meter.query(() => this.inner.run());
  }
}
