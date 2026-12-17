#!/usr/bin/env tsx
// Cold DM worker : sélectionne les invitations éligibles et les traite une par une
// via un exécuteur d'envoi isolé et configurable.
//
// Toutes les transitions de statut passent par `store.transition` et sont
// journalisées dans `invitation_events`, donc le bouton « Annuler la dernière
// action » de l'interface reste fonctionnel après une exécution du worker.
//
// Usage :
//   npx tsx scripts/cold-dm-worker.ts --dry-run --limit 10
//   COLD_DM_RUNNER="node scripts/dm-runner.js" npx tsx scripts/cold-dm-worker.ts --limit 20 --delay 2
//   npx tsx scripts/cold-dm-worker.ts --runner "node scripts/dm-runner.js" --limit 5 --delay 3
//
// Sortie : lignes de journal sur stdout. Code de sortie 1 si le worker s'est
// arrêté immédiatement sur un blocage de l'exécuteur, 0 sinon.

import Database from "better-sqlite3";
import path from "node:path";
import { openStore, type Store, type Invitation, CONTACT_WINDOW_DAYS } from "../lib/store";
import { validateMessage } from "../lib/invitations";
import { normalizeUsername } from "../lib/username";

export const DAY_MS = 86_400_000;

export type RunnerResult =
  | { ok: true }
  | { ok: false; code?: string; error?: string };

export type Runner = (payload: {
  id: number;
  username: string;
  message: string;
  campaign: string;
}) => Promise<RunnerResult>;

export type WorkerOptions = {
  dbPath?: string;
  limit?: number;
  delay?: number;
  dryRun?: boolean;
  runner?: Runner;
  runnerCommand?: string;
  now?: Date;
  onLog?: (message: string) => void;
};

export type WorkerSummary = {
  selected: number;
  processed: number;
  sent: number;
  failed: number;
  stopped: boolean;
  stoppedReason?: string;
  dryRun: boolean;
};

const CRITICAL_CODES = new Set([
  "blocked",
  "runner_error",
  "runner_spawn_error",
  "invalid_runner_output",
]);

function defaultDbPath(): string {
  return process.env.POC_DB_PATH ?? path.join(process.cwd(), "data", "poc.db");
}

export function openWorkerDb(dbPath: string): { db: Database.Database; store: Store } {
  const db = new Database(dbPath);
  const store = openStore(db);
  return { db, store };
}

function cutoffDate(now: Date): string {
  return new Date(now.getTime() - CONTACT_WINDOW_DAYS * DAY_MS).toISOString();
}

export function selectEligible(
  db: Database.Database,
  now: Date,
  limit: number,
): Invitation[] {
  const cutoff = cutoffDate(now);
  const rows = db
    .prepare(
      `
      SELECT * FROM invitations
      WHERE status = 'ready'
        AND username NOT IN (SELECT username FROM invitations WHERE status = 'opted_out')
        AND NOT EXISTS (
          SELECT 1 FROM invitations AS recent
          WHERE recent.username = invitations.username
            AND recent.status IN ('sent', 'replied')
            AND recent.sent_at >= ?
        )
      ORDER BY id ASC
      LIMIT ?
      `,
    )
    .all(cutoff, limit) as Invitation[];

  return rows.filter((row) => {
    const name = normalizeUsername(row.username);
    if (!name.ok || name.username !== row.username) return false;
    return validateMessage(row.message, row.username).ok;
  });
}

export async function processInvitation(
  store: Store,
  invitation: Invitation,
  runner: Runner,
  now: Date,
): Promise<{ outcome: "sent" | "unreachable" | "blocked"; error?: string }> {
  store.transition(invitation.id, "opened", now);

  let result: RunnerResult;
  try {
    result = await runner({
      id: invitation.id,
      username: invitation.username,
      message: invitation.message,
      campaign: invitation.campaign,
    });
  } catch (err) {
    return {
      outcome: "blocked",
      error: err instanceof Error ? err.message : String(err ?? "erreur exécuteur"),
    };
  }

  if (!result.ok && CRITICAL_CODES.has(result.code ?? "")) {
    return { outcome: "blocked", error: result.error };
  }

  if (!result.ok) {
    store.transition(invitation.id, "unreachable", now, {
      errorMessage:
        result.error ??
        `Échec de l'envoi${result.code ? ` (${result.code})` : ""}`,
    });
    return { outcome: "unreachable", error: result.error };
  }

  store.transition(invitation.id, "sent", now, { errorMessage: null });
  return { outcome: "sent" };
}

