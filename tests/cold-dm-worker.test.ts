import { describe, expect, it, vi, afterEach } from "vitest";
import type Database from "better-sqlite3";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import {
  openWorkerDb,
  selectEligible,
  processInvitation,
  runWorker,
} from "@/scripts/cold-dm-worker";
import type { Store } from "@/lib/store";

const NOW = new Date("2026-12-16T12:00:00.000Z");
const DAY_MS = 86_400_000;
const ago = (days: number) => new Date(NOW.getTime() - days * DAY_MS);

let dbHandles: Database.Database[] = [];
let tempDirs: string[] = [];

afterEach(() => {
  for (const db of dbHandles) {
    try { db.close(); } catch { /* ignore */ }
  }
  dbHandles = [];
  for (const dir of tempDirs) {
    try { fs.rmSync(dir, { recursive: true, force: true }); } catch { /* ignore */ }
  }
  tempDirs = [];
});

/**
 * Ouvre une base SQLite jetable dans un dossier temporaire isolé.
 * Chaque test dispose de sa propre base vierge ; rien n'est écrit dans
 * data/poc.db ni dans backups/.
 */
function createTempDb(): { db: Database.Database; store: Store; dbPath: string } {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "cold-dm-test-"));
  const dbPath = path.join(dir, "test.db");
  const { db, store } = openWorkerDb(dbPath);
  dbHandles.push(db);
  tempDirs.push(dir);
  return { db, store, dbPath };
}

/** Insère directement une ligne (contourne la validation métier pour tester le filtre). */
function insertInvitation(
  db: Database.Database,
  fields: {
    username?: string;
    message?: string;
    status?: string;
    sent_at?: string | null;
    created_at?: string;
  },
): number {
  const info = db.prepare(
    `INSERT INTO invitations (campaign, username, message, status, created_at, sent_at)
     VALUES ('Test', ?, ?, ?, ?, ?)`
  ).run(
    fields.username ?? "user",
    fields.message ?? "Bonjour user, proposition Wayo Ads ?",
    fields.status ?? "ready",
    fields.created_at ?? NOW.toISOString(),
    fields.sent_at ?? null,
  );
  return Number(info.lastInsertRowid);
}

/** Retourne les événements journalisés pour une invitation, dans l'ordre. */
function eventsOf(
  db: Database.Database,
  invitationId: number,
): { action: string; before_json: string; created_at: string }[] {
  return db
    .prepare(
      "SELECT action, before_json, created_at FROM invitation_events WHERE invitation_id = ? ORDER BY id ASC",
    )
    .all(invitationId) as { action: string; before_json: string; created_at: string }[];
}

