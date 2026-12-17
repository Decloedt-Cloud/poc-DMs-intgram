import { beforeEach, describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
  process.env.POC_DB_PATH = ":memory:";
});

import { GET, POST } from "@/app/api/invitations/route";
import { PATCH } from "@/app/api/invitations/[id]/route";
import { POST as UNDO } from "@/app/api/invitations/undo/route";
import { GET as EXPORT } from "@/app/api/invitations/export/route";
import { getStore } from "@/lib/db";

function jsonRequest(body: unknown): Request {
  return new Request("http://127.0.0.1:4000/api", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

function patch(id: string, body: unknown) {
  return PATCH(jsonRequest(body), { params: Promise.resolve({ id }) });
}

describe("routes /api/invitations", () => {
  beforeEach(() => {
    getStore().clearInvitations();
  });

  it("POST ajoute un lot et renvoie la raison de chaque refus", async () => {
    const res = await POST(
      jsonRequest({
        campaign: "Printemps",
        items: [
          { raw: "hamza_dev", message: "Bonjour hamza_dev, proposition Wayo Ads ?" },
          { raw: "simo", message: "Bonjour" },
        ],
      }),
    );
    const json = (await res.json()) as { created: number; results: { ok: boolean; reason?: string }[] };
    expect(res.status).toBe(200);
    expect(json.created).toBe(1);
    expect(json.results[1]).toMatchObject({ ok: false, reason: "greeting_only" });
  });

  it("POST refuse un corps mal formé (400)", async () => {
    expect((await POST(jsonRequest({ items: [] }))).status).toBe(400);
    expect((await POST(jsonRequest({ items: [{ raw: 3, message: "x" }] }))).status).toBe(400);
  });

  it("PATCH : action inconnue 400, identifiant inconnu 404, transition interdite 409", async () => {
    const [created] = getStore().createInvitations([{ raw: "hamza", message: "Bonjour hamza, proposition ?" }], "Test", new Date());
    const id = String(created.ok ? created.id : 0);
    expect((await patch(id, { action: "supprimer" })).status).toBe(400);
    expect((await patch("abc", { action: "sent" })).status).toBe(400);
    expect((await patch("999999", { action: "sent" })).status).toBe(404);
    expect((await patch(id, { action: "replied" })).status).toBe(409);
  });

  it("PATCH applique une action, puis l'annulation la défait", async () => {
    const [created] = getStore().createInvitations([{ raw: "hamza", message: "Bonjour hamza, proposition ?" }], "Test", new Date());
    const id = created.ok ? created.id : 0;
    const res = await patch(String(id), { action: "opened" });
    expect(res.status).toBe(200);
    expect(((await res.json()) as { invitation: { status: string } }).invitation.status).toBe("opened");

    const undone = await UNDO();
    expect(undone.status).toBe(200);
    expect(getStore().getInvitation(id)?.status).toBe("ready");
    expect((await UNDO()).status).toBe(409);
  });

  it("GET renvoie la file, les statistiques et le créateur courant", async () => {
    getStore().createInvitations([{ raw: "hamza", message: "Bonjour hamza, proposition ?" }], "Test", new Date());
    const json = (await (await GET(new Request("http://127.0.0.1:4000/api/invitations"))).json()) as {
      status: string;
      invitations: unknown[];
      stats: { replyRate: number };
      phone: { current: { username: string } | null };
    };
    expect(json.status).toBe("ok");
    expect(json.invitations).toHaveLength(1);
    expect(json.stats.replyRate).toBe(0);
    expect(json.phone.current?.username).toBe("hamza");
  });

  it("export CSV : BOM, en-têtes, et pas de champ message", async () => {
    getStore().createInvitations([{ raw: "hamza", message: "Bonjour hamza, proposition ?" }], "Test", new Date());
    const res = await EXPORT(new Request("http://127.0.0.1:4000/api/invitations/export"));
    const bytes = Buffer.from(await res.arrayBuffer());
    const text = bytes.toString("utf8");
    expect(res.headers.get("Content-Type")).toContain("text/csv");
    expect(bytes.subarray(0, 3)).toEqual(Buffer.from([0xef, 0xbb, 0xbf]));
    expect(text).toContain("statut");
    expect(text).toContain("hamza");
    expect(text).not.toContain("proposition");
  });
});
