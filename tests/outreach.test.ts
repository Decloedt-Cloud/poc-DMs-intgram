import Database from "better-sqlite3";
import { describe, expect, it, vi } from "vitest";
import { openStore } from "@/lib/store";
import { isWindowOpen, resolveOutreachChannel, WAYO_IG_LINK, type Creator } from "@/lib/outreach";
import { runOutreach, type OutreachDeps } from "@/lib/outreach-run";

const NOW = new Date("2026-12-15T12:00:00.000Z");
const hoursAgo = (h: number) => new Date(NOW.getTime() - h * 3600_000).toISOString();

function creator(overrides: Partial<Creator> = {}): Creator {
  return { username: "hamza_dev", messagingId: null, inbound: null, ...overrides };
}

function deps(overrides: Partial<OutreachDeps> = {}) {
  const sendInstagram = vi.fn(async () => ({ status: "sent" as const, messageId: "m_1" }));
  const d: OutreachDeps = { sandbox: false, sendInstagram, now: () => NOW, ...overrides };
  return { d, sendInstagram };
}

describe("resolveOutreachChannel", () => {
  it("envoi API si un message du créateur date de moins de 24 h", () => {
    const r = resolveOutreachChannel(creator({ inbound: { igsid: "1", receivedAt: hoursAgo(2) } }), NOW);
    expect(r).toMatchObject({ kind: "automatic", route: "meta_api_24h_or_id", reason: "window_24h" });
  });

  it("refuse la fenêtre expirée (25 h) et une date future", () => {
    expect(isWindowOpen(creator({ inbound: { igsid: "1", receivedAt: hoursAgo(25) } }), NOW)).toBe(false);
    expect(isWindowOpen(creator({ inbound: { igsid: "1", receivedAt: hoursAgo(-1) } }), NOW)).toBe(false);
  });

  it("envoi API avec un messaging_id", () => {
    const r = resolveOutreachChannel(creator({ messagingId: "123" }), NOW);
    expect(r).toMatchObject({ kind: "automatic", route: "meta_api_24h_or_id", reason: "messaging_id" });
  });

  it("sans fenêtre ni messaging_id : attente du premier message via ig.me, sans email", () => {
    const r = resolveOutreachChannel(creator(), NOW);
    expect(r.kind).toBe("blocked");
    if (r.kind === "blocked") {
      expect(r.route).toBe("waiting_inbound_ig_me");
      expect(r.igLink).toBe(WAYO_IG_LINK);
      expect(r.igLink).toBe("https://ig.me/m/wayo.ads");
      expect(r.explanation).toContain("ig.me");
    }
  });
});

describe("runOutreach", () => {
  it("en attente du premier message : aucun appel, statut blocked", async () => {
    const { d, sendInstagram } = deps();
    const attempt = await runOutreach(creator(), "Bonjour hamza_dev, ", d);
    expect(attempt).toMatchObject({ status: "blocked", channel: "none" });
    expect(sendInstagram).not.toHaveBeenCalled();
  });

  it("mode test : aucun appel, même avec une fenêtre ouverte", async () => {
    const { d, sendInstagram } = deps({ sandbox: true });
    const attempt = await runOutreach(creator({ messagingId: "123" }), "Bonjour", d);
    expect(attempt).toMatchObject({ status: "simulated", channel: "instagram_api", sandbox: true });
    expect(sendInstagram).not.toHaveBeenCalled();
  });

  it("envoi accepté : statut accepted avec message_id", async () => {
    const { d } = deps();
    const attempt = await runOutreach(creator({ messagingId: "123" }), "Bonjour", d);
    expect(attempt).toMatchObject({ status: "accepted", channel: "instagram_api", messageId: "m_1" });
  });

  it("fenêtre fermée côté Meta : en attente d'interaction", async () => {
    const { d } = deps({ sendInstagram: async () => ({ status: "outside_window", message: "fermée" }) });
    const attempt = await runOutreach(creator({ inbound: { igsid: "1", receivedAt: hoursAgo(1) } }), "Bonjour", d);
    expect(attempt).toMatchObject({ status: "waiting_interaction", errorMessage: "fermée" });
  });

  it("timeout : statut uncertain, pas de relance", async () => {
    const sendInstagram = vi.fn(async () => ({ status: "timeout" as const, message: "délai" }));
    const { d } = deps({ sendInstagram });
    const attempt = await runOutreach(creator({ messagingId: "123" }), "Bonjour", d);
    expect(attempt.status).toBe("uncertain");
    expect(sendInstagram).toHaveBeenCalledTimes(1);
  });

  it("erreur Meta : statut failed", async () => {
    const { d } = deps({ sendInstagram: async () => ({ status: "error", message: "refusé", code: 10 }) });
    const attempt = await runOutreach(creator({ messagingId: "123" }), "Bonjour", d);
    expect(attempt).toMatchObject({ status: "failed", errorMessage: "refusé" });
  });
});

describe("store : signaux 24 h et journal", () => {
  it("enregistre le dernier message reçu et le journal apparaît dans l'historique", () => {
    const store = openStore(new Database(":memory:"));
    store.recordInbound("hamza_dev", "igsid_1", hoursAgo(1));
    expect(store.getInbound("hamza_dev")).toEqual({ igsid: "igsid_1", receivedAt: hoursAgo(1) });

    store.insertOutreachAttempt({
      createdAt: NOW.toISOString(),
      username: "hamza_dev",
      channel: "instagram_api",
      status: "accepted",
      text: "Bonjour",
      messageId: "m_1",
      errorMessage: null,
      sandbox: false,
    });
    const [item] = store.listHistory(5);
    expect(item).toMatchObject({ source: "outreach", username: "hamza_dev", status: "accepted", channel: "instagram_api" });
  });

  it("compte les envois API réussis dans le quota, pas ceux du mode test", () => {
    const store = openStore(new Database(":memory:"));
    const base = {
      createdAt: NOW.toISOString(),
      username: "hamza_dev",
      channel: "instagram_api",
      text: "Bonjour",
      messageId: "m",
      errorMessage: null,
    };
    store.insertOutreachAttempt({ ...base, status: "accepted", sandbox: false });
    store.insertOutreachAttempt({ ...base, status: "simulated", sandbox: true });
    store.insertOutreachAttempt({ ...base, status: "waiting_interaction", sandbox: false });
    expect(store.countRecentSends("hamza_dev", hoursAgo(24 * 30))).toBe(1);
  });
});
