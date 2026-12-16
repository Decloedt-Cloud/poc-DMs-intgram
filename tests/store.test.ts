import Database from "better-sqlite3";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { openStore, type Store } from "@/lib/store";

const NOW = "2026-12-15T12:00:00.000Z";

let raw: Database.Database;
let store: Store;

beforeEach(() => {
  raw = new Database(":memory:");
  store = openStore(raw);
});

afterEach(() => {
  raw.close();
});

describe("store : contrainte unique (campaign_id, username)", () => {
  it("ignore les doublons dans une même campagne", () => {
    const inserted = store.createCampaign("c1", "Bonjour", NOW, [
      { username: "johndoe", messagingId: "1", text: "Bonjour" },
      { username: "johndoe", messagingId: "1", text: "Bonjour" },
      { username: "other", messagingId: "2", text: "Bonjour" },
    ]);
    expect(inserted).toBe(2);
    expect(store.listInvitations("c1").map((i) => i.username)).toEqual(["johndoe", "other"]);
  });

  it("refuse un doublon au niveau SQL (INSERT simple)", () => {
    store.createCampaign("c1", "Bonjour", NOW, [
      { username: "johndoe", messagingId: "1", text: "Bonjour" },
    ]);
    expect(() =>
      raw
        .prepare(
          "INSERT INTO invitations (campaign_id, username, messaging_id, text, status, attempts, updated_at) VALUES ('c1','johndoe','1','x','queued',0,?)",
        )
        .run(NOW),
    ).toThrow(/UNIQUE/);
  });
});

describe("store : réservation atomique", () => {
  it("ne réserve jamais deux fois la même invitation", () => {
    store.createCampaign("c1", "Bonjour", NOW, [
      { username: "a", messagingId: "1", text: "t" },
      { username: "b", messagingId: "2", text: "t" },
    ]);

    const first = store.claimNext(NOW);
    const second = store.claimNext(NOW);
    const third = store.claimNext(NOW);

    expect(first?.username).toBe("a");
    expect(first?.status).toBe("sending");
    expect(second?.username).toBe("b");
    expect(third).toBeNull();
  });

  it("n'expose pas une invitation dont next_attempt_at est dans le futur", () => {
    store.createCampaign("c1", "Bonjour", NOW, [{ username: "a", messagingId: "1", text: "t" }]);
    const claimed = store.claimNext(NOW)!;
    store.requeue(claimed.id, "2026-12-15T13:00:00.000Z", { message: "x" }, NOW, true);

    expect(store.claimNext(NOW)).toBeNull();
    expect(store.claimNext("2026-12-15T13:00:00.000Z")?.username).toBe("a");
  });
});

describe("store : récupération au démarrage", () => {
  it("passe les envois 'sending' en uncertain", () => {
    store.createCampaign("c1", "Bonjour", NOW, [
      { username: "a", messagingId: "1", text: "t" },
      { username: "b", messagingId: "2", text: "t" },
    ]);
    store.claimNext(NOW); // 'a' reste en sending (crash simulé)

    expect(store.recoverSending(NOW)).toBe(1);
    const rows = store.listInvitations("c1");
    expect(rows.find((r) => r.username === "a")?.status).toBe("uncertain");
    expect(rows.find((r) => r.username === "b")?.status).toBe("queued");
  });
});
