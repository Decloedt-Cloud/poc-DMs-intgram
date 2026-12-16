import Database from "better-sqlite3";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { MetaConfig } from "@/lib/config";
import { sendDm } from "@/lib/send-dm";
import { openStore, type Store } from "@/lib/store";
import { processNext, runWorker, type Sender } from "@/lib/worker";

const NOW = new Date("2026-12-15T12:00:00.000Z");
const config: MetaConfig = {
  graphVersion: "v25.0",
  appSecret: "test-secret",
  pageAccessToken: "test-token-123",
  igUserId: "17841400000000000",
  pageId: "586649791188356",
  sandbox: true,
};
const clock = () => NOW;
const log = () => {};

let raw: Database.Database;
let store: Store;

beforeEach(() => {
  raw = new Database(":memory:");
  store = openStore(raw);
});

afterEach(() => {
  raw.close();
});

/** Fetch simulé pour l'envoi : répond selon la liste fournie, sans réseau réel. */
function sendWith(response: () => Response | Promise<Response>) {
  const calls: { url: string; init?: RequestInit }[] = [];
  const fetchImpl = vi.fn(async (url: string, init?: RequestInit) => {
    calls.push({ url, init });
    return response();
  });
  const send: Sender = (messagingId, text, cfg) =>
    sendDm(messagingId, text, cfg, fetchImpl);
  return { send, fetchImpl, calls };
}

function metaError(code: number, subcode: number | null) {
  return () =>
    new Response(
      JSON.stringify({
        error: {
          message: `Meta error ${code}/${subcode}`,
          code,
          error_subcode: subcode,
          fbtrace_id: "TRACE",
        },
      }),
      { status: 400, headers: { "Content-Type": "application/json" } },
    );
}

function seed(usernames: string[]) {
  store.createCampaign(
    "c1",
    "Bonjour {{username}}",
    NOW.toISOString(),
    usernames.map((u) => ({ username: u, messagingId: `id-${u}`, text: `Bonjour ${u}` })),
  );
}

function statusOf(username: string) {
  return store.listInvitations("c1").find((r) => r.username === username)!;
}

describe("processNext : classification des résultats", () => {
  it("envoi réussi : sent avec message_id et heure", async () => {
    seed(["a"]);
    const { send } = sendWith(() =>
      new Response(JSON.stringify({ message_id: "mid.1" }), { status: 200 }),
    );
    expect(await processNext(store, config, send, clock)).toBe("sent");
    const row = statusOf("a");
    expect(row.status).toBe("sent");
    expect(row.message_id).toBe("mid.1");
    expect(row.sent_at).toBe(NOW.toISOString());
  });

  it.each([2207092, 2207093])("%i : not_eligible", async (subcode) => {
    seed(["a"]);
    const { send } = sendWith(metaError(100, subcode));
    expect(await processNext(store, config, send, clock)).toBe("not_eligible");
    expect(statusOf("a").status).toBe("not_eligible");
    expect(statusOf("a").error_subcode).toBe(subcode);
  });

  it("2207094 : remis en queued dans 1 heure", async () => {
    seed(["a"]);
    const { send } = sendWith(metaError(100, 2207094));
    expect(await processNext(store, config, send, clock)).toBe("retry_scheduled");
    const row = statusOf("a");
    expect(row.status).toBe("queued");
    expect(row.next_attempt_at).toBe("2026-12-15T13:00:00.000Z");
    expect(row.attempts).toBe(1);
  });

  it("2207096 : remis en queued dans 24 heures", async () => {
    seed(["a"]);
    const { send } = sendWith(metaError(100, 2207096));
    expect(await processNext(store, config, send, clock)).toBe("retry_scheduled");
    expect(statusOf("a").next_attempt_at).toBe("2026-12-16T12:00:00.000Z");
  });

  it("2207095 : failed, sans nouvel essai", async () => {
    seed(["a"]);
    const { send } = sendWith(metaError(100, 2207095));
    expect(await processNext(store, config, send, clock)).toBe("failed");
    const row = statusOf("a");
    expect(row.status).toBe("failed");
    expect(row.next_attempt_at).toBeNull();
    expect(row.attempts).toBe(0);
  });

  it("erreur inconnue : failed (pas de relance automatique)", async () => {
    seed(["a"]);
    const { send } = sendWith(metaError(999, null));
    expect(await processNext(store, config, send, clock)).toBe("failed");
  });

  it("timeout : uncertain, un seul appel Meta, aucune relance", async () => {
    seed(["a"]);
    const { send, fetchImpl } = sendWith(() => {
      const err = new Error("aborted");
      err.name = "TimeoutError";
      throw err;
    });
    expect(await processNext(store, config, send, clock)).toBe("uncertain");
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(statusOf("a").status).toBe("uncertain");
    // Plus rien à traiter : pas de relance.
    expect(await processNext(store, config, send, clock)).toBe("idle");
  });

  it("coupure réseau : uncertain, aucune relance", async () => {
    seed(["a"]);
    const { send, fetchImpl } = sendWith(() => {
      throw new TypeError("fetch failed");
    });
    expect(await processNext(store, config, send, clock)).toBe("uncertain");
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(statusOf("a").status).toBe("uncertain");
  });

  it("file vide : idle, aucun appel à Meta", async () => {
    const { send, fetchImpl } = sendWith(() => new Response("{}"));
    expect(await processNext(store, config, send, clock)).toBe("idle");
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});

describe("runWorker", () => {
  it("code 190 : remet en queued, arrête le worker sans toucher à la suite", async () => {
    seed(["a", "b"]);
    const { send, fetchImpl } = sendWith(metaError(190, 463));

    const exit = await runWorker({
      store,
      config,
      send,
      idleMs: 0,
      log,
      clock,
      sleep: async () => {},
    });

    expect(exit).toBe("stopped_token");
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(statusOf("a").status).toBe("queued");
    expect(statusOf("a").attempts).toBe(0);
    expect(statusOf("b").status).toBe("queued");
  });

  it("redémarrage : les envois 'sending' interrompus passent en uncertain", async () => {
    seed(["a", "b"]);
    store.claimNext(NOW.toISOString()); // simulation d'un crash pendant l'envoi de 'a'
    const { send, fetchImpl } = sendWith(() => new Response("{}"));

    const exit = await runWorker({
      store,
      config,
      send,
      idleMs: 0,
      log,
      clock,
      sleep: async () => {},
      maxIterations: 0,
    });

    expect(exit).toBe("done");
    expect(statusOf("a").status).toBe("uncertain");
    expect(statusOf("b").status).toBe("queued");
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("envoie les invitations une à une, dans l'ordre", async () => {
    seed(["a", "b"]);
    const { send, calls } = sendWith(() =>
      new Response(JSON.stringify({ message_id: "mid" }), { status: 200 }),
    );

    await runWorker({
      store,
      config,
      send,
      idleMs: 0,
      log,
      clock,
      sleep: async () => {},
      maxIterations: 2,
    });

    expect(calls).toHaveLength(2);
    expect(JSON.parse(String(calls[0].init?.body)).recipient.id).toBe("id-a");
    expect(JSON.parse(String(calls[1].init?.body)).recipient.id).toBe("id-b");
    expect(statusOf("a").status).toBe("sent");
    expect(statusOf("b").status).toBe("sent");
  });
});
