import { connection } from "next/server";
import { getStore } from "@/lib/db";
import { normalizeUsername } from "@/lib/username";

/** Indique si ce compte a déjà été contacté (API, campagne ou envoi manuel confirmé). */
export async function GET(request: Request): Promise<Response> {
  await connection();
  const headers = { "Cache-Control": "no-store" };

  const username = normalizeUsername(new URL(request.url).searchParams.get("username"));
  if (!username.ok) {
    return Response.json({ status: "invalid_input", message: username.message }, { status: 400, headers });
  }

  const prior = getStore().countPriorContacts(username.username);
  return Response.json(
    { status: "ok", contactedBefore: prior.count > 0, count: prior.count, lastAt: prior.lastAt },
    { headers },
  );
}