function defaultRunner(): Runner {
  return async () => ({
    ok: false,
    code: "blocked",
    error:
      "Aucun exécuteur d'envoi configuré. Utilisez --runner ou COLD_DM_RUNNER (ex. `node scripts/dm-runner.js`).",
  });
}

export function makeShellRunner(command: string): Runner {
  return async (payload) => {
    const { spawn } = await import("node:child_process");
    return new Promise<RunnerResult>((resolve) => {
      let stdout = "";
      let stderr = "";
      const child = spawn(command, [], { shell: true, stdio: ["pipe", "pipe", "pipe"] });
      child.stdout.on("data", (chunk) => (stdout += chunk.toString()));
      child.stderr.on("data", (chunk) => (stderr += chunk.toString()));
      child.stdin.write(JSON.stringify(payload));
      child.stdin.end();
      child.on("close", (code) => {
        const exitCode = code ?? -1;
        if (exitCode !== 0) {
          resolve({
            ok: false,
            code: "runner_error",
            error: stderr.trim() || `processus quitté avec le code ${exitCode}`,
          });
          return;
        }
        try {
          resolve(JSON.parse(stdout) as RunnerResult);
        } catch {
          resolve({
            ok: false,
            code: "invalid_runner_output",
            error: stdout.trim() || stderr.trim(),
          });
        }
      });
      child.on("error", (err) => {
        resolve({ ok: false, code: "runner_spawn_error", error: err.message });
      });
    });
  };
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function logMessage(options: WorkerOptions, message: string): void {
  options.onLog?.(message);
  console.log(message);
}

function printHelp(): void {
  console.log(`
Utilisation : npx tsx scripts/cold-dm-worker.ts [options]

Options :
  --limit N        Nombre maximum d'invitations traitées par exécution (défaut : 50).
  --delay N        Pause en secondes entre deux traitements (défaut : 0).
  --dry-run        Simulation : sélectionne et affiche sans modifier la base ni appeler l'exécuteur.
  --runner CMD     Commande shell de l'exécuteur d'envoi (payload JSON sur stdin).
  --db CHEMIN      Chemin de la base SQLite (défaut : data/poc.db ou POC_DB_PATH).
  --help           Affiche cette aide.

Variables d'environnement :
  COLD_DM_RUNNER   Commande shell de l'exécuteur d'envoi (équivalent à --runner).
  POC_DB_PATH      Chemin de la base SQLite.

L'exécuteur reçoit { id, username, message, campaign } sur stdin et doit répondre
par un JSON : { "ok": true } ou { "ok": false, "code": "...", "error": "..." }.
Le code "blocked" (ou un crash) arrête immédiatement la boucle.

Par défaut (aucun exécuteur) le worker est bloquant : rien n'est envoyé.
`.trim());
}

export async function main(argv: string[]): Promise<number> {
  const options: WorkerOptions = {};

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--help" || arg === "-h") {
      printHelp();
      return 0;
    }
    if (arg === "--dry-run") {
      options.dryRun = true;
      continue;
    }
    if (arg === "--limit" || arg === "--delay" || arg === "--runner" || arg === "--db") {
      const value = argv[++i];
      if (value === undefined) {
        console.error(`Argument manquant pour ${arg}.`);
        return 2;
      }
      if (arg === "--limit") options.limit = Number(value);
      else if (arg === "--delay") options.delay = Number(value);
      else if (arg === "--runner") options.runnerCommand = value;
      else options.dbPath = value;
      continue;
    }
    if (arg.startsWith("--") && arg.includes("=")) {
      const [key, value] = arg.slice(2).split("=");
      if (key === "limit") options.limit = Number(value);
      else if (key === "delay") options.delay = Number(value);
      else if (key === "runner") options.runnerCommand = value;
      else if (key === "db") options.dbPath = value;
      else if (key === "dry-run") options.dryRun = value !== "false";
      continue;
    }
    console.error(`Argument inconnu : ${arg}`);
    return 2;
  }

  if (!options.runner && !options.runnerCommand) {
    const envRunner = process.env.COLD_DM_RUNNER;
    if (envRunner) options.runnerCommand = envRunner;
  }

  const summary = await runWorker(options);
  if (summary.stopped) return 1;
  return 0;
}

