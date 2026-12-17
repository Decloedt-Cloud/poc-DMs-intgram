import Database from "better-sqlite3";
import { describe, expect, it } from "vitest";
import { openStore } from "@/lib/store";

/** Schéma minimal de l'ancienne version (intégration Meta) avec des données réelles à préserver. */
const LEGACY_SCHEMA = `
CREATE TABLE campaigns (id TEXT PRIMARY KEY, created_at TEXT NOT NULL, message_template TEXT NOT NULL);
CREATE TABLE invitations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  campaign_id TEXT NOT NULL REFERENCES campaigns(id),
  username TEXT NOT NULL,
  messaging_id TEXT NOT NULL,
  text TEXT NOT NULL,
  status TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  next_attempt_at TEXT,
  message_id TEXT,
  sent_at TEXT,
  error_message TEXT,
  error_code INTEGER,
  error_subcode INTEGER,
  fbtrace_id TEXT,
  updated_at TEXT NOT NULL,
  UNIQUE (campaign_id, username)
);
CREATE INDEX idx_invitations_queue ON invitations (status, next_attempt_at, id);
CREATE TABLE connection (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  page_id TEXT NOT NULL,
  page_name TEXT NOT NULL,
  ig_user_id TEXT NOT NULL,
  ig_username TEXT,
  token_enc TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE TABLE pending_connections (id TEXT PRIMARY KEY, created_at TEXT NOT NULL, pages_enc TEXT NOT NULL);
CREATE TABLE dm_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  created_at TEXT NOT NULL,
  username TEXT NOT NULL,
  text TEXT NOT NULL,
  status TEXT NOT NULL,
  message_id TEXT,
  sent_at TEXT,
  error_message TEXT
);
CREATE TABLE manual_dm (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  created_at TEXT NOT NULL,
  username TEXT NOT NULL,
  text TEXT NOT NULL,
  outcome TEXT NOT NULL,
  source TEXT NOT NULL DEFAULT 'Manuel'
);
CREATE TABLE inbound_signals (username TEXT PRIMARY KEY, igsid TEXT NOT NULL, received_at TEXT NOT NULL);
CREATE TABLE outreach_attempts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  created_at TEXT NOT NULL,
  username TEXT NOT NULL,
  channel TEXT NOT NULL,
  status TEXT NOT NULL,
  text TEXT NOT NULL,
  message_id TEXT,
  error_message TEXT,
  sandbox INTEGER NOT NULL DEFAULT 0
);

INSERT INTO campaigns (id, created_at, message_template) VALUES ('c1', '2026-12-01T00:00:00.000Z', 'Bonjour');
INSERT INTO invitations (campaign_id, username, messaging_id, text, status, sent_at, updated_at)
  VALUES ('c1', 'hamza_dev', '123', 'Bonjour', 'sent', '2026-12-01T10:00:00.000Z', '2026-12-01T10:00:00.000Z'),
         ('c1', 'simo', '456', 'Bonjour', 'failed', NULL, '2026-12-01T10:00:00.000Z');
INSERT INTO connection (id, page_id, page_name, ig_user_id, token_enc, created_at)
  VALUES (1, 'page', 'Wayo', 'ig', 'SECRET-TOKEN-ENC', '2026-12-01T00:00:00.000Z');
INSERT INTO pending_connections (id, created_at, pages_enc) VALUES ('p1', '2026-12-01T00:00:00.000Z', 'SECRET-PAGES');
INSERT INTO dm_history (created_at, username, text, status) VALUES ('2026-12-02T00:00:00.000Z', 'hamza_dev', 'Bonjour', 'accepted');
INSERT INTO manual_dm (created_at, username, text, outcome) VALUES ('2026-12-03T00:00:00.000Z', 'simo', 'Bonjour', 'sent');
INSERT INTO inbound_signals (username, igsid, received_at) VALUES ('hamza_dev', 'igsid_1', '2026-12-04T00:00:00.000Z');
INSERT INTO outreach_attempts (created_at, username, channel, status, text) VALUES ('2026-12-05T00:00:00.000Z', 'simo', 'instagram_api', 'accepted', 'Bonjour');
`;

function tableNames(db: Database.Database): string[] {
  return (db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as { name: string }[]).map((r) => r.name);
}

function columns(db: Database.Database, table: string): string[] {
  return (db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[]).map((c) => c.name);
}

describe("migration depuis l'ancienne base Meta", () => {
  it("conserve tout l'historique dans des tables legacy_* et supprime les tokens", () => {
    const db = new Database(":memory:");
    db.exec(LEGACY_SCHEMA);
    const store = openStore(db);

    expect(store.archivedCount("legacy_invitations")).toBe(2);
    expect(store.archivedCount("legacy_dm_history")).toBe(1);
    expect(store.archivedCount("legacy_manual_dm")).toBe(1);
    expect(store.archivedCount("legacy_outreach_attempts")).toBe(1);

    const tables = tableNames(db);
    expect(tables).not.toContain("connection");
    expect(tables).not.toContain("pending_connections");
    expect(tables).not.toContain("inbound_signals");

    const legacyRow = db.prepare("SELECT username, messaging_id, status FROM legacy_invitations WHERE username = 'hamza_dev'").get();
    expect(legacyRow).toEqual({ username: "hamza_dev", messaging_id: "123", status: "sent" });
  });

  it("crée la nouvelle table invitations avec mode et statuts attendus, sans l'ancien schéma", () => {
    const db = new Database(":memory:");
    db.exec(LEGACY_SCHEMA);
    openStore(db);

    const cols = columns(db, "invitations");
    expect(cols).toEqual(
      expect.arrayContaining(["campaign", "username", "message", "status", "opened_at", "sent_at", "replied_at", "note", "error_message", "created_at"]),
    );
    expect(cols).not.toContain("messaging_id");
    expect(cols).not.toContain("campaign_id");
  });

  it("est idempotente : relancer la migration ne perd ni ne duplique rien", () => {
    const db = new Database(":memory:");
    db.exec(LEGACY_SCHEMA);
    const first = openStore(db);
    const before = first.archivedCount("legacy_invitations");
    const second = openStore(db);
    expect(second.archivedCount("legacy_invitations")).toBe(before);
    expect(second.archivedCount("legacy_dm_history")).toBe(1);
    expect(second.listInvitations()).toHaveLength(0);
  });

  it("une base neuve n'a rien à migrer", () => {
    const db = new Database(":memory:");
    const store = openStore(db);
    expect(store.archivedCount("legacy_invitations")).toBe(0);
    expect(tableNames(db)).toContain("invitation_events");
  });
});
