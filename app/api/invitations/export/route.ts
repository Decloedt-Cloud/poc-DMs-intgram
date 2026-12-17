import { getStore } from "@/lib/db";
import { toCsv } from "@/lib/csv";

/** Export CSV de la file. Le message n'est pas exporté : seules les colonnes de suivi le sont. */
export async function GET(request: Request) {
  const campaign = new URL(request.url).searchParams.get("campaign") ?? undefined;
  const rows = getStore().listInvitations(campaign);
  const csv = toCsv(
    ["id", "campagne", "username", "statut", "cree_le", "ouvert_le", "envoye_le", "repondu_le", "note"],
    rows.map((r) => [
      r.id,
      r.campaign,
      r.username,
      r.status,
      r.created_at,
      r.opened_at,
      r.sent_at,
      r.replied_at,
      r.note,
    ]),
  );
  return new Response(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": 'attachment; filename="invitations.csv"',
      "Cache-Control": "no-store",
    },
  });
}
