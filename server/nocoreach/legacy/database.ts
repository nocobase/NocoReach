// The classic NocoBase database surface the ported NocoReach services call — `db.getRepository(name)` with
// find/findOne/count/create/update/destroy, records with `.get()` and `.toJSON()`, `db.sequelize.transaction()` and the
// `pg_advisory_xact_lock(hashtext(key))` statement every service takes before a read-modify-write — rebuilt on the
// NocoBase 3 Repository. The classic code stays as it was (docs/PORT-PLAN.md); this layer is the only place that knows
// NocoBase 3.
//
// Locks: Postgres advisory locks become in-process locks by key, held until the transaction ends. NocoReach runs as
// one process (Studio's host backend, a single standalone server), which is what makes that equivalent.
import { AsyncLocalStorage } from 'node:async_hooks';
import type { ConnectionCollections, DatabaseManager } from '@nocobase/db';
import type { IdGeneratorService } from '@nocobase/snowflake';
import { toFilter, toSort } from './filters.js';
import { validateStringLengths } from './values.js';
import { timestamp } from '../../../shared/timestamps.js';
import type { ReachAccess } from '../../access/service.js';

type Values = Record<string, unknown>;
type Hook = (model: LegacyRecord, options: { transaction?: LegacyTransaction }) => unknown;

/** What a classic transaction object was to the ported code: something passed along in `{ transaction }`. */
export interface LegacyTransaction {
  readonly connection: {
    collections: Pick<ConnectionCollections, 'get'>;
    repository(name: string): any;
    afterCommit?(fn: () => unknown): void;
    query?: { insertInto(table: string): { values(rows: readonly Values[]): { execute(): Promise<unknown> } } };
  };
  readonly held: (() => void)[];
  afterCommit(fn: () => unknown): void;
}

/** A classic record: the row's fields, plus `get(key)`, `set(key, value)` and `toJSON()`. */
export type LegacyRecord = Values & {
  get(key?: string): any;
  set(key: string, value: unknown): void;
  toJSON(): Values;
};

const iso = (v: unknown) => (v instanceof Date ? v.toISOString() : v);

export function legacyRecord(row: Values): LegacyRecord {
  const data: Values = {};
  for (const [k, v] of Object.entries(row)) data[k] =
    k === 'createdAt' || k === 'updatedAt' ? timestamp(v) : iso(v);
  const record = { ...data } as LegacyRecord;
  Object.defineProperties(record, {
    get: { value: (key?: string) => (key === undefined ? { ...record } : record[key]), enumerable: false },
    set: {
      value: (key: string, value: unknown) => {
        record[key] = value;
      },
      enumerable: false,
    },
    toJSON: { value: () => ({ ...record }), enumerable: false },
  });
  return record;
}

/** In-process locks by key, re-entrant within one async flow. */
class KeyedLocks {
  private tails = new Map<string, Promise<void>>();
  private owned = new AsyncLocalStorage<Set<string>>();
  isHeld(key: string) {
    return this.tails.has(key);
  }
  async acquire(key: string): Promise<() => void> {
    const mine = this.owned.getStore();
    if (mine?.has(key)) return () => {};
    const previous = this.tails.get(key) || Promise.resolve();
    let release!: () => void;
    const current = new Promise<void>((r) => (release = r));
    const tail = previous.then(() => current);
    this.tails.set(key, tail);
    await previous;
    mine?.add(key);
    return () => {
      mine?.delete(key);
      if (this.tails.get(key) === tail) this.tails.delete(key);
      release();
    };
  }
  run<T>(fn: () => Promise<T>): Promise<T> {
    return this.owned.run(new Set(this.owned.getStore() || []), fn);
  }
}

// Tables whose records the layer gives a generated id and keeps createdAt/updatedAt on.
const OWN = new Set([
  'nrSnapshots',
  'nrYouTubeVideos',
  'nrTasks',
  'nrGoogleLinks',
  'nrSyncJobs',
  'nrSyncPartitions',
  // Summed from nrSyncPartitions (page-days.ts), written in bulk through `insertMany` (database-generated ids, or none).
  'nrPageDays',
  'nrPageDayMarks',
  'nrPageScopes',
  'nrPageAddresses',
  'nrKeywordRuns',
  'nrKeywordCandidates',
  'nrVariables',
]);

