import { NextResponse } from "next/server";
import { getStore } from "@/lib/db";

/** Annule la dernière action d'invitation (un opt-out annule les lignes du créateur ensemble). */
export async function POST() {
  const result = getStore().undoLast();
  if (!result.ok) {
    return NextResponse.json({ status: "error", code: result.reason }, { status: 409 });
  }
  return NextResponse.json({ status: "ok", restored: result.invitations.length });
}
