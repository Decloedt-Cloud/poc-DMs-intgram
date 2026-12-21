import type Database from "better-sqlite3";
import { randomUUID } from "node:crypto";
import { validateMessage } from "./invitations";
import { normalizeUsername } from "./username";

export const INVITATION_STATUSES = [
  "ready",
  "opened",
  "sent",
  "replied",
  "skipped",
  "unreachable",
  "opted_out",
] as const;
export type InvitationStatus = (typeof INVITATION_STATUSES)[number];

/** Délai pendant lequel un créateur déjà contacté ne peut pas être recontacté. */
export const CONTACT_WINDOW_DAYS = 30;
const DAY_MS = 86_400_000;

export type Invitation = {
  id: number;
  campaign: string;
  username: string;
  message: string;
  status: InvitationStatus;
  opened_at: string | null;
  sent_at: string | null;
  replied_at: string | null;
  note: string | null;
  error_message: string | null;
  created_at: string;
  source: "manual" | "api";
};

/** Actions de l'opérateur, et statuts d'origine acceptés pour chacune. */
export type InvitationAction = "opened" | "sent" | "replied" | "skipped" | "unreachable" | "opted_out";

const ACTION_FROM: Record<InvitationAction, readonly InvitationStatus[]> = {
  opened: ["ready"],
  sent: ["ready", "opened"],
  replied: ["sent"],
  skipped: ["ready", "opened"],
  unreachable: ["ready", "opened"],
  opted_out: ["ready", "opened", "sent", "replied", "skipped", "unreachable"],
};

export type CreateRejectReason =
  | "invalid_username"
  | "empty_message"
  | "too_long"
  | "greeting_only"
  | "queued"
  | "contacted_recently"
  | "opted_out";

export type CreateResult =
  | { ok: true; id: number; username: string; already?: boolean }
  | { ok: false; input: string; reason: CreateRejectReason };

export type TransitionResult =
  | { ok: true; invitation: Invitation; batch: string }
  | { ok: false; reason: "not_found" | "invalid_transition" };

export type UndoResult = { ok: true; batch: string; invitations: Invitation[] } | { ok: false; reason: "nothing_to_undo" };

export type Stats = {
  sentToday: number;
  contacted: number;
  replied: number;
  /** Pourcentage de réponses parmi les créateurs contactés (0 si aucun). */
  replyRate: number;
};

const SCHEMA = `
CREATE TABLE IF NOT EXISTS invitations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  campaign TEXT NOT NULL DEFAULT 'Campagne',
  username TEXT NOT NULL,
  message TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('ready','opened','sent','replied','skipped','unreachable','opted_out')),
  opened_at TEXT,
  sent_at TEXT,
  replied_at TEXT,
  note TEXT,
  error_message TEXT,
  created_at TEXT NOT NULL,
  source TEXT NOT NULL DEFAULT 'manual'
);

CREATE INDEX IF NOT EXISTS idx_invitations_status ON invitations (status, id);
CREATE INDEX IF NOT EXISTS idx_invitations_user ON invitations (username, status);

-- Journal des actions : sert à « Annuler la dernière action ». before_json = état avant l'action.
CREATE TABLE IF NOT EXISTS invitation_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  batch TEXT NOT NULL,
  invitation_id INTEGER NOT NULL REFERENCES invitations(id),
  action TEXT NOT NULL,
  before_json TEXT NOT NULL,
  undone INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);
`;

/** Tables de l'intégration Meta, supprimées sans toucher à l'historique des envois. */
const TOKEN_TABLES = ["connection", "pending_connections", "inbound_signals"];
const ARCHIVED_TABLES: [string, string][] = [
  ["invitations", "legacy_invitations"],
  ["dm_history", "legacy_dm_history"],
  ["manual_dm", "legacy_manual_dm"],
  ["outreach_attempts", "legacy_outreach_attempts"],
];

function tableExists(db: Database.Database, name: string): boolean {
  return !!db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(name);
}

function columnNames(db: Database.Database, table: string): string[] {
  return (db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[]).map((c) => c.name);
}

/**
 * Migration sans perte : l'ancienne table `invitations` (Meta) est archivée en `legacy_invitations`,
 * l'historique des envois est renommé en `legacy_*`, et les tokens sont supprimés.
 * Idempotent : peut être relancée sans effet.
 */