// Tables of the layer keyed by other fields than an id.
const KEYS: Record<string, readonly string[]> = {
  // One row an address a day (page-days.ts).
  nrPageDays: ['pageId', 'day'],
};

export interface LegacyRepository {
  find(options?: Values): Promise<LegacyRecord[]>;
  findOne(options?: Values): Promise<LegacyRecord | null>;
  count(options?: Values): Promise<number>;
  create(options: Values): Promise<LegacyRecord>;
  update(options: Values): Promise<LegacyRecord[]>;
  destroy(options: Values): Promise<number>;
  /**
   * Sums of `sum`'s fields for each value of `by`, as numbers (Postgres answers a sum as text), with `null` where no
   * row has the field. Only the tables of the layer offer it.
   */
  groupBy?(options: Values & { by: string[]; sum: string[] }): Promise<Values[]>;
}

export class LegacyDatabase {
  private taskEpoch = {};

  // A transaction must read on its own connection, never wait for a scan outside it.
  get taskReadEpoch(): object {
    return this.current.getStore() ? {} : this.taskEpoch;
  }

  private taskWritten(options: Values) {
    const tx = (options.transaction as LegacyTransaction | undefined) ?? this.current.getStore();
    const advance = () => { this.taskEpoch = {}; };
    if (tx) tx.afterCommit(advance);
    else advance();
  }

  access?: ReachAccess;
  private locks = new KeyedLocks();
  private hooks = new Map<string, Hook[]>();
  private custom = new Map<string, LegacyRepository>();
  private current = new AsyncLocalStorage<LegacyTransaction>();
  private refused?: () => boolean;
  readonly sequelize: {
    transaction<T>(fn: (t: LegacyTransaction) => Promise<T>): Promise<T>;
    query(sql: string, options?: Values): Promise<unknown>;
  };

  constructor(
    private readonly db: DatabaseManager,
    private readonly ids: IdGeneratorService,
  ) {
    this.sequelize = {
      transaction: (fn) => this.transaction(fn),
      query: (sql, options) => this.query(sql, options),
    };
  }

  /**
   * Refuses transactions and writes while `refused()` holds: for the timer firings still running at shutdown
   * (`LegacyApp.abandon`), so the closing network is not recorded as their failure.
   */
  refuseWritesWhen(refused: () => boolean) {
    this.refused = refused;
  }

  private assertWritable() {
    if (this.refused?.())
      throw Object.assign(new Error('NocoReach is shutting down: this timer firing writes nothing more'), {
        code: 'NR_SHUTTING_DOWN',
      });
  }

  /** Classic `db.on('nrTasks.beforeCreate', fn)`. */
  on(event: string, fn: Hook) {
    this.hooks.set(event, [...(this.hooks.get(event) || []), fn]);
  }

  /** A repository the bridge answers itself (users, notification channels…), under a classic name. */
  define(name: string, repository: LegacyRepository) {
    this.custom.set(name, repository);
  }

  getCollection(name: string) {
    return OWN.has(name) || this.custom.has(name) ? { name } : undefined;
  }

  getRepository(name: string): LegacyRepository {
    const custom = this.custom.get(name);
    if (custom) return custom;
    if (!OWN.has(name)) throw new Error(`NocoReach has no table ${name} on NocoBase 3`);
    return this.repository(name);
  }

