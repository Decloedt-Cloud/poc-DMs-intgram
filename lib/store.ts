import type Database from "better-sqlite3";

export const INVITATION_STATUSES = [
  "queued",
  "sending",
  "sent",
  "failed",
  "not_eligible",
  "uncertain",
] as const;

export type InvitationStatus = (typeof INVITATION_STATUSES)[number];

/** Ligne complète, usage serveur uniquement (messaging_id et texte inclus). */
export type InvitationRow = {
  id: number;
  campaign_id: string;
  username: string;
  messaging_id: string;
  text: string;
  status: InvitationStatus;
  attempts: number;
  next_attempt_at: string | null;
  message_id: string | null;
  sent_at: string | null;
  error_message: string | null;
  error_code: number | null;
  error_subcode: number | null;
  fbtrace_id: string | null;
  updated_at: string;
};

export type NewInvitation = {
  username: string;
  messagingId: string;
  text: string;
};

export type ErrorInfo = {
  message: string;
  code?: number | null;
  error_subcode?: number | null;
  fbtrace_id?: string | null;
};

export type CampaignRow = {
  id: string;
  created_at: string;
  message_template: string;
};

const SCHEMA = `
CREATE TABLE IF NOT EXISTS campaigns (
  id TEXT PRIMARY KEY,
  created_at TEXT NOT NULL,
  message_template TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS invitations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  campaign_id TEXT NOT NULL REFERENCES campaigns(id),
  username TEXT NOT NULL,
  messaging_id TEXT NOT NULL,
  text TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('queued','sending','sent','failed','not_eligible','uncertain')),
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

CREATE INDEX IF NOT EXISTS idx_invitations_queue
  ON invitations (status, next_attempt_at, id);

-- Compte Instagram connecté (une seule ligne). Token chiffré.
CREATE TABLE IF NOT EXISTS connection (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  page_id TEXT NOT NULL,
  page_name TEXT NOT NULL,
  ig_user_id TEXT NOT NULL,
  ig_username TEXT,
  token_enc TEXT NOT NULL,
  created_at TEXT NOT NULL
);

-- Pages proposées après connexion, en attente de choix. Chiffrées.
CREATE TABLE IF NOT EXISTS pending_connections (
  id TEXT PRIMARY KEY,
  created_at TEXT NOT NULL,
  pages_enc TEXT NOT NULL
);

-- Historique des envois unitaires (les campagnes sont dans invitations).
CREATE TABLE IF NOT EXISTS dm_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  created_at TEXT NOT NULL,
  username TEXT NOT NULL,
  text TEXT NOT NULL,
  status TEXT NOT NULL,
  message_id TEXT,
  sent_at TEXT,
  error_message TEXT
);

CREATE INDEX IF NOT EXISTS idx_dm_history_user ON dm_history (username, created_at);

-- Envois faits à la main par l'opérateur (DM préparé). Jamais envoyés par l'API.
CREATE TABLE IF NOT EXISTS manual_dm (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  created_at TEXT NOT NULL,
  username TEXT NOT NULL,
  text TEXT NOT NULL,
  outcome TEXT NOT NULL CHECK (outcome IN ('sent','not_sent','unreachable')),
  source TEXT NOT NULL DEFAULT 'Manuel'
);

CREATE INDEX IF NOT EXISTS idx_manual_dm_user ON manual_dm (username, created_at);

-- Messages reçus par @wayo.ads : ouvrent la fenêtre de réponse de 24 h. Une seule ligne par compte.
CREATE TABLE IF NOT EXISTS inbound_signals (
  username TEXT PRIMARY KEY,
  igsid TEXT NOT NULL,
  received_at TEXT NOT NULL
);

-- Journal des tentatives d'outreach (canal, statut, erreur). Jamais de token.
CREATE TABLE IF NOT EXISTS outreach_attempts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  created_at TEXT NOT NULL,
  username TEXT NOT NULL,
  channel TEXT NOT NULL,
  status TEXT NOT NULL,
  text TEXT NOT NULL,
  message_id TEXT,
  error_message TEXT,
  sandbox INTEGER NOT NULL DEFAULT 0,
  recipient TEXT
);

CREATE INDEX IF NOT EXISTS idx_outreach_user ON outreach_attempts (username, created_at);

-- Cache des recherches de profil (24 h si trouvé, 10 min sinon). Sert aussi aux suggestions « Récents ».
CREATE TABLE IF NOT EXISTS discovery_cache (
  username TEXT PRIMARY KEY,
  payload TEXT NOT NULL,
  profile_status TEXT NOT NULL,
  fetched_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  last_searched_at TEXT NOT NULL
);
`;

