import { existsSync } from "node:fs";
import { buildApp } from "./app.ts";
import { openDb } from "./db.ts";
import { geminiExtractor } from "./gemini.ts";
import { ruleBasedExtractor } from "./rules.ts";

if (existsSync(".env")) process.loadEnvFile(".env");

const db = openDb(process.env.DATABASE_PATH || "./edulens.db");
const apiKey = process.env.GEMINI_API_KEY;
const extractor = apiKey ? geminiExtractor(apiKey, process.env.GEMINI_MODEL || undefined) : ruleBasedExtractor;
const app = buildApp(db, extractor, { logger: true });
app.log.info(`Extracting with ${apiKey ? "Gemini" : "built-in rules"}`);

await app.listen({ port: Number(process.env.PORT || 3000), host: "127.0.0.1" });