  /**
   * Rows of a table whose ids the database generates, written one statement per chunk in the transaction the caller is
   * in. No hooks, timestamps or string-length checks: for derived rows whose values the caller has already bounded.
   */
  async insertMany(name: string, rows: Values[], transaction?: unknown, chunk = 200) {
    this.assertWritable();
    if (!OWN.has(name)) throw new Error(`NocoReach has no table ${name} on NocoBase 3`);
    const t = (transaction as LegacyTransaction) || this.current.getStore();
    // The Query layer, not the Repository: a Repository create checks and decodes every row, about 0.6 s for one day's
    // 4,000 page rows on SQLite.
    const query = t ? t.connection.query : this.db.query();
    for (let i = 0; i < rows.length; i += chunk) {
      const part = rows.slice(i, i + chunk);
      if (query) await query.insertInto(name).values(part).execute();
      // A joined plugin transaction may not offer the Query layer; its Repository still writes in that transaction.
      else await this.target(name, { transaction: t }).createMany({ values: part as unknown as [Values, ...Values[]] });
    }
  }

  /** Scope derived-data caches to the connection whose uncommitted rows they may read. */
  transactionContext(): LegacyTransaction | undefined {
    return this.current.getStore();
  }

  /** Join a plugin-owned transaction; never acquire SQLite's only connection again. */
  withConnection<T>(connection: LegacyTransaction['connection'], fn: () => Promise<T>): Promise<T> {
    return this.current.run({ connection, held: [], afterCommit: cb => {
      if (!connection.afterCommit) throw new Error('Outer transaction does not expose afterCommit');
      connection.afterCommit(cb);
    } }, fn);
  }

  private async transaction<T>(fn: (t: LegacyTransaction) => Promise<T>): Promise<T> {
    this.assertWritable();
    // A transaction opened inside another one joins it, as one Postgres connection would have serialized them.
    const outer = this.current.getStore();
    if (outer) return fn(outer);
    const held: (() => void)[] = [];
    const after: (() => unknown)[] = [];
    try {
      return await this.locks.run(() =>
        this.db.transaction(async (connection: any) => {
          const t: LegacyTransaction = {
            connection,
            held,
            afterCommit: (cb) => {
              after.push(cb);
            },
          };
          return this.current.run(t, () => fn(t));
        }),
      ).then(async (result) => {
        for (const cb of after) await Promise.resolve(cb()).catch(() => undefined);
        return result;
      });
    } finally {
      for (const release of held.splice(0)) release();
    }
  }

  // The only raw SQL the ported code runs: taking an advisory lock by key, and trying to.
  private async query(sql: string, options: Values = {}): Promise<unknown> {
    const t = (options.transaction as LegacyTransaction) || this.current.getStore();
    const named = /hashtext\(:key\)/.test(sql)
      ? String((options.replacements as Values)?.key)
      : sql.match(/hashtext\('([^']+)'\)/)?.[1];
    if (!named) throw new Error(`Unsupported SQL on NocoBase 3: ${sql}`);
    const key = `lock:${named}`;
    if (/pg_try_advisory_xact_lock/.test(sql)) {
      if (this.locks.isHeld(key)) return [[{ locked: false }]];
      const release = await this.locks.acquire(key);
      if (t) t.held.push(release);
      else release();
      return [[{ locked: true }]];
    }
    if (/pg_advisory_xact_lock/.test(sql)) {
      const release = await this.locks.acquire(key);
      if (t) t.held.push(release);
      else release();
      return [[{}]];
    }
    throw new Error(`Unsupported SQL on NocoBase 3: ${sql}`);
  }

  private target(name: string, options: Values) {
    const t = (options.transaction as LegacyTransaction) || this.current.getStore();
    return t ? t.connection.repository(name) : this.db.repository(name);
  }

  /**
   * A NocoBase 3 table in the transaction the caller is in (the one passed, or the one it runs inside), for the
   * repositories the bridge answers itself. SQLite has a single connection: a read beside an open transaction would wait
   * for that transaction to end, which is waiting for the read.
   */
  table(name: string, transaction?: unknown) {
    return this.target(name, { transaction });
  }

