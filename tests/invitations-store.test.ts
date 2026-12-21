import Database from "better-sqlite3";
import { describe, expect, it } from "vitest";
import { CONTACT_WINDOW_DAYS, openStore, type Store } from "@/lib/store";

const NOW = new Date("2026-12-15T12:00:00.000Z");
const DAY = 86_400_000;
const ago = (days: number) => new Date(NOW.getTime() - days * DAY);
const msg = (u: string) => `Bonjour ${u}, proposition Wayo Ads ?`;

function fresh(): Store {
  return openStore(new Database(":memory:"));
}

function addOne(store: Store, raw: string, at: Date = NOW) {
  const [result] = store.createInvitations([{ raw, message: msg(raw.replace(/^@/, "")) }], "Test", at);
  if (!result.ok) throw new Error(`refus inattendu : ${result.reason}`);
  return result.id;
}

describe("ajout d'invitations", () => {
  it("normalise le nom et ajoute en « Prêt »", () => {
    const store = fresh();
    const [result] = store.createInvitations([{ raw: "@Hamza_Dev", message: msg("hamza_dev") }], "Test", NOW);
    expect(result).toEqual({ ok: true, id: 1, username: "hamza_dev" });
    expect(store.getInvitation(1)).toMatchObject({ status: "ready", username: "hamza_dev", campaign: "Test", source: "manual" });
  });

  it("marque comme API un créateur reçu par le matching", () => {
    const store = fresh();
    const [result] = store.createInvitations([{ raw: "ziko.atif_ne", message: msg("ziko.atif_ne") }], "Wayo Ads", NOW, "api");
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(store.getInvitation(result.id)?.source).toBe("api");
  });

  it("refuse nom invalide, salutation seule et message vide, avec une raison", () => {
    const store = fresh();
    const results = store.createInvitations(
      [
        { raw: "ha za", message: "Bonjour proposition" },
        { raw: "hamza", message: "Bonjour" },
        { raw: "simo", message: "   " },
      ],
      "Test",
      NOW,
    );
    expect(results).toEqual([
      { ok: false, input: "ha za", reason: "invalid_username" },
      { ok: false, input: "hamza", reason: "greeting_only" },
      { ok: false, input: "simo", reason: "empty_message" },
    ]);
    expect(store.listInvitations()).toHaveLength(0);
  });

  it("laisse un doublon déjà dans la file, sans deuxième ligne", () => {
    const store = fresh();
    const results = store.createInvitations(
      [
        { raw: "hamza", message: msg("hamza") },
        { raw: "@hamza", message: msg("hamza") },
      ],
      "Test",
      NOW,
    );
    expect(results[0].ok).toBe(true);
    expect(results[1]).toMatchObject({ ok: true, username: "hamza", already: true });
    if (results[0].ok && results[1].ok) expect(results[1].id).toBe(results[0].id);
  });

  it("refuse un créateur contacté il y a moins de 30 jours, accepte après 30 jours", () => {
    const store = fresh();
    const recent = addOne(store, "recent", ago(10));
    store.transition(recent, "sent", ago(10));
    const [refused] = store.createInvitations([{ raw: "recent", message: msg("recent") }], "Test", NOW);
    expect(refused).toEqual({ ok: false, input: "recent", reason: "contacted_recently" });

    const old = addOne(store, "old", ago(CONTACT_WINDOW_DAYS + 1));
    store.transition(old, "sent", ago(CONTACT_WINDOW_DAYS + 1));
    const [accepted] = store.createInvitations([{ raw: "old", message: msg("old") }], "Test", NOW);
    expect(accepted.ok).toBe(true);
  });

  it("refuse un créateur opted_out, sans rien afficher pour lui dans la file de téléphone", () => {
    const store = fresh();
    const id = addOne(store, "stop");
    store.transition(id, "opted_out", NOW);
    const [result] = store.createInvitations([{ raw: "stop", message: msg("stop") }], "Test", NOW);
    expect(result).toEqual({ ok: false, input: "stop", reason: "opted_out" });
  });
});