describe("cold-dm-worker — règles de sélection des éligibles (selectEligible)", () => {
  it("ne sélectionne que les lignes status='ready' avec un username normalisé valide", () => {
    const { db, store } = createTempDb();
    insertInvitation(db, { username: "alice", status: "ready" });
    insertInvitation(db, { username: "bob", status: "skipped" });
    insertInvitation(db, { username: "charlie", status: "sent" });
    insertInvitation(db, { username: "dora", status: "replied" });
    insertInvitation(db, { username: "Eve", status: "ready" }); // majuscule → invalide / non normalisé

    const eligible = selectEligible(db, NOW, 50);
    expect(eligible.map((i) => i.username)).toEqual(["alice"]);
    expect(store.listInvitations()).toHaveLength(5); // rien n'a été modifié
  });

  it("exclut un compte présent dans une ligne opted_out (même si une autre ligne est ready)", () => {
    const { db } = createTempDb();
    insertInvitation(db, { username: "bob", status: "opted_out" });
    insertInvitation(db, { username: "bob", status: "ready", message: "Bonjour bob, proposition Wayo Ads ?" });

    const eligible = selectEligible(db, NOW, 50);
    expect(eligible.map((i) => i.username)).toEqual([]);
  });

  it("exclut un compte contacté (sent/replied) il y a moins de 30 jours", () => {
    const { db } = createTempDb();
    insertInvitation(db, { username: "charlie", status: "sent", sent_at: ago(10).toISOString() });
    insertInvitation(db, { username: "charlie", status: "ready", message: "Bonjour charlie, proposition Wayo Ads ?" });

    const eligible = selectEligible(db, NOW, 50);
    expect(eligible.map((i) => i.username)).toEqual([]);
  });

  it("réintègre un compte dont le dernier contact a plus de 30 jours", () => {
    const { db } = createTempDb();
    insertInvitation(db, { username: "dora", status: "sent", sent_at: ago(31).toISOString() });
    insertInvitation(db, { username: "dora", status: "ready", message: "Bonjour dora, proposition Wayo Ads ?" });

    const eligible = selectEligible(db, NOW, 50);
    expect(eligible.map((i) => i.username)).toEqual(["dora"]);
  });

  it("ignore les messages vides, trop courts / salutation seule et username invalide", () => {
    const { db } = createTempDb();
    insertInvitation(db, { username: "eve", status: "ready", message: "Bonjour" }); // salutation seule
    insertInvitation(db, { username: "frank", status: "ready", message: "   " }); // vide
    insertInvitation(db, { username: "Bad Name", status: "ready", message: "Bonjour Bad Name, proposition Wayo Ads ?" }); // invalide
    insertInvitation(db, { username: "grace", status: "ready", message: "Bonjour grace, proposition Wayo Ads ?" });

    const eligible = selectEligible(db, NOW, 50);
    expect(eligible.map((i) => i.username)).toEqual(["grace"]);
  });

  it("respecte la limite --limit sur le nombre d'éligibles retenus", () => {
    const { db } = createTempDb();
    insertInvitation(db, { username: "a", status: "ready" });
    insertInvitation(db, { username: "b", status: "ready" });
    insertInvitation(db, { username: "c", status: "ready" });

    const selected = selectEligible(db, NOW, 2);
    expect(selected).toHaveLength(2);
    expect(selected.map((i) => i.username)).toEqual(["a", "b"]);
  });
});

