#!/usr/bin/env node
/**
 * 将本地 SQLite 演示库的结构和数据一次性导入 Turso/libSQL。
 *
 * 用法：
 *   node scripts/import-sqlite-to-turso.mjs --reset
 *
 * 可选参数：
 *   --local=data/ifactory.sqlite
 *   --env=.env.local
 *   --batch=100
 *   --reset   删除目标库已有表/视图后重建。目标为 Turso 时该操作不可恢复。
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { DatabaseSync } from "node:sqlite";
import { createClient } from "@libsql/client";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(__dirname, "..");

function parseArgs(argv) {
  const args = {
    local: "data/ifactory.sqlite",
    envFile: ".env.local",
    batchSize: 100,
    reset: false
  };

  for (const arg of argv.slice(2)) {
    if (arg === "--reset") args.reset = true;
    else if (arg.startsWith("--local=")) args.local = arg.slice("--local=".length);
    else if (arg.startsWith("--env=")) args.envFile = arg.slice("--env=".length);
    else if (arg.startsWith("--batch=")) args.batchSize = Number(arg.slice("--batch=".length));
  }

  return args;
}

function loadEnvFile(file) {
  const absolute = path.isAbsolute(file) ? file : path.join(projectRoot, file);
  if (!fs.existsSync(absolute)) return;

  for (const line of fs.readFileSync(absolute, "utf8").split(/\r?\n/)) {
    const match = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (!match) continue;
    const [, key, rawValue] = match;
    if (process.env[key] !== undefined) continue;
    process.env[key] = rawValue.replace(/^(['"])(.*)\1$/, "$2");
  }
}

function quoteIdentifier(name) {
  return `"${String(name).replaceAll('"', '""')}"`;
}

function chunk(items, size) {
  const result = [];
  for (let i = 0; i < items.length; i += size) result.push(items.slice(i, i + size));
  return result;
}

function topologicalTableOrder(tableNames, parentMap) {
  const remaining = new Set(tableNames);
  const ordered = [];
  const visiting = new Set();

  function visit(table) {
    if (!remaining.has(table)) return;
    if (visiting.has(table)) {
      // 极少数循环外键场景退回字母序，避免导入脚本无法继续。
      ordered.push(...[...remaining].sort());
      remaining.clear();
      return;
    }

    visiting.add(table);
    for (const parent of parentMap.get(table) ?? []) {
      if (parent !== table && remaining.has(parent)) visit(parent);
    }
    visiting.delete(table);

    if (remaining.has(table)) {
      remaining.delete(table);
      ordered.push(table);
    }
  }

  for (const table of [...tableNames].sort()) visit(table);
  return ordered;
}

function localTableOrder(database, tableNames) {
  const parentMap = new Map();
  for (const table of tableNames) {
    const foreignKeys = database.prepare(`PRAGMA foreign_key_list(${quoteIdentifier(table)})`).all();
    parentMap.set(table, foreignKeys.map((fk) => fk.table));
  }
  return topologicalTableOrder(tableNames, parentMap);
}

async function remoteTableOrder(database, tableNames) {
  const parentMap = new Map();
  for (const table of tableNames) {
    const result = await database.execute(`PRAGMA foreign_key_list(${quoteIdentifier(table)})`);
    parentMap.set(table, result.rows.map((fk) => fk.table));
  }
  return topologicalTableOrder(tableNames, parentMap);
}

async function main() {
  const args = parseArgs(process.argv);
  loadEnvFile(args.envFile);

  const localPath = path.isAbsolute(args.local) ? args.local : path.join(projectRoot, args.local);
  if (!fs.existsSync(localPath)) {
    throw new Error(`本地 SQLite 文件不存在：${localPath}`);
  }

  const url = process.env.DATABASE_URL || process.env.TURSO_DATABASE_URL;
  const authToken = process.env.DATABASE_AUTH_TOKEN || process.env.TURSO_AUTH_TOKEN;
  if (!url) {
    throw new Error("未找到 DATABASE_URL 或 TURSO_DATABASE_URL，请先配置 .env.local。");
  }

  if (!args.reset) {
    console.log("当前为追加导入模式。若目标库已有数据，可能发生主键/唯一键冲突。");
    console.log("如需清空目标库后完整重建，请追加 --reset 参数。");
  }

  const local = new DatabaseSync(localPath, { readOnly: true });
  const remote = createClient({ url, authToken });

  try {
    console.log(`目标数据库：${new URL(url).host}`);
    await remote.execute("SELECT 1");

    if (args.reset) {
      console.log("清空目标库已有表和视图...");
      const existing = await remote.execute(
        "SELECT type, name FROM sqlite_master WHERE type IN ('table', 'view') AND name NOT LIKE 'sqlite_%'"
      );
      const views = existing.rows.filter((row) => row.type === "view").map((row) => row.name);
      const oldTables = existing.rows.filter((row) => row.type === "table").map((row) => row.name);
      const dropOrder = (await remoteTableOrder(remote, oldTables)).reverse();

      for (const name of views) {
        await remote.execute(`DROP VIEW IF EXISTS ${quoteIdentifier(name)}`);
      }
      for (const table of dropOrder) {
        await remote.execute(`DROP TABLE IF EXISTS ${quoteIdentifier(table)}`);
      }
    }

    const schemaObjects = local
      .prepare(
        `SELECT type, name, sql
         FROM sqlite_master
         WHERE sql IS NOT NULL
           AND name NOT LIKE 'sqlite_%'
         ORDER BY CASE type
           WHEN 'table' THEN 1
           WHEN 'index' THEN 2
           WHEN 'trigger' THEN 3
           ELSE 4
         END, name`
      )
      .all();

    console.log(`创建 ${schemaObjects.length} 个表、索引和触发器...`);
    for (const object of schemaObjects) {
      await remote.executeMultiple(object.sql);
    }

    const tableNames = local
      .prepare(
        `SELECT name FROM sqlite_master
         WHERE type = 'table'
           AND name NOT LIKE 'sqlite_%'
         ORDER BY name`
      )
      .all()
      .map((row) => row.name);
    const tables = localTableOrder(local, tableNames);

    let totalRows = 0;
    for (const table of tables) {
      const columns = local.prepare(`PRAGMA table_info(${quoteIdentifier(table)})`).all().map((column) => column.name);
      if (!columns.length) continue;

      const rows = local.prepare(`SELECT * FROM ${quoteIdentifier(table)}`).all();
      if (!rows.length) {
        console.log(`- ${table}: 0 行`);
        continue;
      }

      const columnList = columns.map(quoteIdentifier).join(", ");
      const placeholders = columns.map(() => "?").join(", ");
      const insertSql = `INSERT INTO ${quoteIdentifier(table)} (${columnList}) VALUES (${placeholders})`;

      for (const batchRows of chunk(rows, args.batchSize)) {
        const statements = batchRows.map((row) => ({
          sql: insertSql,
          args: columns.map((column) => {
            const value = row[column];
            return value === undefined ? null : value;
          })
        }));
        await remote.batch(statements, "write");
      }

      totalRows += rows.length;
      console.log(`- ${table}: ${rows.length} 行`);
    }

    console.log(`导入完成，共 ${totalRows} 行。`);
  } finally {
    local.close();
  }
}

main().catch((error) => {
  console.error("导入失败：", error);
  process.exitCode = 1;
});
