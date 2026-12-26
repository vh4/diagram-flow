import { createDb } from "@wb/db";
import { env } from "./env";

export const { db, pool } = createDb(env.databaseUrl, env.databasePoolMax);