describe("cold-dm-worker — garde-fous d'exécution (runWorker)", () => {
  it("--dry-run : sélectionne sans modifier la base ni appeler l'exécuteur", async () => {
    const { db, store } = createTempDb();
    insertInvitation(db, { username: "alice", status: "ready" });
    const runner = vi.fn(async () => ({ ok: true }));

    const summary = await runWorker({ deps: { db, store }, limit: 10, dryRun: true, runner, now: NOW });

    expect(summary.dryRun).toBe(true);
    expect(summary.processed).toBe(1);
    expect(runner).not.toHaveBeenCalled();
    expect(store.getInvitation(1)?.status).toBe("ready");
    expect(store.getInvitation(1)?.opened_at).toBeNull();
    expect(eventsOf(db, 1)).toHaveLength(0);
  });

  it("--dry-run n'écrit aucun événement dans invitation_events", async () => {
    const { db, store } = createTempDb();
    insertInvitation(db, { username: "bob", status: "ready" });
    const runner = vi.fn(async () => ({ ok: true }));

    await runWorker({ deps: { db, store }, limit: 10, dryRun: true, runner, now: NOW });

    expect(
      db.prepare("SELECT COUNT(*) AS n FROM invitation_events").get() as { n: number },
    ).toMatchObject({ n: 0 });
    expect(store.listInvitations()[0]?.status).toBe("ready");
  });

  it("respecte --limit sur le nombre d'invitations traitées", async () => {
    const { db, store } = createTempDb();
    insertInvitation(db, { username: "a", status: "ready" });
    insertInvitation(db, { username: "b", status: "ready" });
    insertInvitation(db, { username: "c", status: "ready" });
    const runner = vi.fn(async () => ({ ok: true }));

    const summary = await runWorker({ deps: { db, store }, limit: 2, runner, now: NOW });

    expect(summary.processed).toBe(2);
    expect(summary.sent).toBe(2);
    expect(runner).toHaveBeenCalledTimes(2);
    const statuses = db.prepare("SELECT status FROM invitations ORDER BY id ASC").all() as { status: string }[];
    expect(statuses.map((s) => s.status)).toEqual(["sent", "sent", "ready"]);
  });

  it("s'arrête immédiatement sur un blocage exécuteur (code 'blocked')", async () => {
    const { db, store } = createTempDb();
    insertInvitation(db, { username: "a", status: "ready" });
    insertInvitation(db, { username: "b", status: "ready" });
    const runner = vi.fn(async () => ({ ok: false, code: "blocked", error: "maintenance" }));

    const summary = await runWorker({ deps: { db, store }, limit: 10, runner, now: NOW });

    expect(summary.stopped).toBe(true);
    expect(summary.stoppedReason).toBe("maintenance");
    expect(summary.sent).toBe(0);
    expect(runner).toHaveBeenCalledTimes(1);
    const statuses = db.prepare("SELECT status FROM invitations ORDER BY id ASC").all() as { status: string }[];
    expect(statuses.map((s) => s.status)).toEqual(["opened", "ready"]);
  });

  it("s'arrête proprement si l'exécuteur lève une exception", async () => {
    const { db, store } = createTempDb();
    insertInvitation(db, { username: "a", status: "ready" });
    insertInvitation(db, { username: "b", status: "ready" });
    const runner = vi.fn(async () => {
      throw new Error("crash");
    });

    const summary = await runWorker({ deps: { db, store }, limit: 10, runner, now: NOW });

    expect(summary.stopped).toBe(true);
    expect(summary.processed).toBe(1);
  });

  it("sans exécuteur configuré, le worker est bloquant et n'envoie rien", async () => {
    const { db, store } = createTempDb();
    insertInvitation(db, { username: "alice", status: "ready" });

    const summary = await runWorker({ deps: { db, store }, limit: 10, now: NOW });

    expect(summary.stopped).toBe(true);
    expect(summary.sent).toBe(0);
    expect(store.getInvitation(1)?.status).toBe("opened");
  });

  it("échec non-bloquant de l'exécuteur → unreachable avec error_message (pas d'arrêt)", async () => {
    const { db, store } = createTempDb();
    insertInvitation(db, { username: "bob", status: "ready" });
    const runner = vi.fn(async () => ({ ok: false, code: "api_error", error: "compte injoignable" }));

    const summary = await runWorker({ deps: { db, store }, limit: 10, runner, now: NOW });

    expect(summary.stopped).toBe(false);
    expect(summary.failed).toBe(1);
    expect(store.getInvitation(1)?.status).toBe("unreachable");
    expect(store.getInvitation(1)?.error_message).toBe("compte injoignable");
  });
});

