import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createDatabase, isLocalDatabaseUrl, resolveDatabaseConfig } from "../lib/database";
import { setupDatabase } from "../lib/db";

const args = new Set(process.argv.slice(2));
const reset = args.has("--reset");
const schemaOnly = args.has("--schema-only");

async function main() {
  if (args.has("--local")) {
    const localPath = path.join(process.cwd(), "data", "ifactory.sqlite");
    process.env.DATABASE_URL = pathToFileURL(localPath).href;
    process.env.DATABASE_AUTH_TOKEN = "";
  }

  const config = resolveDatabaseConfig();
  const local = isLocalDatabaseUrl(config.url);

  if (reset) {
    if (!local) {
      throw new Error("远程数据库不支持 --reset。请使用 npm run db:import:turso -- --reset 重建并导入数据。");
    }

    const dbPath = fileURLToPath(config.url);
    for (const suffix of ["", "-wal", "-shm"]) {
      fs.rmSync(`${dbPath}${suffix}`, { force: true });
    }
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
    console.log(`[db:seed] 已重置本地数据库：${dbPath}`);
  }

  if (local) {
    fs.mkdirSync(path.dirname(fileURLToPath(config.url)), { recursive: true });
  }

  const database = createDatabase(config);
  console.log(schemaOnly ? "[db:seed] 开始创建/更新表结构..." : "[db:seed] 开始初始化表结构和演示数据...");
  await setupDatabase(database, { seed: !schemaOnly });

  if (!schemaOnly) {
    const counts = await Promise.all(
      (["devices", "mes_products", "mes_work_orders", "erp_items", "erp_sales_orders", "erp_purchase_orders"] as const).map(
        async (table) => {
          const row = (await database.prepare(`SELECT COUNT(*) AS count FROM ${table}`).get()) as { count: number | bigint };
          return [table, Number(row.count)] as const;
        }
      )
    );

    console.log("[db:seed] 初始化完成：");
    for (const [table, count] of counts) {
      console.log(`  - ${table}: ${count}`);
    }
  } else {
    console.log("[db:seed] 表结构初始化完成。");
  }
}

main().catch((error) => {
  console.error("[db:seed] 执行失败：", error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
