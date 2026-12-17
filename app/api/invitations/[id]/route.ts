import { NextResponse } from "next/server";
import { getStore } from "@/lib/db";
import type { InvitationAction } from "@/lib/store";

const ACTIONS: readonly InvitationAction[] = ["opened", "sent", "replied", "skipped", "unreachable", "opted_out"];

/** Change le statut d'une invitation (ouvert, envoyé, a répondu, passé, injoignable, opt-out). */
export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id: rawId } = await params;
  const id = Number(rawId);
  if (!Number.isInteger(id) || id <= 0) {
    return NextResponse.json({ status: "error", code: "invalid_id" }, { status: 400 });
  }

  let body: { action?: unknown; note?: unknown };
  try {
    body = (await request.json()) as { action?: unknown; note?: unknown };
  } catch {
    return NextResponse.json({ status: "error", code: "invalid_json" }, { status: 400 });
  }

  if (typeof body.action !== "string" || !ACTIONS.includes(body.action as InvitationAction)) {
    return NextResponse.json({ status: "error", code: "invalid_action" }, { status: 400 });
  }
  const note = typeof body.note === "string" ? body.note.slice(0, 200) : undefined;

  const result = getStore().transition(id, body.action as InvitationAction, new Date(), { note });
  if (!result.ok) {
    const httpStatus = result.reason === "not_found" ? 404 : 409;
    return NextResponse.json({ status: "error", code: result.reason }, { status: httpStatus });
  }
  return NextResponse.json({ status: "ok", invitation: result.invitation });
}
