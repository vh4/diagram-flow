import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { createDb } from "./client";

const here = path.dirname(fileURLToPath(import.meta.url));
const rootEnv = path.resolve(here, "../../../.env");
if (existsSync(rootEnv)) process.loadEnvFile(rootEnv);

const connectionString = process.env.DATABASE_URL;
if (!connectionString) {
  console.error("DATABASE_URL is required to run migrations.");
  process.exit(1);
}

const { db, pool } = createDb(connectionString, 2);
const migrationsFolder = path.resolve(here, "../migrations");

try {
  await migrate(db, { migrationsFolder });
  console.log("Database migrations applied.");
} finally {
  await pool.end();
}
