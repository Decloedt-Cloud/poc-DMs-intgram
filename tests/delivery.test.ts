import Database from "better-sqlite3";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
  process.env.POC_DB_PATH = ":memory:";
});

vi.mock("next/server", async (importOriginal) => {
  const original = await importOriginal<typeof import("next/server")>();
  return { ...original, connection: async () => {} };
});

import { POST as sendRoute } from "@/app/api/send-dm/route";
import { POST as deliveryRoute } from "@/app/api/send-dm/delivery/route";
import { getStore } from "@/lib/db";
import { computeAppSecretProof } from "@/lib/meta";
import { sendDm } from "@/lib/send-dm";
import { openStore } from "@/lib/store";
import type { MetaConfig } from "@/lib/config";
import { clearAppEnv, resetStore, seedConnection, setAppEnv } from "./helpers";

const TOKEN = "test-token-123";
const SECRET = "test-secret";
const PAGE_ID = "586649791188356";

const config: MetaConfig = {
  graphVersion: "v25.0",
  appSecret: SECRET,
  pageAccessToken: TOKEN,
  igUserId: "17841400000000000",
  pageId: PAGE_ID,
  sandbox: false,
};

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

/** Simule Meta : recherche (GET) et envoi (POST /messages). Aucun DM réel. */
function mockMeta(send: unknown, sendStatus = 200) {
  const fetchMock = vi.fn(async (input: string, init?: RequestInit) => {
    if (init?.method === "POST") return jsonResponse(send, sendStatus);
    return jsonResponse({ data: [{ username: "johndoe", messaging_id: "REQ-ID" }] });
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

function sendRequest(body: unknown): Request {
  return new Request("http://localhost:4000/api/send-dm", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

function deliveryRequest(body: unknown): Request {
  return new Request("http://localhost:4000/api/send-dm/delivery", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

beforeEach(() => {
  setAppEnv(true);
  resetStore();
  seedConnection(TOKEN, PAGE_ID);
});

afterEach(() => {
  clearAppEnv();
  resetStore();
  vi.unstubAllGlobals();
});

describe("requête d'envoi construite (fetch simulé)", () => {
  it("POST /{version}/{PAGE_ID}/messages avec le corps JSON attendu et le token de Page", async () => {
    const fetchMock = vi.fn(async () => jsonResponse({ recipient_id: "REQ-ID", message_id: "mid.1" }));
    const result = await sendDm("REQ-ID", "Bonjour", config, fetchMock);
    expect(result.status).toBe("sent");

    const [rawUrl, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    const url = new URL(rawUrl);
    expect(init.method).toBe("POST");
    expect(url.origin + url.pathname).toBe(`https://graph.facebook.com/v25.0/${PAGE_ID}/messages`);
    expect(url.searchParams.get("access_token")).toBe(TOKEN);
    expect(url.searchParams.get("appsecret_proof")).toBe(computeAppSecretProof(TOKEN, SECRET));
    expect(JSON.parse(String(init.body))).toEqual({
      recipient: { id: "REQ-ID" },
      message: { text: "Bonjour" },
      folder: "partnership",
    });
  });

  it("renvoie le code HTTP, le message_id et le recipient_id de Meta", async () => {
    const fetchMock = vi.fn(async () => jsonResponse({ recipient_id: "OTHER-ID", message_id: "mid.2" }));
    const result = await sendDm("REQ-ID", "Bonjour", config, fetchMock);
    expect(result).toEqual({ status: "sent", messageId: "mid.2", recipientId: "OTHER-ID", httpStatus: 200 });
  });

  it("renvoie httpStatus pour une erreur Meta", async () => {
    const fetchMock = vi.fn(async () =>
      jsonResponse({ error: { message: "x", code: 100, error_subcode: 2207094, fbtrace_id: "F" } }, 400),
    );
    const result = await sendDm("REQ-ID", "Bonjour", config, fetchMock);
    expect(result).toMatchObject({ status: "send_error", httpStatus: 400, error_subcode: 2207094 });
  });
});

describe("enregistrement de chaque envoi dans SQLite", () => {
  it("enregistre code HTTP, recipient_id, messaging_id demandé, version et date UTC", async () => {
    mockMeta({ recipient_id: "REQ-ID", message_id: "mid.rec" });
    const res = await sendRoute(sendRequest({ username: "johndoe", text: "Bonjour" }));
    const body = await res.json();
    expect(res.status).toBe(200);

    const row = getStore().getDmHistory(body.historyId)!;
    expect(row).toMatchObject({
      status: "sent",
      message_id: "mid.rec",
      http_status: 200,
      recipient_id: "REQ-ID",
      requested_messaging_id: "REQ-ID",
      graph_version: "v25.0",
      recipient_differs: 0,
      delivery_status: "unconfirmed",
    });
    expect(String(row.created_at)).toMatch(/Z$/);
  });

  it("signale un recipient_id différent sans le traiter comme une erreur", async () => {
    mockMeta({ recipient_id: "OTHER-ID", message_id: "mid.diff" });
    const res = await sendRoute(sendRequest({ username: "johndoe", text: "Bonjour" }));
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body).toMatchObject({ status: "sent", recipientIdDiffers: true });
    expect(getStore().getDmHistory(body.historyId)).toMatchObject({
      status: "sent",
      recipient_id: "OTHER-ID",
      requested_messaging_id: "REQ-ID",
      recipient_differs: 1,
    });
  });

  it("enregistre aussi le code HTTP en cas d'échec", async () => {
    mockMeta({ error: { message: "x", code: 100, error_subcode: 2207095, fbtrace_id: "F" } }, 400);
    await sendRoute(sendRequest({ username: "johndoe", text: "Bonjour" }));
    const [item] = getStore().listHistory(1);
    expect(item.status).toBe("failed");
    const row = getStore().getDmHistory(item.id!)!;
    expect(row).toMatchObject({ http_status: 400, requested_messaging_id: "REQ-ID" });
  });

  it("ne renvoie jamais le token ni le secret dans la réponse", async () => {
    mockMeta({ recipient_id: "OTHER-ID", message_id: "mid.safe" });
    const res = await sendRoute(sendRequest({ username: "johndoe", text: "Bonjour" }));
    const text = await res.text();
    expect(text).not.toContain(TOKEN);
    expect(text).not.toContain(SECRET);
    expect(text).not.toContain("REQ-ID");
  });
});

describe("réception confirmée à la main", () => {
  async function sentId(): Promise<number> {
    mockMeta({ recipient_id: "REQ-ID", message_id: "mid.d" });
    const body = await (await sendRoute(sendRequest({ username: "johndoe", text: "Bonjour" }))).json();
    return body.historyId as number;
  }

  it("marque la réception confirmée ou non reçue", async () => {
    const id = await sentId();
    const ok = await deliveryRoute(deliveryRequest({ id, deliveryStatus: "received" }));
    expect(await ok.json()).toEqual({ status: "ok", id, deliveryStatus: "received" });
    expect(getStore().getDmHistory(id)).toMatchObject({ delivery_status: "received" });

    await deliveryRoute(deliveryRequest({ id, deliveryStatus: "not_received" }));
    expect(getStore().getDmHistory(id)).toMatchObject({ delivery_status: "not_received" });
  });

  it("refuse une valeur inconnue", async () => {
    const id = await sentId();
    const res = await deliveryRoute(deliveryRequest({ id, deliveryStatus: "probablement" }));
    expect(res.status).toBe(400);
    expect(getStore().getDmHistory(id)).toMatchObject({ delivery_status: "unconfirmed" });
  });

  it("refuse un identifiant invalide ou inconnu", async () => {
    expect((await deliveryRoute(deliveryRequest({ id: "1", deliveryStatus: "received" }))).status).toBe(400);
    expect((await deliveryRoute(deliveryRequest({ id: -1, deliveryStatus: "received" }))).status).toBe(400);
    expect((await deliveryRoute(deliveryRequest({ id: 99999, deliveryStatus: "received" }))).status).toBe(404);
  });
});

describe("migration d'une base créée avant cette version", () => {
  it("ajoute les colonnes de suivi à dm_history sans perdre les lignes existantes", () => {
    const db = new Database(":memory:");
    db.exec(`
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
      INSERT INTO dm_history (created_at, username, text, status, message_id)
      VALUES ('2026-12-01T10:00:00.000Z', 'old', 'a', 'sent', 'mid.old');
    `);

    const store = openStore(db);
    const columns = (db.prepare("PRAGMA table_info(dm_history)").all() as { name: string }[]).map((c) => c.name);
    expect(columns).toEqual(expect.arrayContaining(["http_status", "recipient_id", "delivery_status", "graph_version"]));

    const [old] = store.listHistory(5);
    expect(old).toMatchObject({ username: "old", message_id: "mid.old", delivery_status: "unconfirmed" });
    store.close();
  });
});
