import { NextResponse } from "next/server";
import { getStore } from "@/lib/db";
import { MESSAGE_MAX_BYTES } from "@/lib/invitations";

const MAX_ITEMS = 200;
const MAX_RAW_LENGTH = 200;

/** File, statistiques et créateur courant pour le mode téléphone (interrogé toutes les 2 s). */
export async function GET(request: Request) {
  const store = getStore();
  const now = new Date();
  const campaign = new URL(request.url).searchParams.get("campaign") ?? undefined;
  return NextResponse.json({
    status: "ok",
    invitations: store.listInvitations(campaign),
    stats: store.stats(now),
    phone: store.currentForPhone(now),
  });
}

/** Ajout d'un lot. Chaque ligne est vérifiée séparément ; les refus sont renvoyés avec leur raison. */
export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ status: "error", code: "invalid_json" }, { status: 400 });
  }

  const payload = body as { campaign?: unknown; items?: unknown };
  if (!Array.isArray(payload.items) || payload.items.length === 0 || payload.items.length > MAX_ITEMS) {
    return NextResponse.json({ status: "error", code: "invalid_items" }, { status: 400 });
  }

  const items: { raw: string; message: string }[] = [];
  for (const item of payload.items as unknown[]) {
    const entry = item as { raw?: unknown; message?: unknown };
    if (typeof entry.raw !== "string" || entry.raw.length > MAX_RAW_LENGTH) {
      return NextResponse.json({ status: "error", code: "invalid_items" }, { status: 400 });
    }
    if (typeof entry.message !== "string" || Buffer.byteLength(entry.message, "utf8") > MESSAGE_MAX_BYTES * 4) {
      return NextResponse.json({ status: "error", code: "invalid_items" }, { status: 400 });
    }
    items.push({ raw: entry.raw, message: entry.message });
  }

  const campaign =
    typeof payload.campaign === "string" && payload.campaign.trim() !== ""
      ? payload.campaign.trim().slice(0, 80)
      : "Campagne";

  const results = getStore().createInvitations(items, campaign, new Date());
  const created = results.filter((r) => r.ok && !r.already).length;
  return NextResponse.json({ status: "ok", created, results });
}