export type StoredConnectionRow = {
  page_id: string;
  page_name: string;
  ig_user_id: string;
  ig_username: string | null;
  token_enc: string;
  created_at: string;
};

/** Réception déclarée à la main après vérification sur le téléphone du créateur. */
export const DELIVERY_STATUSES = ["unconfirmed", "received", "not_received"] as const;
export type DeliveryStatus = (typeof DELIVERY_STATUSES)[number];

export type ManualOutcome = "sent" | "not_sent" | "unreachable";

export type HistoryItem = {
  source: "single" | "campaign" | "manual" | "outreach";
  created_at: string;
  username: string;
  text: string;
  status: string;
  message_id: string | null;
  sent_at: string | null;
  error_message: string | null;
  /** Identifiant dm_history (envois unitaires uniquement). */
  id: number | null;
  delivery_status: DeliveryStatus | null;
  /** Canal d'outreach (source outreach uniquement). */
  channel: string | null;
  recipient: string | null;
};

/**
 * Ajoute à dm_history les colonnes de suivi d'envoi si elles manquent
 * (une base créée avant cette version ne reçoit pas les nouvelles colonnes
 * avec CREATE TABLE IF NOT EXISTS).
 */
function migrateDmHistory(db: Database.Database): void {
  const existing = new Set(
    (db.prepare("PRAGMA table_info(dm_history)").all() as { name: string }[]).map((c) => c.name),
  );
  const columns: [string, string][] = [
    ["http_status", "INTEGER"],
    ["recipient_id", "TEXT"],
    ["requested_messaging_id", "TEXT"],
    ["graph_version", "TEXT"],
    ["recipient_differs", "INTEGER"],
    ["delivery_status", "TEXT NOT NULL DEFAULT 'unconfirmed'"],
    ["delivery_checked_at", "TEXT"],
  ];
  for (const [name, definition] of columns) {
    if (!existing.has(name)) {
      db.exec(`ALTER TABLE dm_history ADD COLUMN ${name} ${definition}`);
    }
  }
}

/** Ajoute la colonne destinataire aux bases créées avant cette version. */
function migrateOutreach(db: Database.Database): void {
  const existing = new Set(
    (db.prepare("PRAGMA table_info(outreach_attempts)").all() as { name: string }[]).map((c) => c.name),
  );
  if (!existing.has("recipient")) {
    db.exec("ALTER TABLE outreach_attempts ADD COLUMN recipient TEXT");
  }
}

/**
 * Accès SQLite de la campagne. Prend une connexion en paramètre pour que les
 * tests puissent utiliser une base ':memory:'.
 */
