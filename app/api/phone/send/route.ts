import { NextResponse } from "next/server";
import { getStore } from "@/lib/db";
import { adbPhoneDriver } from "@/lib/phone-driver";

export async function POST(request: Request) {
  let body: { id?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ status: "error", code: "invalid_json" }, { status: 400 });
  }

  const id = Number(body.id);
  if (!Number.isInteger(id) || id <= 0) {
    return NextResponse.json({ status: "error", code: "invalid_id" }, { status: 400 });
  }

  const store = getStore();
  const invitation = store.getInvitation(id);
  if (!invitation) {
    return NextResponse.json({ status: "error", code: "not_found" }, { status: 404 });
  }

  if (invitation.status !== "ready" && invitation.status !== "opened") {
    return NextResponse.json({ status: "error", code: "invalid_status" }, { status: 409 });
  }

  // 1. Marquer comme ouvert (si pas déjà fait)
  const now = new Date();
  if (invitation.status === "ready") {
    store.transition(id, "opened", now);
  }

  // 2. Tenter l'envoi ADB
  const result = await adbPhoneDriver.sendMessage(invitation.username, invitation.message);
  if (!result.ok) {
    if (result.message.includes("paramètres de sécurité")) {
      store.releaseClaim(id, result.message);
    } else {
      store.transition(id, "unreachable", now, { errorMessage: result.message });
    }
    return NextResponse.json({ status: "error", code: result.code, message: result.message }, { status: 500 });
  }

  // 3. Succès : marquer comme envoyé
  const transition = store.transition(id, "sent", now);
  if (!transition.ok) {
    return NextResponse.json({ status: "error", code: "transition_failed" }, { status: 500 });
  }

  return NextResponse.json({ status: "ok", invitation: transition.invitation });
}
