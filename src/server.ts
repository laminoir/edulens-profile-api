import { existsSync } from "node:fs";
import { buildApp } from "./app.ts";
import { openDb } from "./db.ts";
import { ruleBasedExtractor } from "./rules.ts";

if (existsSync(".env")) process.loadEnvFile(".env");

const db = openDb(process.env.DATABASE_PATH || "./edulens.db");
const app = buildApp(db, ruleBasedExtractor, { logger: true });

await app.listen({ port: Number(process.env.PORT || 3000), host: "127.0.0.1" });