export async function runWorker(options: WorkerOptions & { deps?: { db: Database.Database; store: Store } }): Promise<WorkerSummary> {
  const limit = Math.max(0, options.limit ?? 50);
  const delayMs = Math.max(0, (options.delay ?? 0) * 1000);
  const dryRun = options.dryRun === true;
  const now = options.now ?? new Date();
  const log = (message: string) => logMessage(options, message);

  let ownedDb: Database.Database | null = null;
  let db: Database.Database;
  let store: Store;
  if (options.deps) {
    db = options.deps.db;
    store = options.deps.store;
  } else {
    const opened = openWorkerDb(options.dbPath ?? defaultDbPath());
    db = opened.db;
    store = opened.store;
    ownedDb = db;
  }

  let runner: Runner | undefined = options.runner;
  if (!runner && options.runnerCommand) {
    runner = makeShellRunner(options.runnerCommand);
  }
  runner = runner ?? defaultRunner();

  try {
    const selected = selectEligible(db, now, limit);
    log(
      `[cold-dm-worker] ${selected.length} invitation(s) éligible(s)` +
        `(limite ${limit})${dryRun ? " [dry-run]" : ""}`,
    );

    let processed = 0;
    let sent = 0;
    let failed = 0;
    let stopped = false;
    let stoppedReason: string | undefined;

    for (const invitation of selected) {
      processed += 1;

      if (dryRun) {
        log(`[cold-dm-worker] [dry-run] #${invitation.id} ${invitation.username} — serait traité`);
        continue;
      }

      const result = await processInvitation(store, invitation, runner, now);
      if (result.outcome === "sent") {
        sent += 1;
        log(`[cold-dm-worker] #${invitation.id} ${invitation.username} → envoyé`);
      } else if (result.outcome === "unreachable") {
        failed += 1;
        log(`[cold-dm-worker] #${invitation.id} ${invitation.username} → injoignable (${result.error ?? "-"})`);
      } else {
        stopped = true;
        stoppedReason = result.error ?? "blocage exécuteur";
        log(`[cold-dm-worker] #${invitation.id} ${invitation.username} → arrêt immédiat (${stoppedReason})`);
        break;
      }

      if (delayMs > 0 && processed < selected.length) {
        await sleep(delayMs);
      }
    }

    log(
      `[cold-dm-worker] terminé : ${processed}/${selected.length} traités, ${sent} envoyés, ${failed} échoués` +
        (stopped ? " — arrêté sur blocage" : ""),
    );

    return { selected: selected.length, processed, sent, failed, stopped, stoppedReason, dryRun };
  } finally {
    if (ownedDb) ownedDb.close();
  }
}

/** Point d'entrée CLI : détecté via `process.argv[1]` (fiable sous tsx, contrairement à `import.meta.main`). */
const IS_ENTRY = /[\\/]cold-dm-worker\.ts$/.test(process.argv[1] ?? "");

if (IS_ENTRY) {
  main(process.argv.slice(2)).then((exitCode) => process.exit(exitCode)).catch((err) => {
    console.error(`[cold-dm-worker] erreur fatale : ${err instanceof Error ? err.message : err}`);
    process.exit(1);
  });
}

