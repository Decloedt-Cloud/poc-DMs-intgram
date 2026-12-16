import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
  process.env.POC_DB_PATH = ":memory:";
});

import { POST } from "@/app/api/send-dm/route";
import { getStore } from "@/lib/db";
import { clearAppEnv, resetStore, seedConnection, setAppEnv } from "./helpers";

function req(body: unknown): Request {
  return new Request("http://localhost:4000/api/send-dm", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

/**
 * Simule Meta : la recherche (GET) et l'envoi (POST /messages).
 * Aucun vrai DM n'est envoyé.
 */
function mockMeta(options: { search?: unknown; send?: unknown; sendStatus?: number }) {
  const fetchMock = vi.fn(async (input: string, init?: RequestInit) => {
    const isSend = init?.method === "POST" && input.includes("/messages");
    const body = isSend ? (options.send ?? {}) : (options.search ?? { data: [] });
    const status = isSend ? (options.sendStatus ?? 200) : 200;
    return new Response(JSON.stringify(body), {
      status,
      headers: { "Content-Type": "application/json" },
    });
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

function sendCalls(fetchMock: ReturnType<typeof mockMeta>) {
  return fetchMock.mock.calls.filter(
    ([input, init]) => init?.method === "POST" && String(input).includes("/messages"),
  );
}

describe("POST /api/send-dm", () => {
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

  it("recherche le messaging_id côté serveur puis envoie le DM", async () => {
    const fetchMock = mockMeta({
      search: { data: [{ username: "fettah_allam", messaging_id: "8711" }] },
      send: { recipient_id: "8711", message_id: "mid.123" },
    });

    const res = await POST(req({ username: "@Fettah_Allam", text: "Bonjour" }));
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ status: "sent", username: "fettah_allam", messageId: "mid.123" });

    const [, init] = sendCalls(fetchMock)[0];
    expect(JSON.parse(String(init?.body))).toEqual({
      recipient: { id: "8711" },
      message: { text: "Bonjour" },
      folder: "partnership",
    });
  });

  it("ignore un messaging_id envoyé par le navigateur", async () => {
    const fetchMock = mockMeta({
      search: { data: [{ username: "johndoe", messaging_id: "REAL-ID" }] },
      send: { message_id: "mid.9" },
    });

    const res = await POST(req({ username: "johndoe", text: "Hello", messagingId: "FAKE-ID" }));
    expect(res.status).toBe(200);

    const [, init] = sendCalls(fetchMock)[0];
    expect(JSON.parse(String(init?.body)).recipient.id).toBe("REAL-ID");
    expect(String(init?.body)).not.toContain("FAKE-ID");
  });

  it("refuse un texte vide sans appeler Meta", async () => {
    const fetchMock = mockMeta({});
    const res = await POST(req({ username: "johndoe", text: "   " }));
    expect(res.status).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("refuse un texte de plus de 1000 octets sans appeler Meta", async () => {
    const fetchMock = mockMeta({});
    const res = await POST(req({ username: "johndoe", text: "a".repeat(1001) }));
    expect(res.status).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("refuse un username invalide sans appeler Meta", async () => {
    const fetchMock = mockMeta({});
    const res = await POST(req({ username: "pas valide !", text: "Bonjour" }));
    expect(res.status).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("renvoie not_available sans envoyer si le créateur n'a pas de messaging_id", async () => {
    const fetchMock = mockMeta({ search: { data: [] } });
    const res = await POST(req({ username: "johndoe", text: "Bonjour" }));
    expect(res.status).toBe(422);
    expect((await res.json()).status).toBe("not_available");
    expect(sendCalls(fetchMock)).toHaveLength(0);
  });

  it("traduit un code d'erreur d'envoi et enregistre l'échec", async () => {
    const fetchMock = mockMeta({
      search: { data: [{ username: "johndoe", messaging_id: "123" }] },
      send: { error: { message: "raw", code: 100, error_subcode: 2207094, fbtrace_id: "F1" } },
      sendStatus: 400,
    });
    const res = await POST(req({ username: "johndoe", text: "Bonjour" }));
    expect(res.status).toBe(502);
    const body = await res.json();
    expect(body.status).toBe("send_error");
    expect(body.message).toBe("Limite atteinte : 250 créateurs contactés en 24 heures.");
    expect(sendCalls(fetchMock)).toHaveLength(1);
    expect(getStore().listHistory(5)[0].status).toBe("failed");
  });

  it("renvoie timeout (504) sans relance et enregistre 'uncertain'", async () => {
    let sends = 0;
    const fetchMock = vi.fn(async (input: string, init?: RequestInit) => {
      if (init?.method === "POST") {
        sends += 1;
        const err = new Error("aborted");
        err.name = "TimeoutError";
        throw err;
      }
      return new Response(JSON.stringify({ data: [{ username: "johndoe", messaging_id: "123" }] }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    });
    vi.stubGlobal("fetch", fetchMock);

    const res = await POST(req({ username: "johndoe", text: "Bonjour" }));
    expect(res.status).toBe(504);
    expect((await res.json()).status).toBe("timeout");
    expect(sends).toBe(1);
    expect(getStore().listHistory(5)[0].status).toBe("uncertain");
  });

  it("enregistre un envoi réussi dans l'historique SQLite", async () => {
    mockMeta({
      search: { data: [{ username: "johndoe", messaging_id: "123" }] },
      send: { message_id: "mid.hist" },
    });
    await POST(req({ username: "johndoe", text: "Historique" }));
    const [item] = getStore().listHistory(5);
    expect(item).toMatchObject({ source: "single", username: "johndoe", text: "Historique", status: "sent", message_id: "mid.hist" });
  });

  it("applique la limite : 2 messages par créateur sur 30 jours", async () => {
    mockMeta({
      search: { data: [{ username: "johndoe", messaging_id: "123" }] },
      send: { message_id: "mid.x" },
    });
    expect((await POST(req({ username: "johndoe", text: "Un" }))).status).toBe(200);
    expect((await POST(req({ username: "johndoe", text: "Deux" }))).status).toBe(200);

    const fetchMock = mockMeta({});
    const res = await POST(req({ username: "johndoe", text: "Trois" }));
    expect(res.status).toBe(429);
    expect((await res.json()).status).toBe("quota_reached");
    expect(sendCalls(fetchMock)).toHaveLength(0);
  });

  it("renvoie config_error si aucun compte n'est connecté", async () => {
    resetStore();
    const fetchMock = mockMeta({});
    const res = await POST(req({ username: "johndoe", text: "Bonjour" }));
    expect((await res.json()).status).toBe("config_error");
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