describe("cold-dm-worker — transitions d'état et invitation_events", () => {
  it("passe ready → opened (avec opened_at) dès le démarrage du traitement", async () => {
    const { db, store } = createTempDb();
    const id = insertInvitation(db, { username: "alice", status: "ready" });
    const runner = vi.fn(async () => ({ ok: true }));

    await runWorker({ deps: { db, store }, limit: 10, runner, now: NOW });

    const inv = store.getInvitation(id);
    expect(inv?.status).toBe("sent");
    expect(inv?.opened_at).toBe(NOW.toISOString());
    const evs = eventsOf(db, id);
    expect(evs.map((e) => e.action)).toEqual(["opened", "sent"]);
    expect(JSON.parse(evs[0].before_json).status).toBe("ready");
    expect(evs[0].created_at).toBe(NOW.toISOString());
  });

  it("passe opened → sent (sent_at renseigné, error_message nul) quand l'exécuteur réussit", async () => {
    const { db, store } = createTempDb();
    const id = insertInvitation(db, { username: "alice", status: "ready" });
    const runner = vi.fn(async () => ({ ok: true }));

    await runWorker({ deps: { db, store }, limit: 10, runner, now: NOW });

    const inv = store.getInvitation(id);
    expect(inv?.status).toBe("sent");
    expect(inv?.sent_at).toBe(NOW.toISOString());
    expect(inv?.error_message).toBeNull();
    const evs = eventsOf(db, id);
    expect(evs.map((e) => e.action)).toEqual(["opened", "sent"]);
    expect(JSON.parse(evs[1].before_json).status).toBe("opened");
    expect(JSON.parse(evs[1].before_json).opened_at).toBe(NOW.toISOString());
  });

  it("passe opened → unreachable avec error_message quand l'exécuteur échoue", async () => {
    const { db, store } = createTempDb();
    const id = insertInvitation(db, { username: "bob", status: "ready" });
    const runner = vi.fn(async () => ({ ok: false, code: "api_error", error: "compte injoignable" }));

    await runWorker({ deps: { db, store }, limit: 10, runner, now: NOW });

    const inv = store.getInvitation(id);
    expect(inv?.status).toBe("unreachable");
    expect(inv?.error_message).toBe("compte injoignable");
    expect(inv?.sent_at).toBeNull();
    const evs = eventsOf(db, id);
    expect(evs.map((e) => e.action)).toEqual(["opened", "unreachable"]);
    expect(JSON.parse(evs[1].before_json).status).toBe("opened");
  });

  it("journalise une entrée cohérente à chaque étape pour préserver l'annulation", async () => {
    const { db, store } = createTempDb();
    const id = insertInvitation(db, { username: "carol", status: "ready" });
    const runner = vi.fn(async () => ({ ok: true }));

    await runWorker({ deps: { db, store }, limit: 10, runner, now: NOW });

    const evs = eventsOf(db, id);
    expect(evs).toHaveLength(2);
    expect(evs[0].action).toBe("opened");
    expect(evs[1].action).toBe("sent");
    // before_json de chaque événement reflète l'état AVANT l'action
    expect(JSON.parse(evs[0].before_json).status).toBe("ready");
    expect(JSON.parse(evs[1].before_json).status).toBe("opened");
    expect(JSON.parse(evs[1].before_json).opened_at).toBe(NOW.toISOString());
    // undone = 0 par défaut (pas encore annulé)
    expect(
      db.prepare("SELECT undone FROM invitation_events WHERE invitation_id = ?").all(id),
    ).toEqual([{ undone: 0 }, { undone: 0 }]);
  });

  it("l'annulation de la dernière action reste fonctionnelle après le worker", async () => {
    const { db, store } = createTempDb();
    const id = insertInvitation(db, { username: "dora", status: "ready" });
    const runner = vi.fn(async () => ({ ok: true }));

    await runWorker({ deps: { db, store }, limit: 10, runner, now: NOW });
    expect(store.getInvitation(id)?.status).toBe("sent");

    const undone = store.undoLast();
    expect(undone).toMatchObject({ ok: true });
    expect(store.getInvitation(id)?.status).toBe("opened");
    expect(store.getInvitation(id)?.sent_at).toBeNull();

    const undone2 = store.undoLast();
    expect(undone2).toMatchObject({ ok: true });
    expect(store.getInvitation(id)?.status).toBe("ready");
    expect(store.getInvitation(id)?.opened_at).toBeNull();
  });

  it("processInvitation ouvre puis marque envoyé ou injoignable (appel direct)", async () => {
    const { db, store } = createTempDb();
    const id = insertInvitation(db, { username: "alice", status: "ready" });
    const invitation = store.getInvitation(id)!;

    const success = await processInvitation(store, invitation, async () => ({ ok: true }), NOW);
    expect(success.outcome).toBe("sent");
    expect(store.getInvitation(id)?.status).toBe("sent");

    const id2 = insertInvitation(db, { username: "bob", status: "ready" });
    const invitation2 = store.getInvitation(id2)!;
    const failure = await processInvitation(
      store,
      invitation2,
      async () => ({ ok: false, code: "not_found", error: "utilisateur introuvable" }),
      NOW,
    );
    expect(failure.outcome).toBe("unreachable");
    expect(store.getInvitation(id2)?.status).toBe("unreachable");
    expect(store.getInvitation(id2)?.error_message).toBe("utilisateur introuvable");
  });
});