describe("statuts et progression", () => {
  it("parcourt Prêt -> Ouvert -> Envoyé -> A répondu en horodatant chaque étape", () => {
    const store = fresh();
    const id = addOne(store, "hamza");
    expect(store.transition(id, "opened", NOW)).toMatchObject({ ok: true, invitation: { status: "opened" } });
    expect(store.transition(id, "sent", NOW)).toMatchObject({ ok: true, invitation: { status: "sent" } });
    const replied = store.transition(id, "replied", NOW);
    expect(replied).toMatchObject({ ok: true, invitation: { status: "replied", opened_at: NOW.toISOString() } });
    if (replied.ok) expect(replied.invitation.sent_at).toBe(NOW.toISOString());
  });

  it("refuse une transition hors parcours et un identifiant inconnu", () => {
    const store = fresh();
    const id = addOne(store, "hamza");
    expect(store.transition(id, "replied", NOW)).toEqual({ ok: false, reason: "invalid_transition" });
    expect(store.transition(999, "sent", NOW)).toEqual({ ok: false, reason: "not_found" });
  });

  it("passe, injoignable : statuts terminaux qui sortent de la file", () => {
    const store = fresh();
    const a = addOne(store, "a");
    const b = addOne(store, "b");
    store.transition(a, "skipped", NOW);
    store.transition(b, "unreachable", NOW);
    expect(store.currentForPhone(NOW).current).toBeNull();
    expect(store.currentForPhone(NOW)).toMatchObject({ ready: 0, done: 2 });
  });

  it("opt-out touche toutes les lignes du créateur et les retire du mode téléphone", () => {
    const store = fresh();
    const first = addOne(store, "multi", ago(40));
    store.transition(first, "sent", ago(40));
    const second = addOne(store, "multi");
    store.transition(second, "opted_out", NOW);
    expect(store.getInvitation(first)?.status).toBe("opted_out");
    expect(store.getInvitation(second)?.status).toBe("opted_out");
    expect(store.currentForPhone(NOW).current).toBeNull();
  });
});

describe("file du téléphone", () => {
  it("propose d'abord l'invitation déjà ouverte, sinon la prochaine prête", () => {
    const store = fresh();
    const a = addOne(store, "alpha");
    addOne(store, "beta");
    expect(store.currentForPhone(NOW).current?.username).toBe("alpha");
    store.transition(a, "opened", NOW);
    expect(store.currentForPhone(NOW).current).toMatchObject({ id: a, status: "opened" });
  });

  it("réserve un créateur différent pour chaque téléphone", () => {
    const store = fresh();
    addOne(store, "alpha");
    addOne(store, "beta");
    addOne(store, "gamma");
    const claimed = store.claimReady(2, NOW);
    expect(claimed.map((item) => item.username)).toEqual(["alpha", "beta"]);
    expect(claimed.every((item) => item.status === "opened")).toBe(true);
    expect(store.claimReady(2, NOW).map((item) => item.username)).toEqual(["gamma"]);
    expect(store.currentForPhone(NOW).ready).toBe(0);
  });

  it("réserve seulement les comptes demandés, un par téléphone", () => {
    const store = fresh();
    const alpha = addOne(store, "alpha");
    const beta = addOne(store, "beta");
    addOne(store, "gamma");
    const claimed = store.claimIds([beta, alpha], 1, NOW);
    expect(claimed.map((item) => item.username)).toEqual(["beta"]);
    expect(store.getInvitation(alpha)?.status).toBe("ready");
  });

  it("exclut de la file les créateurs contactés il y a moins de 30 jours", () => {
    const db = new Database(":memory:");
    const store = openStore(db);
    const id = addOne(store, "recent", ago(10));
    store.transition(id, "sent", ago(10));
    // Insertion directe pour contourner le refus de createInvitations
    db.prepare(
      "INSERT INTO invitations (campaign, username, message, status, created_at) VALUES ('Test', 'recent', 'msg', 'ready', ?)",
    ).run(NOW.toISOString());

    const res = store.currentForPhone(NOW);
    expect(res.current).toBeNull();
    expect(res.ready).toBe(0);
  });
});

describe("annulation de la dernière action", () => {
  it("rétablit l'état précédent, puis le suivant, puis signale qu'il n'y a plus rien", () => {
    const store = fresh();
    const id = addOne(store, "hamza");
    store.transition(id, "opened", NOW);
    store.transition(id, "sent", NOW);

    expect(store.undoLast()).toMatchObject({ ok: true });
    expect(store.getInvitation(id)).toMatchObject({ status: "opened", sent_at: null });
    store.undoLast();
    expect(store.getInvitation(id)).toMatchObject({ status: "ready", opened_at: null });
    expect(store.undoLast()).toEqual({ ok: false, reason: "nothing_to_undo" });
  });

  it("annule un opt-out sur toutes les lignes du créateur d'un seul coup", () => {
    const store = fresh();
    const first = addOne(store, "multi", ago(40));
    store.transition(first, "sent", ago(40));
    const second = addOne(store, "multi");
    store.transition(second, "opted_out", NOW);

    store.undoLast();
    expect(store.getInvitation(first)?.status).toBe("sent");
    expect(store.getInvitation(second)?.status).toBe("ready");
  });
});

describe("statistiques", () => {
  it("compte les envois du jour et le taux de réponse", () => {
    const store = fresh();
    const a = addOne(store, "a");
    const b = addOne(store, "b");
    addOne(store, "c");
    store.transition(a, "sent", NOW);
    store.transition(b, "sent", NOW);
    store.transition(a, "replied", NOW);
    expect(store.stats(NOW)).toEqual({ sentToday: 2, contacted: 2, replied: 1, replyRate: 50 });
  });

  it("taux de réponse à 0 sans créateur contacté", () => {
    expect(fresh().stats(NOW).replyRate).toBe(0);
  });
});
