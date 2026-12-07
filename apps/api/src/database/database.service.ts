import { Injectable, OnModuleDestroy } from '@nestjs/common';
import pg from 'pg';

// Postgres returns NUMERIC as string to avoid precision loss; for this POC
// (money values < 1e12) parsing to JS numbers is fine and keeps JSON clean.
pg.types.setTypeParser(pg.types.builtins.NUMERIC, (v) => Number(v));
pg.types.setTypeParser(pg.types.builtins.INT8, (v) => Number(v));

/**
 * Thin wrapper around a pg connection pool.
 * The schema is owned by the SQL init scripts in infra/postgres/init, so the
 * app uses plain parameterised SQL rather than an ORM.
 */
@Injectable()
export class DatabaseService implements OnModuleDestroy {
  private readonly pool = new pg.Pool({
    connectionString:
      process.env.DATABASE_URL ?? 'postgres://app:app@localhost:5432/shop',
    max: 10,
  });

  async query<T extends pg.QueryResultRow>(
    sql: string,
    params: unknown[] = [],
  ): Promise<T[]> {
    const result = await this.pool.query<T>(sql, params);
    return result.rows;
  }

  /** Runs `work` in a single transaction; rolls back if it throws. */
  async transaction<T>(
    work: (q: <R extends pg.QueryResultRow>(sql: string, params?: unknown[]) => Promise<R[]>) => Promise<T>,
  ): Promise<T> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const result = await work(async (sql, params = []) => (await client.query(sql, params)).rows);
      await client.query('COMMIT');
      return result;
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  async onModuleDestroy() {
    await this.pool.end();
  }
}