export function migrateLegacy(db: Database.Database): void {
  db.transaction(() => {
    if (tableExists(db, "invitations") && columnNames(db, "invitations").includes("messaging_id")) {
      db.exec("ALTER TABLE invitations RENAME TO legacy_invitations");
    }
    for (const table of TOKEN_TABLES) {
      db.exec(`DROP TABLE IF EXISTS ${table}`);
    }
    for (const [from, to] of ARCHIVED_TABLES) {
      if (from !== "invitations" && tableExists(db, from) && !tableExists(db, to)) {
        db.exec(`ALTER TABLE ${from} RENAME TO ${to}`);
      }
    }
  })();
}

/**
 * S'assure que les colonnes de suivi (`error_message`, `sent_at`, `opened_at`)
 * existent sur `invitations`. Idempotent : n'ajoute que les colonnes manquantes,
 * préserve toutes les lignes existantes et n'archive ni ne supprime rien.
 * Les tables `legacy_*` ne sont pas touchées.
 */
function ensureInvitationColumns(db: Database.Database): void {
  if (!tableExists(db, "invitations")) return;
  const existing = columnNames(db, "invitations");
  for (const col of ["error_message", "sent_at", "opened_at"]) {
    if (!existing.includes(col)) {
      db.exec(`ALTER TABLE invitations ADD COLUMN ${col} TEXT`);
    }
  }
  if (!existing.includes("source")) {
    db.exec("ALTER TABLE invitations ADD COLUMN source TEXT NOT NULL DEFAULT 'manual'");
    db.exec("UPDATE invitations SET source = 'api' WHERE campaign = 'Wayo Ads'");
  }
}

function snapshotOf(row: Invitation): Record<string, unknown> {
  return {
    status: row.status,
    opened_at: row.opened_at,
    sent_at: row.sent_at,
    replied_at: row.replied_at,
    note: row.note,
    error_message: row.error_message,
  };
}