  private repository(name: string): LegacyRepository {
    const target = (options: Values) => this.target(name, options);
    const collectionFor = (options: Values) => {
      const t = (options.transaction as LegacyTransaction) || this.current.getStore();
      // Resolve metadata on the caller's connection too: using the root connection
      // inside a transaction can wait forever on SQLite's single connection.
      return (t ? t.connection.collections : this.db.collections()).get(name);
    };
    const filterFor = async (options: Values) => {
      if (!options.filter && options.filterByTk == null) return undefined;
      const collection = await collectionFor(options);
      const fieldTypes = new Map(collection?.fields?.map(field => [field.name, field.type]));
      return toFilter(options.filter as Values, options.filterByTk, fieldTypes);
    };
    const read = async (options: Values) => {
      const filter = await filterFor(options);
      const sort = toSort(options.sort, KEYS[name]);
      const fields = options.fields as string[] | undefined;
      return {
        ...(filter ? { filter } : {}),
        ...(sort ? { sort } : {}),
        ...(fields?.length ? { select: (select: any) => select.fields(...fields) } : {}),
        ...(options.limit != null ? { limit: Number(options.limit) } : {}),
        ...(options.offset != null ? { offset: Number(options.offset) } : {}),
      };
    };
    const find = async (options: Values = {}) => {
      const rows = await target(options).findMany(await read(options));
      return (rows as Values[]).map(legacyRecord);
    };
    return {
      find,
      findOne: async (options: Values = {}) => (await find({ ...options, limit: 1 }))[0] || null,
      count: async (options: Values = {}) => {
        const filter = await filterFor(options);
        return target(options).count(filter ? { filter } : {});
      },
      create: async (options: Values) => {
        this.assertWritable();
        const now = new Date();
        const values: Values = { ...(options.values as Values) };
        if (values.id == null) values.id = this.ids.generate();
        if (values.createdAt === undefined) values.createdAt = now;
        if (values.updatedAt === undefined) values.updatedAt = now;
        const model = legacyRecord(values);
        for (const hook of this.hooks.get(`${name}.beforeCreate`) || [])
          await hook(model, { transaction: options.transaction as LegacyTransaction });
        const plain: Values = { ...model.toJSON() };
        for (const k of ['createdAt', 'updatedAt']) plain[k] = timestamp(plain[k]);
        validateStringLengths(await collectionFor(options), plain);
        const result = await target(options).createOne({ values: plain });
        if (name === 'nrTasks') this.taskWritten(options);
        return legacyRecord(result.record as Values);
      },
      update: async (options: Values) => {
        this.assertWritable();
        const filter = await filterFor(options);
        if (!filter) throw new Error(`Refusing an unscoped update of ${name}`);
        // `silent` keeps the record's updatedAt, as the classic option did: a rewrite of stored data that is not an edit.
        const values: Values = { ...(options.values as Values), ...(options.silent ? {} : { updatedAt: new Date() }) };
        if (values.createdAt !== undefined) values.createdAt = timestamp(values.createdAt);
        delete values.id;
        validateStringLengths(await collectionFor(options), values);
        await target(options).updateMany({ filter, values });
        if (name === 'nrTasks') this.taskWritten(options);
        // `returning: false` skips reading the rows back, for a caller that writes a large value and does not use them.
        if (options.returning === false) return [];
        return find({ filter: options.filter, filterByTk: options.filterByTk, transaction: options.transaction });
      },
      groupBy: async (options: Values & { by: string[]; sum: string[] }) => {
        const filter = await filterFor(options);
        // The NocoBase 3 Repository's typed groupBy, reached through the bridge's untyped target.
        const repository = target(options) as { groupBy(options: Values): Promise<Values[]> };
        const rows = await repository.groupBy({
          by: options.by,
          aggregate: (a: { sum(field: string): unknown }) =>
            Object.fromEntries(options.sum.map((f) => [f, a.sum(f)])),
          ...(filter ? { filter } : {}),
        });
        return rows.map((r) => {
          const out: Values = { ...r };
          for (const f of options.sum) out[f] = r[f] == null ? null : Number(r[f]);
          return out;
        });
      },
      destroy: async (options: Values) => {
        this.assertWritable();
        const filter = await filterFor(options);
        if (!filter) throw new Error(`Refusing an unscoped delete of ${name}`);
        const result = await target(options).deleteMany({ filter });
        if (name === 'nrTasks') this.taskWritten(options);
        return Number((result as Values)?.deletedCount ?? 0);
      },
    };
  }
}
