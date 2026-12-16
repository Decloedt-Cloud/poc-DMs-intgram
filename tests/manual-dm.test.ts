import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
  process.env.POC_DB_PATH = ":memory:";
});

vi.mock("next/server", async (importOriginal) => {
  const original = await importOriginal<typeof import("next/server")>();
  return { ...original, connection: async () => {} };
});

import { POST } from "@/app/api/manual-dm/route";
import { GET } from "@/app/api/manual-dm/check/route";
import { getStore } from "@/lib/db";
import {
  buildManualMessage,
  instagramOpenUrl,
  isMobileUserAgent,
  validateManualMessage,
} from "@/lib/manual-dm";
import { resetStore } from "./helpers";

const NOW = "2026-12-15T16:00:00.000Z";

function post(body: unknown): Request {
  return new Request("http://localhost:4000/api/manual-dm", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

function check(username: string | null): Request {
  const query = username === null ? "" : `?username=${encodeURIComponent(username)}`;
  return new Request(`http://localhost:4000/api/manual-dm/check${query}`);
}

beforeEach(() => {
  resetStore();
  // Aucun appel réseau ne doit être fait par le DM préparé.
  vi.stubGlobal("fetch", vi.fn(() => Promise.reject(new Error("fetch interdit"))));
});

afterEach(() => {
  resetStore();
  vi.unstubAllGlobals();
});

describe("texte du DM préparé", () => {
  it("remplace toutes les occurrences de {{username}}", () => {
    expect(buildManualMessage("Bonjour {{username}}, merci {{username}} !", "fettah")).toBe(
      "Bonjour fettah, merci fettah !",
    );
  });

  it("laisse le texte inchangé sans variable", () => {
    expect(buildManualMessage("Bonjour", "fettah")).toBe("Bonjour");
  });

  it("refuse un message vide ou de plus de 1000 octets", () => {
    expect(validateManualMessage("   ").ok).toBe(false);
    expect(validateManualMessage("é".repeat(501)).ok).toBe(false);
    expect(validateManualMessage("é".repeat(500)).ok).toBe(true);
  });
});

describe("ouverture d'Instagram", () => {
  it("détecte un navigateur mobile", () => {
    expect(isMobileUserAgent("Mozilla/5.0 (iPhone; CPU iPhone OS 17_0)")).toBe(true);
    expect(isMobileUserAgent("Mozilla/5.0 (Linux; Android 14)")).toBe(true);
    expect(isMobileUserAgent("Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/120")).toBe(false);
  });

  it("ouvre ig.me/m/{username} sur mobile et instagram.com/{username}/ sur ordinateur", () => {
    expect(instagramOpenUrl("wayo.ads", true)).toBe("https://ig.me/m/wayo.ads");
    expect(instagramOpenUrl("wayo.ads", false)).toBe("https://www.instagram.com/wayo.ads/");
  });
});

describe("enregistrement de la réponse (source Manuel)", () => {
  it("enregistre la réponse avec la source « Manuel » et le texte final", async () => {
    const res = await POST(post({ username: "@Fettah_Allam", text: "Bonjour fettah_allam", outcome: "sent" }));
    const body = await res.json();
    expect(res.status).toBe(200);
    expect(body).toMatchObject({ status: "recorded", outcome: "sent" });

    expect(getStore().getManualDm(body.id)).toMatchObject({
      username: "fettah_allam",
      text: "Bonjour fettah_allam",
      outcome: "sent",
      source: "Manuel",
    });
  });

  it("n'appelle jamais Meta", async () => {
    await POST(post({ username: "fettah_allam", text: "Bonjour", outcome: "not_sent" }));
    expect(fetch).not.toHaveBeenCalled();
  });

  it("apparaît dans l'historique avec le type manuel", async () => {
    await POST(post({ username: "fettah_allam", text: "Bonjour", outcome: "unreachable" }));
    const [item] = getStore().listHistory(5);
    expect(item).toMatchObject({ source: "manual", username: "fettah_allam", status: "unreachable" });
  });

  it.each([
    ["outcome inconnu", { username: "fettah_allam", text: "Bonjour", outcome: "peut-etre" }],
    ["texte vide", { username: "fettah_allam", text: "  ", outcome: "sent" }],
    ["texte absent", { username: "fettah_allam", outcome: "sent" }],
    ["texte trop long", { username: "fettah_allam", text: "é".repeat(501), outcome: "sent" }],
    ["username invalide", { username: "pas valide !", text: "Bonjour", outcome: "sent" }],
  ])("refuse %s", async (_label, body) => {
    const res = await POST(post(body));
    expect(res.status).toBe(400);
    expect(getStore().listHistory(5)).toHaveLength(0);
  });

  it("refuse un JSON invalide", async () => {
    expect((await POST(post("pas du json"))).status).toBe(400);
  });
});

describe("avertissement de contact antérieur", () => {
  it("ne signale rien pour un compte jamais contacté", async () => {
    const body = await (await GET(check("fettah_allam"))).json();
    expect(body).toMatchObject({ status: "ok", contactedBefore: false, count: 0, lastAt: null });
  });

  it("compte un envoi manuel confirmé « Oui »", async () => {
    await POST(post({ username: "fettah_allam", text: "Bonjour", outcome: "sent" }));
    const body = await (await GET(check("fettah_allam"))).json();
    expect(body).toMatchObject({ contactedBefore: true, count: 1 });
    expect(body.lastAt).toEqual(expect.any(String));
  });

  it("ne compte pas « Non » ni « injoignable »", async () => {
    await POST(post({ username: "fettah_allam", text: "Bonjour", outcome: "not_sent" }));
    await POST(post({ username: "fettah_allam", text: "Bonjour", outcome: "unreachable" }));
    const body = await (await GET(check("fettah_allam"))).json();
    expect(body).toMatchObject({ contactedBefore: false, count: 0 });
  });

  it("compte aussi les envois faits par l'API", () => {
    const store = getStore();
    store.insertDmHistory({
      createdAt: NOW,
      username: "fettah_allam",
      text: "a",
      status: "sent",
      messageId: "mid.1",
      sentAt: NOW,
      errorMessage: null,
    });
    expect(store.countPriorContacts("fettah_allam")).toEqual({ count: 1, lastAt: NOW });
  });

  it("refuse un username invalide", async () => {
    expect((await GET(check("pas valide"))).status).toBe(400);
  });
});
