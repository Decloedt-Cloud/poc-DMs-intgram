import Database from "better-sqlite3";
import fs from "node:fs";
import path from "node:path";
import { openStore, type Store } from "./store";

let cached: Store | null = null;

/**
 * Base SQLite partagée par les routes et le worker : data/poc.db par défaut.
 * POC_DB_PATH permet de pointer ailleurs (les tests utilisent ':memory:').
 */
export function getStore(): Store {
  if (cached) return cached;

  const file =
    process.env.POC_DB_PATH ?? path.join(process.cwd(), "data", "poc.db");
  if (file !== ":memory:") {
    fs.mkdirSync(path.dirname(file), { recursive: true });
  }

  cached = openStore(new Database(file));
  return cached;
}