export function openStore(db: Database.Database) {
  db.pragma("foreign_keys = ON");
  db.exec(SCHEMA);
  migrateDmHistory(db);
  migrateOutreach(db);

  const insertCampaign = db.prepare(
    "INSERT INTO campaigns (id, created_at, message_template) VALUES (?, ?, ?)",
  );
  // OR IGNORE : un doublon (campaign_id, username) est ignoré, jamais inséré.
  const insertInvitation = db.prepare(`
    INSERT OR IGNORE INTO invitations
      (campaign_id, username, messaging_id, text, status, attempts, updated_at)
    VALUES (?, ?, ?, ?, 'queued', 0, ?)
  `);
  const selectCandidate = db.prepare(`
    SELECT id FROM invitations
    WHERE status = 'queued' AND (next_attempt_at IS NULL OR next_attempt_at <= ?)
    ORDER BY id LIMIT 1
  `);
  const claim = db.prepare(
    "UPDATE invitations SET status = 'sending', updated_at = ? WHERE id = ? AND status = 'queued'",
  );
  const selectById = db.prepare("SELECT * FROM invitations WHERE id = ?");
  const selectCampaign = db.prepare("SELECT * FROM campaigns WHERE id = ?");
  const selectInvitations = db.prepare(
    "SELECT * FROM invitations WHERE campaign_id = ? ORDER BY id",
  );
  const setStatus = db.prepare(`
    UPDATE invitations
    SET status = ?, error_message = ?, error_code = ?, error_subcode = ?,
        fbtrace_id = ?, next_attempt_at = NULL, updated_at = ?
    WHERE id = ?
  `);
  const setSent = db.prepare(`
    UPDATE invitations
    SET status = 'sent', message_id = ?, sent_at = ?, error_message = NULL,
        error_code = NULL, error_subcode = NULL, fbtrace_id = NULL,
        next_attempt_at = NULL, updated_at = ?
    WHERE id = ?
  `);
  const requeue = db.prepare(`
    UPDATE invitations
    SET status = 'queued', attempts = attempts + ?, next_attempt_at = ?,
        error_message = ?, error_code = ?, error_subcode = ?, fbtrace_id = ?,
        updated_at = ?
    WHERE id = ?
  `);
  const recoverSending = db.prepare(`
    UPDATE invitations
    SET status = 'uncertain',
        error_message = 'Le worker s''est arrêté pendant l''envoi : le DM a peut-être été envoyé.',
        updated_at = ?
    WHERE status = 'sending'
  `);

  const createCampaign = db.transaction(
    (
      id: string,
      template: string,
      createdAt: string,
      invitations: NewInvitation[],
    ) => {
      insertCampaign.run(id, createdAt, template);
      let inserted = 0;
      for (const inv of invitations) {
        const res = insertInvitation.run(
          id,
          inv.username,
          inv.messagingId,
          inv.text,
          createdAt,
        );
        inserted += res.changes;
      }
      return inserted;
    },
  );

  const claimNext = db.transaction((now: string): InvitationRow | null => {
    const candidate = selectCandidate.get(now) as { id: number } | undefined;
    if (!candidate) return null;
    const res = claim.run(now, candidate.id);
    if (res.changes !== 1) return null;
    return selectById.get(candidate.id) as InvitationRow;
  });

  return {
    /** Crée la campagne et ses invitations en une transaction. Retourne le nombre inséré. */
    createCampaign(
      id: string,
      template: string,
      createdAt: string,
      invitations: NewInvitation[],
    ): number {
      return createCampaign(id, template, createdAt, invitations);
    },

    /** Réserve atomiquement la prochaine invitation (queued -> sending). */
    claimNext(now: string): InvitationRow | null {
      return claimNext(now);
    },

    markSent(id: number, messageId: string, now: string): void {
      setSent.run(messageId, now, now, id);
    },

    markStatus(
      id: number,
      status: Exclude<InvitationStatus, "queued" | "sending" | "sent">,
      error: ErrorInfo,
      now: string,
    ): void {
      setStatus.run(
        status,
        error.message,
        error.code ?? null,
        error.error_subcode ?? null,
        error.fbtrace_id ?? null,
        now,
        id,
      );
    },

    /** Remet en file. nextAttemptAt = null : réessai dès que possible. */
    requeue(
      id: number,
      nextAttemptAt: string | null,
      error: ErrorInfo,
      now: string,
      countAttempt: boolean,
    ): void {
      requeue.run(
        countAttempt ? 1 : 0,
        nextAttemptAt,
        error.message,
        error.code ?? null,
        error.error_subcode ?? null,
        error.fbtrace_id ?? null,
        now,
        id,
      );
    },

    /** Au démarrage du worker : les envois interrompus deviennent uncertain. */
    recoverSending(now: string): number {
      return recoverSending.run(now).changes;
    },

    getCampaign(id: string): CampaignRow | undefined {
      return selectCampaign.get(id) as CampaignRow | undefined;
    },

    listInvitations(campaignId: string): InvitationRow[] {
      return selectInvitations.all(campaignId) as InvitationRow[];
    },

    saveConnection(
      row: { pageId: string; pageName: string; igUserId: string; igUsername: string | null; tokenEnc: string },
      now: string,
    ): void {
      db.prepare(`
        INSERT OR REPLACE INTO connection
          (id, page_id, page_name, ig_user_id, ig_username, token_enc, created_at)
        VALUES (1, ?, ?, ?, ?, ?, ?)
      `).run(row.pageId, row.pageName, row.igUserId, row.igUsername, row.tokenEnc, now);
    },

    getConnection(): StoredConnectionRow | undefined {
      return db.prepare("SELECT * FROM connection WHERE id = 1").get() as
        | StoredConnectionRow
        | undefined;
    },

    /** Supprime le compte connecté et toutes les pages en attente. */
    deleteConnection(): void {
      db.transaction(() => {
        db.prepare("DELETE FROM connection WHERE id = 1").run();
        db.prepare("DELETE FROM pending_connections").run();
      })();
    },

    savePending(id: string, pagesEnc: string, now: string): void {
      db.prepare(
        "INSERT INTO pending_connections (id, created_at, pages_enc) VALUES (?, ?, ?)",
      ).run(id, now, pagesEnc);
    },

    getPending(id: string): { created_at: string; pages_enc: string } | undefined {
      return db.prepare("SELECT created_at, pages_enc FROM pending_connections WHERE id = ?").get(id) as
        | { created_at: string; pages_enc: string }
        | undefined;
    },

    deletePending(id: string): void {
      db.prepare("DELETE FROM pending_connections WHERE id = ?").run(id);
    },

    /** Nombre d'envois (unitaires + campagnes) à ce créateur depuis sinceIso. */
    countRecentSends(username: string, sinceIso: string): number {
      const single = db
        .prepare(
          `SELECT COUNT(*) AS n FROM dm_history
           WHERE username = ? AND created_at >= ? AND status IN ('sent','uncertain')`,
        )
        .get(username, sinceIso) as { n: number };
      const campaign = db
        .prepare(
          `SELECT COUNT(*) AS n FROM invitations i
           JOIN campaigns c ON c.id = i.campaign_id
           WHERE i.username = ? AND c.created_at >= ?
             AND i.status IN ('queued','sending','sent','uncertain')`,
        )
        .get(username, sinceIso) as { n: number };
      // Réponses dans la fenêtre 24 h (canal instagram_api d'outreach), hors mode test.
      const outreach = db
        .prepare(
          `SELECT COUNT(*) AS n FROM outreach_attempts
           WHERE username = ? AND created_at >= ? AND channel = 'instagram_api'
             AND status IN ('accepted','uncertain') AND sandbox = 0`,
        )
        .get(username, sinceIso) as { n: number };
      return single.n + campaign.n + outreach.n;
    },

    /** Enregistre une tentative d'envoi unitaire ; renvoie son identifiant. */
    insertDmHistory(entry: {
      createdAt: string;
      username: string;
      text: string;
      status: string;
      messageId: string | null;
      sentAt: string | null;
      errorMessage: string | null;
      httpStatus?: number | null;
      recipientId?: string | null;
      requestedMessagingId?: string | null;
      graphVersion?: string | null;
    }): number {
      const recipientDiffers =
        entry.recipientId !== undefined &&
        entry.recipientId !== null &&
        entry.requestedMessagingId !== undefined &&
        entry.requestedMessagingId !== null
          ? entry.recipientId !== entry.requestedMessagingId
            ? 1
            : 0
          : null;
      const result = db
        .prepare(`
          INSERT INTO dm_history
            (created_at, username, text, status, message_id, sent_at, error_message,
             http_status, recipient_id, requested_messaging_id, graph_version, recipient_differs)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `)
        .run(
          entry.createdAt,
          entry.username,
          entry.text,
          entry.status,
          entry.messageId,
          entry.sentAt,
          entry.errorMessage,
          entry.httpStatus ?? null,
          entry.recipientId ?? null,
          entry.requestedMessagingId ?? null,
          entry.graphVersion ?? null,
          recipientDiffers,
        );
      return Number(result.lastInsertRowid);
    },

    /** Mise à jour manuelle de la réception (uniquement pour un envoi unitaire). */
    setDeliveryStatus(id: number, status: DeliveryStatus, now: string): boolean {
      const result = db
        .prepare("UPDATE dm_history SET delivery_status = ?, delivery_checked_at = ? WHERE id = ?")
        .run(status, now, id);
      return result.changes > 0;
    },

    /** Enregistre la réponse de l'opérateur pour un DM préparé (source « Manuel »). */
    insertManualDm(entry: { createdAt: string; username: string; text: string; outcome: ManualOutcome }): number {
      const result = db
        .prepare("INSERT INTO manual_dm (created_at, username, text, outcome, source) VALUES (?, ?, ?, ?, 'Manuel')")
        .run(entry.createdAt, entry.username, entry.text, entry.outcome);
      return Number(result.lastInsertRowid);
    },

    /** Enregistre (ou remplace) le dernier message reçu d'un créateur : ouvre la fenêtre de 24 h. */
    recordInbound(username: string, igsid: string, receivedAt: string): void {
      db.prepare(
        "INSERT OR REPLACE INTO inbound_signals (username, igsid, received_at) VALUES (?, ?, ?)",
      ).run(username, igsid, receivedAt);
    },

    getInbound(username: string): { igsid: string; receivedAt: string } | null {
      const row = db
        .prepare("SELECT igsid, received_at FROM inbound_signals WHERE username = ?")
        .get(username) as { igsid: string; received_at: string } | undefined;
      return row ? { igsid: row.igsid, receivedAt: row.received_at } : null;
    },

    /** Journalise une tentative d'outreach ; renvoie son identifiant. */
    insertOutreachAttempt(entry: {
      createdAt: string;
      username: string;
      channel: string;
      status: string;
      text: string;
      messageId: string | null;
      errorMessage: string | null;
      sandbox: boolean;
      recipient?: string | null;
    }): number {
      const result = db
        .prepare(
          `INSERT INTO outreach_attempts
            (created_at, username, channel, status, text, message_id, error_message, sandbox, recipient)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          entry.createdAt,
          entry.username,
          entry.channel,
          entry.status,
          entry.text,
          entry.messageId,
          entry.errorMessage,
          entry.sandbox ? 1 : 0,
          entry.recipient ?? null,
        );
      return Number(result.lastInsertRowid);
    },

    getManualDm(id: number): Record<string, unknown> | undefined {
      return db.prepare("SELECT * FROM manual_dm WHERE id = ?").get(id) as Record<string, unknown> | undefined;
    },

    /**
     * Contacts déjà faits à ce créateur : envois de l'API (unitaires et campagnes)
     * et envois manuels confirmés « Oui ». Un « Non » ou « injoignable » ne compte pas.
     */
    countPriorContacts(username: string): { count: number; lastAt: string | null } {
      const single = db
        .prepare(
          `SELECT COUNT(*) AS n, MAX(created_at) AS last FROM dm_history
           WHERE username = ? AND status IN ('sent','uncertain')`,
        )
        .get(username) as { n: number; last: string | null };
      const campaign = db
        .prepare(
          `SELECT COUNT(*) AS n, MAX(updated_at) AS last FROM invitations
           WHERE username = ? AND status IN ('sent','uncertain')`,
        )
        .get(username) as { n: number; last: string | null };
      const manual = db
        .prepare(
          `SELECT COUNT(*) AS n, MAX(created_at) AS last FROM manual_dm
           WHERE username = ? AND outcome = 'sent'`,
        )
        .get(username) as { n: number; last: string | null };
      const lasts = [single.last, campaign.last, manual.last].filter((v): v is string => v !== null);
      return {
        count: single.n + campaign.n + manual.n,
        lastAt: lasts.length > 0 ? lasts.sort().at(-1)! : null,
      };
    },
    /** Entrée de cache encore valide (expires_at dans le futur), sinon undefined. */
    getDiscoveryCache(username: string, nowIso: string): { payload: string; profile_status: string } | undefined {
      return db
        .prepare("SELECT payload, profile_status FROM discovery_cache WHERE username = ? AND expires_at > ?")
        .get(username, nowIso) as { payload: string; profile_status: string } | undefined;
    },

    saveDiscoveryCache(entry: {
      username: string;
      payload: string;
      profileStatus: string;
      fetchedAt: string;
      expiresAt: string;
    }): void {
      db.prepare(`
        INSERT OR REPLACE INTO discovery_cache
          (username, payload, profile_status, fetched_at, expires_at, last_searched_at)
        VALUES (?, ?, ?, ?, ?, ?)
      `).run(entry.username, entry.payload, entry.profileStatus, entry.fetchedAt, entry.expiresAt, entry.fetchedAt);
    },

    /** Comptes déjà cherchés contenant `query` (vide = les plus récents), du plus récent au plus ancien. */
    listRecentSearches(query: string, limit: number): string[] {
      const rows = db
        .prepare(
          `SELECT username FROM discovery_cache
           WHERE instr(username, ?) > 0
           ORDER BY last_searched_at DESC LIMIT ?`,
        )
        .all(query, limit) as { username: string }[];
      return rows.map((r) => r.username);
    },
    /** Une ligne d'envoi unitaire complète (diagnostic et tests). */
    getDmHistory(id: number): Record<string, unknown> | undefined {
      return db.prepare("SELECT * FROM dm_history WHERE id = ?").get(id) as
        | Record<string, unknown>
        | undefined;
    },

    /** Historique unifié, du plus récent au plus ancien. */
    listHistory(limit: number): HistoryItem[] {
      return db
        .prepare(
          `SELECT * FROM (
             SELECT 'single' AS source, created_at, username, text, status,
                    message_id, sent_at, error_message, id, delivery_status, NULL AS channel, NULL AS recipient
             FROM dm_history
             UNION ALL
             SELECT 'campaign' AS source, c.created_at, i.username, i.text, i.status,
                    i.message_id, i.sent_at, i.error_message, NULL AS id, NULL AS delivery_status, NULL AS channel, NULL AS recipient
             FROM invitations i JOIN campaigns c ON c.id = i.campaign_id
             UNION ALL
             SELECT 'manual' AS source, created_at, username, text, outcome AS status,
                    NULL AS message_id, NULL AS sent_at, NULL AS error_message, NULL AS id, NULL AS delivery_status, NULL AS channel, NULL AS recipient
             FROM manual_dm
             UNION ALL
             SELECT 'outreach' AS source, created_at, username, text, status,
                    message_id, NULL AS sent_at, error_message, NULL AS id, NULL AS delivery_status, channel, recipient
             FROM outreach_attempts
           ) ORDER BY created_at DESC LIMIT ?`,
        )
        .all(limit) as HistoryItem[];
    },

    /** Vide toutes les tables (utilisé par les tests uniquement). */
    clearAll(): void {
      db.exec(`
        DELETE FROM invitations; DELETE FROM campaigns; DELETE FROM dm_history; DELETE FROM manual_dm; DELETE FROM discovery_cache;
        DELETE FROM pending_connections; DELETE FROM connection;
        DELETE FROM outreach_attempts; DELETE FROM inbound_signals;
      `);
    },

    countInvitations(): number {
      return (db.prepare("SELECT COUNT(*) AS n FROM invitations").get() as { n: number }).n;
    },

    getInvitation(id: number): InvitationRow | undefined {
      return selectById.get(id) as InvitationRow | undefined;
    },

    close(): void {
      db.close();
    },
  };
}

export type Store = ReturnType<typeof openStore>;
