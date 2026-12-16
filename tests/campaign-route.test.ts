import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Base en mémoire pour toutes les routes de ce fichier (avant tout import de lib/db).
vi.hoisted(() => {
  process.env.POC_DB_PATH = ":memory:";
});

// Hors d'une requête Next réelle, connection() n'est pas disponible : on la neutralise.
vi.mock("next/server", async (importOriginal) => {
  const original = await importOriginal<typeof import("next/server")>();
  return { ...original, connection: async () => {} };
});

import { POST } from "@/app/api/campaigns/route";
import { GET } from "@/app/api/campaigns/[id]/route";
import { getStore } from "@/lib/db";
import { clearAppEnv, resetStore, seedConnection, setAppEnv } from "./helpers";

/** Liste des testeurs simulée : aucun appel réel à Meta. */
const TESTERS = {
  data: [
    { id: "1", username: "johndoe", messaging_id: "MID-JOHN" },
    { id: "2", username: "fettah_allam", messaging_id: "MID-FETTAH" },
  ],
  paging: {},
};

function mockList(body: unknown = TESTERS) {
  const fetchMock = vi.fn(
    async () =>
      new Response(JSON.stringify(body), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
  );
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

function req(body: unknown): Request {
  return new Request("http://localhost:4000/api/campaigns", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

beforeEach(() => {
  setAppEnv(true);
  resetStore();
  seedConnection();
});

afterEach(() => {
  clearAppEnv();
  resetStore();
  vi.unstubAllGlobals();
});

describe("POST /api/campaigns", () => {
  it("crée la campagne avec les invitations queued, sans doublon", async () => {
    mockList();
    const res = await POST(req({ text: "Bonjour {{username}}", usernames: ["johndoe", "@JohnDoe", "fettah_allam"] }));
    expect(res.status).toBe(202);
    const body = await res.json();
    expect(body.queued).toBe(2);

    const rows = getStore().listInvitations(body.campaignId);
    expect(rows.map((r) => r.username)).toEqual(["johndoe", "fettah_allam"]);
    expect(rows.every((r) => r.status === "queued")).toBe(true);
    expect(rows[0].text).toBe("Bonjour johndoe");
  });

  it("ignore un messaging_id envoyé par le navigateur et utilise celui du serveur", async () => {
    mockList();
    const res = await POST(req({ text: "Bonjour", usernames: ["johndoe"], messagingId: "FAKE-BROWSER-ID" }));
    const { campaignId } = await res.json();
    const [row] = getStore().listInvitations(campaignId);
    expect(row.messaging_id).toBe("MID-JOHN");
  });

  it("refuse un créateur absent de la liste testeurs, sans rien écrire", async () => {
    mockList();
    const before = getStore().countInvitations();
    const res = await POST(req({ text: "Bonjour", usernames: ["johndoe", "inconnu"] }));
    expect(res.status).toBe(422);
    expect((await res.json()).message).toContain("inconnu");
    expect(getStore().countInvitations()).toBe(before);
  });

  it("refuse un créateur ayant déjà reçu 2 messages sur 30 jours", async () => {
    mockList();
    const store = getStore();
    const now = new Date().toISOString();
    store.insertDmHistory({ createdAt: now, username: "johndoe", text: "a", status: "sent", messageId: "m1", sentAt: now, errorMessage: null });
    store.insertDmHistory({ createdAt: now, username: "johndoe", text: "b", status: "sent", messageId: "m2", sentAt: now, errorMessage: null });

    const before = store.countInvitations();
    const res = await POST(req({ text: "Bonjour", usernames: ["johndoe"] }));
    expect(res.status).toBe(422);
    expect((await res.json()).status).toBe("quota_reached");
    expect(store.countInvitations()).toBe(before);
  });

  it("refuse un message trop long après remplacement, sans rien écrire", async () => {
    mockList();
    const before = getStore().countInvitations();
    // 995 + 1 + 7 ("johndoe") = 1003 octets après remplacement.
    const res = await POST(req({ text: "a".repeat(995) + " {{username}}", usernames: ["johndoe"] }));
    expect(res.status).toBe(400);
    expect(getStore().countInvitations()).toBe(before);
  });

  it("refuse un texte vide sans appeler Meta", async () => {
    const fetchMock = mockList();
    const res = await POST(req({ text: "   ", usernames: ["johndoe"] }));
    expect(res.status).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("refuse un corps JSON invalide", async () => {
    const res = await POST(req("pas du json"));
    expect(res.status).toBe(400);
  });
});

describe("GET /api/campaigns/[id]", () => {
  it("renvoie les statuts sans messaging_id ni texte rendu", async () => {
    mockList();
    const created = await POST(req({ text: "Bonjour {{username}}", usernames: ["johndoe"] }));
    const { campaignId } = await created.json();

    const res = await GET(new Request("http://localhost:4000"), {
      params: Promise.resolve({ id: campaignId }),
    });
    expect(res.status).toBe(200);
    const body = await res.json();
    const serialized = JSON.stringify(body);

    expect(body.invitations[0].username).toBe("johndoe");
    expect(body.invitations[0].status).toBe("queued");
    expect(serialized).not.toContain("MID-JOHN");
    expect(serialized).not.toContain("Bonjour johndoe");
  });

  it("renvoie 404 pour une campagne inconnue", async () => {
    const res = await GET(new Request("http://localhost:4000"), {
      params: Promise.resolve({ id: "inexistante" }),
    });
    expect(res.status).toBe(404);
  });
});
