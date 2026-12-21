import { NextResponse } from "next/server";
import { getStore } from "@/lib/db";
import { getLastSendError, parseMatchBody, queuedIds } from "@/lib/wayo-match";

/** Wayo Ads appelle cette route après le matching : les créateurs entrent dans la file et l'envoi part sur les téléphones. */
export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ status: "error", code: "invalid_json" }, { status: 400 });
  }

  const parsed = parseMatchBody(body);
  if (!parsed.ok) {
    return NextResponse.json({ status: "error", code: parsed.code }, { status: 400 });
  }

  const results = getStore().createInvitations(parsed.request.items, parsed.request.campaign, new Date(), "api");
  const ids = queuedIds(results);
  const rejected = results.flatMap((result) =>
    result.ok ? [] : [{ username: result.input, reason: result.reason }],
  );

  return NextResponse.json(
    {
      status: "accepted",
      campaign: parsed.request.campaign,
      queued: results.flatMap((result) => (result.ok ? [{ id: result.id, username: result.username }] : [])),
      rejected,
      send: parsed.request.send && ids.length > 0 ? "queued" : "skipped",
      statusUrl: ids.length > 0 ? `/api/wayo/match?ids=${ids.join(",")}` : null,
    },
    { status: 202 },
  );
}

/** Suit l'envoi des créateurs renvoyés par le matching. */
export async function GET(request: Request) {
  const raw = new URL(request.url).searchParams.get("ids") ?? "";
  const ids = raw
    .split(",")
    .map(Number)
    .filter((id) => Number.isInteger(id) && id > 0);
  if (ids.length === 0) {
    return NextResponse.json({ status: "error", code: "invalid_ids" }, { status: 400 });
  }
  const store = getStore();
  const invitations = ids.flatMap((id) => {
    const row = store.getInvitation(id);
    if (!row) return [];
    return [
      {
        id: row.id,
        username: row.username,
        status: row.status,
        error_message: row.error_message,
        sent_at: row.sent_at,
      },
    ];
  });
  return NextResponse.json({ status: "ok", sendError: getLastSendError(), invitations });
}
