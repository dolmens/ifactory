import { createClient, type Client, type InValue, type ResultSet } from "@libsql/client";
import path from "node:path";
import { pathToFileURL } from "node:url";

export type DatabaseValue = InValue;
export type DatabaseRow = Record<string, unknown>;

export interface DatabaseRunResult {
  changes: number | bigint;
  lastInsertRowid?: number | bigint;
  rowsAffected: number;
}

export interface PreparedStatement {
  all(...params: DatabaseValue[]): Promise<DatabaseRow[]>;
  get(...params: DatabaseValue[]): Promise<DatabaseRow | undefined>;
  run(...params: DatabaseValue[]): Promise<DatabaseRunResult>;
}

export interface Database {
  exec(sql: string): Promise<void>;
  prepare(sql: string): PreparedStatement;
  transaction<T>(work: (database: Database) => Promise<T>): Promise<T>;
}

type QueryExecutor = Pick<Client, "execute" | "executeMultiple">;
type TransactionExecutor = QueryExecutor & {
  commit(): Promise<void>;
  rollback(): Promise<void>;
};

export type DatabaseConfig = {
  url: string;
  authToken?: string;
};

export function resolveDatabaseConfig(): DatabaseConfig {
  const tursoUrl = process.env.TURSO_DATABASE_URL?.trim();
  const tursoToken = process.env.TURSO_AUTH_TOKEN?.trim();
  const databaseUrl = process.env.DATABASE_URL?.trim();
  const databaseToken = process.env.DATABASE_AUTH_TOKEN?.trim();

  if (databaseUrl) {
    return {
      url: databaseUrl,
      authToken: databaseToken || tursoToken
    };
  }

  if (tursoUrl) {
    return {
      url: tursoUrl,
      authToken: tursoToken || databaseToken
    };
  }

  const dbPath = path.join(process.cwd(), "data", "ifactory.sqlite");
  return { url: pathToFileURL(dbPath).href };
}

export function isLocalDatabaseUrl(url: string): boolean {
  return url.startsWith("file:");
}

export function shouldAutoSetupDatabase(): boolean {
  const explicit = process.env.DATABASE_AUTO_SETUP?.trim().toLowerCase();
  return explicit === "true" || explicit === "1";
}

export function shouldAutoSeedDatabase(): boolean {
  const explicitSeed = process.env.DATABASE_AUTO_SEED?.trim().toLowerCase();
  if (explicitSeed === "true" || explicitSeed === "1") return true;
  if (explicitSeed === "false" || explicitSeed === "0") return false;

  // 仅在显式恢复启动自动 setup 时沿用旧的空库自动播种行为。
  return shouldAutoSetupDatabase();
}

function normalizeParams(params: DatabaseValue[]): DatabaseValue[] {
  return params.map((value) => {
    if (value === undefined) {
      return null;
    }
    if (typeof value === "boolean") {
      return value ? 1 : 0;
    }
    if (value instanceof Date) {
      return value.toISOString();
    }
    return value;
  });
}

function toRunResult(result: ResultSet): DatabaseRunResult {
  return {
    changes: result.rowsAffected,
    rowsAffected: result.rowsAffected,
    lastInsertRowid: result.lastInsertRowid
  };
}

function sqlSnippet(sql: string): string {
  return sql.replace(/\s+/g, " ").trim().slice(0, 1200);
}

async function executeSql(executor: QueryExecutor, sql: string, params?: DatabaseValue[]) {
  try {
    return await executor.execute(
      params
        ? {
            sql,
            args: normalizeParams(params)
          }
        : sql
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(`${message}\nSQL: ${sqlSnippet(sql)}`, { cause: error });
  }
}

async function executeMultipleSql(executor: QueryExecutor, sql: string) {
  try {
    await executor.executeMultiple(sql);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(`${message}\nSQL: ${sqlSnippet(sql)}`, { cause: error });
  }
}

function wrapQueryExecutor(executor: QueryExecutor): Omit<Database, "transaction"> {
  return {
    exec(sql) {
      return executeMultipleSql(executor, sql);
    },

    prepare(sql) {
      return {
        all(...params) {
          return executeSql(executor, sql, params).then((result) => result.rows as DatabaseRow[]);
        },

        get(...params) {
          return executeSql(executor, sql, params).then((result) => result.rows[0] as DatabaseRow | undefined);
        },

        run(...params) {
          return executeSql(executor, sql, params).then(toRunResult);
        }
      };
    }
  };
}

function wrapTransactionExecutor(executor: TransactionExecutor): Database {
  return {
    ...wrapQueryExecutor(executor),
    async transaction() {
      throw new Error("嵌套数据库事务暂不支持");
    }
  };
}

export function createDatabase(config: DatabaseConfig = resolveDatabaseConfig()): Database {
  const client = createClient({
    url: config.url,
    authToken: config.authToken
  });

  return {
    ...wrapQueryExecutor(client),
    async transaction(work) {
      const transaction = (await client.transaction("write")) as unknown as TransactionExecutor;
      try {
        const result = await work(wrapTransactionExecutor(transaction));
        await transaction.commit();
        return result;
      } catch (error) {
        await transaction.rollback().catch(() => undefined);
        throw error;
      }
    }
  };
}

export function createReadyDatabase(database: Database, ready: Promise<unknown>): Database {
  const wait = async () => {
    await ready;
  };

  return {
    async exec(sql) {
      await wait();
      return database.exec(sql);
    },

    prepare(sql) {
      const statement = database.prepare(sql);
      return {
        async all(...params) {
          await wait();
          return statement.all(...params);
        },
        async get(...params) {
          await wait();
          return statement.get(...params);
        },
        async run(...params) {
          await wait();
          return statement.run(...params);
        }
      };
    },

    async transaction(work) {
      await wait();
      return database.transaction(work);
    }
  };
}