export function openStore(db: Database.Database) {
  migrateLegacy(db);
  ensureInvitationColumns(db);
  db.exec(SCHEMA);

  const getRow = db.prepare("SELECT * FROM invitations WHERE id = ?");

  function hasStatus(username: string, statuses: readonly string[]): boolean {
    const marks = statuses.map(() => "?").join(",");
    return !!db
      .prepare(`SELECT 1 FROM invitations WHERE username = ? AND status IN (${marks}) LIMIT 1`)
      .get(username, ...statuses);
  }

  function contactedRecently(username: string, now: Date): boolean {
    const cutoff = new Date(now.getTime() - CONTACT_WINDOW_DAYS * DAY_MS).toISOString();
    return !!db
      .prepare(
        "SELECT 1 FROM invitations WHERE username = ? AND status IN ('sent','replied') AND sent_at >= ? LIMIT 1",
      )
      .get(username, cutoff);
  }

  /** Ajoute des invitations. Chaque ligne est vérifiée : nom, message, opted_out, doublon, délai de 30 jours. */
  function createInvitations(
    items: { raw: string; message: string }[],
    campaign: string,
    now: Date,
    source: "manual" | "api" = "manual",
  ): CreateResult[] {
    const insert = db.prepare(
      "INSERT INTO invitations (campaign, username, message, status, created_at, source) VALUES (?, ?, ?, 'ready', ?, ?)",
    );
    const createdAt = now.toISOString();
    return db.transaction((): CreateResult[] =>
      items.map((item) => {
        const name = normalizeUsername(item.raw);
        if (!name.ok) return { ok: false, input: item.raw, reason: "invalid_username" };
        const username = name.username;

        const check = validateMessage(item.message, username);
        if (!check.ok) {
          const reason = check.reason === "empty" ? "empty_message" : check.reason;
          return { ok: false, input: item.raw, reason };
        }
        if (hasStatus(username, ["opted_out"])) return { ok: false, input: item.raw, reason: "opted_out" };
        if (contactedRecently(username, now)) return { ok: false, input: item.raw, reason: "contacted_recently" };
        const queued = db
          .prepare("SELECT id FROM invitations WHERE username = ? AND status IN ('ready', 'opened') ORDER BY id ASC LIMIT 1")
          .get(username) as { id: number } | undefined;
        if (queued) {
          if (source === "api") {
            db.prepare("UPDATE invitations SET source = 'api' WHERE id = ? AND status = 'ready'").run(queued.id);
          }
          return { ok: true, id: queued.id, username, already: true };
        }

        const info = insert.run(campaign, username, item.message, createdAt, source);
        return { ok: true, id: Number(info.lastInsertRowid), username };
      }),
    )();
  }

  /** Applique une action, journalisée pour pouvoir être annulée. Un opt-out touche toutes les lignes du créateur. */
  function transition(
    id: number,
    action: InvitationAction,
    now: Date,
    options: { errorMessage?: string | null; note?: string } = {},
  ): TransitionResult {
    return db.transaction((): TransitionResult => {
      const row = getRow.get(id) as Invitation | undefined;
      if (!row) return { ok: false, reason: "not_found" };
      if (!ACTION_FROM[action].includes(row.status)) return { ok: false, reason: "invalid_transition" };

      const batch = randomUUID();
      const ts = now.toISOString();
      const targets = action === "opted_out"
        ? (db
            .prepare("SELECT * FROM invitations WHERE username = ? AND status != 'opted_out'")
            .all(row.username) as Invitation[])
        : [row];

      const log = db.prepare(
        "INSERT INTO invitation_events (batch, invitation_id, action, before_json, created_at) VALUES (?, ?, ?, ?, ?)",
      );
      const update = db.prepare(
        "UPDATE invitations SET status = ?, opened_at = ?, sent_at = ?, replied_at = ?, note = ?, error_message = ? WHERE id = ?",
      );

      for (const target of targets) {
        log.run(batch, target.id, action, JSON.stringify(snapshotOf(target)), ts);
        const next = { ...target };
        next.status = action === "opted_out" ? "opted_out" : (action as InvitationStatus);
        if (action === "opened") next.opened_at = ts;
        if (action === "sent") next.sent_at = ts;
        if (action === "replied") next.replied_at = ts;
        if (target.id === id && options.note !== undefined) next.note = options.note;
        if (target.id === id && options.errorMessage !== undefined) next.error_message = options.errorMessage;
        update.run(next.status, next.opened_at, next.sent_at, next.replied_at, next.note, next.error_message, target.id);
      }

      return { ok: true, invitation: getRow.get(id) as Invitation, batch };
    })();
  }

  /** Annule le dernier lot d'actions non annulé. */
  function undoLast(): UndoResult {
    return db.transaction((): UndoResult => {
      const last = db
        .prepare("SELECT batch FROM invitation_events WHERE undone = 0 ORDER BY id DESC LIMIT 1")
        .get() as { batch: string } | undefined;
      if (!last) return { ok: false, reason: "nothing_to_undo" };

      const events = db
        .prepare("SELECT * FROM invitation_events WHERE batch = ? AND undone = 0")
        .all(last.batch) as { id: number; invitation_id: number; before_json: string }[];
      const restored: Invitation[] = [];
      for (const event of events) {
        const before = JSON.parse(event.before_json) as Record<string, unknown>;
        db.prepare(
          "UPDATE invitations SET status = ?, opened_at = ?, sent_at = ?, replied_at = ?, note = ?, error_message = ? WHERE id = ?",
        ).run(
          before.status,
          before.opened_at,
          before.sent_at,
          before.replied_at,
          before.note,
          before.error_message,
          event.invitation_id,
        );
        db.prepare("UPDATE invitation_events SET undone = 1 WHERE id = ?").run(event.id);
        restored.push(getRow.get(event.invitation_id) as Invitation);
      }
      return { ok: true, batch: last.batch, invitations: restored };
    })();
  }

  function listInvitations(campaign?: string): Invitation[] {
    if (campaign) {
      return db.prepare("SELECT * FROM invitations WHERE campaign = ? ORDER BY id ASC").all(campaign) as Invitation[];
    }
    return db.prepare("SELECT * FROM invitations ORDER BY id ASC").all() as Invitation[];
  }

  /**
   * Créateur courant du mode téléphone : d'abord une invitation déjà ouverte (en cours), sinon la prochaine
   * « prête ». Les créateurs opted_out ou contactés il y a moins de 30 jours ne sont jamais proposés.
   */
  function currentForPhone(
    now: Date,
  ): { current: Invitation | null; ready: number; opened: number; done: number } {
    const cutoff = new Date(now.getTime() - CONTACT_WINDOW_DAYS * DAY_MS).toISOString();

    const opened = db
      .prepare("SELECT * FROM invitations WHERE status = 'opened' ORDER BY id ASC LIMIT 1")
      .get() as Invitation | undefined;

    const ready = db
      .prepare(
        `SELECT * FROM invitations WHERE status = 'ready'
           AND username NOT IN (SELECT username FROM invitations WHERE status = 'opted_out')
           AND NOT EXISTS (
             SELECT 1 FROM invitations AS recent
             WHERE recent.username = invitations.username
               AND recent.status IN ('sent', 'replied')
               AND recent.sent_at >= ?
           )
         ORDER BY id ASC LIMIT 1`,
      )
      .get(cutoff) as Invitation | undefined;

    const counts = db
      .prepare(
        `SELECT
           SUM(status = 'ready' AND username NOT IN (
             SELECT username FROM invitations AS recent
             WHERE recent.status IN ('sent', 'replied')
               AND recent.sent_at >= ?
           )) AS ready,
           SUM(status = 'opened') AS opened,
           SUM(status IN ('sent','replied','skipped','unreachable')) AS done
         FROM invitations WHERE status != 'opted_out'`,
      )
      .get(cutoff) as { ready: number | null; opened: number | null; done: number | null };

    return {
      current: opened ?? ready ?? null,
      ready: counts.ready ?? 0,
      opened: counts.opened ?? 0,
      done: counts.done ?? 0,
    };
  }

  /**
   * Réserve jusqu'à `limit` invitations prêtes pour un envoi parallèle.
   * Chaque ligne passe à « ouverte » dans la même transaction, pour qu'un second lot n'en prenne pas.
   */
  function claimReady(limit: number, now: Date): Invitation[] {
    if (limit <= 0) return [];
    const cutoff = new Date(now.getTime() - CONTACT_WINDOW_DAYS * DAY_MS).toISOString();
    return db.transaction((): Invitation[] => {
      const rows = db
        .prepare(
          `SELECT * FROM invitations WHERE status = 'ready'
             AND username NOT IN (SELECT username FROM invitations WHERE status = 'opted_out')
             AND NOT EXISTS (
               SELECT 1 FROM invitations AS recent
               WHERE recent.username = invitations.username
                 AND recent.status IN ('sent', 'replied')
                 AND recent.sent_at >= ?
             )
           ORDER BY id ASC LIMIT ?`,
        )
        .all(cutoff, limit) as Invitation[];
      const claimed: Invitation[] = [];
      for (const row of rows) {
        const result = transition(row.id, "opened", now);
        if (!result.ok) throw new Error(result.reason);
        claimed.push(result.invitation);
      }
      return claimed;
    })();
  }

  /** Réserve des invitations précises, dans l'ordre donné, dans la limite du nombre de téléphones. */
  function claimIds(ids: number[], limit: number, now: Date): Invitation[] {
    if (limit <= 0) return [];
    const unique = [...new Set(ids.filter((id) => Number.isInteger(id) && id > 0))];
    return db.transaction((): Invitation[] => {
      const claimed: Invitation[] = [];
      for (const id of unique) {
        if (claimed.length >= limit) break;
        const row = getRow.get(id) as Invitation | undefined;
        if (!row || row.status !== "ready") continue;
        const result = transition(id, "opened", now);
        if (!result.ok) continue;
        claimed.push(result.invitation);
      }
      return claimed;
    })();
  }

  /** Remet une invitation réservée en « prêt » quand le téléphone a bloqué les clics. */
  function releaseClaim(id: number, errorMessage: string): void {
    db.prepare(
      "UPDATE invitations SET status = 'ready', opened_at = NULL, error_message = ? WHERE id = ? AND status = 'opened'",
    ).run(errorMessage, id);
  }

  function stats(now: Date): Stats {
    const startOfDay = new Date(now);
    startOfDay.setHours(0, 0, 0, 0);
    const counts = db
      .prepare(
        `SELECT
           SUM(status IN ('sent','replied')) AS contacted,
           SUM(status = 'replied') AS replied,
           SUM(sent_at >= ?) AS sentToday
         FROM invitations`,
      )
      .get(startOfDay.toISOString()) as { contacted: number | null; replied: number | null; sentToday: number | null };
    const contacted = counts.contacted ?? 0;
    const replied = counts.replied ?? 0;
    return {
      sentToday: counts.sentToday ?? 0,
      contacted,
      replied,
      replyRate: contacted === 0 ? 0 : Math.round((replied / contacted) * 100),
    };
  }

  function clearInvitations(): void {
    db.exec("DELETE FROM invitation_events; DELETE FROM invitations;");
  }

  return {
    createInvitations,
    transition,
    undoLast,
    listInvitations,
    currentForPhone,
    claimReady,
    claimIds,
    releaseClaim,
    stats,
    clearInvitations,
    getInvitation: (id: number): Invitation | undefined => getRow.get(id) as Invitation | undefined,
    /** Compte les lignes archivées (historique Meta conservé), pour contrôle. */
    archivedCount: (table: string): number =>
      tableExists(db, table) ? (db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get() as { n: number }).n : 0,
  };
}

export type Store = ReturnType<typeof openStore>;
