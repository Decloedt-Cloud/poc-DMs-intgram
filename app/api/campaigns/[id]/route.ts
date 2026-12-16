import { connection } from "next/server";
import { getStore } from "@/lib/db";

/**
 * Statuts d'une campagne (interrogé toutes les 2 secondes par la page).
 * Ne renvoie jamais messaging_id ni le texte rendu.
 */
export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> },
): Promise<Response> {
  await connection();

  const { id } = await context.params;
  const store = getStore();
  const campaign = store.getCampaign(id);

  if (!campaign) {
    return Response.json(
      { status: "not_found", message: "Campagne introuvable." },
      { status: 404, headers: { "Cache-Control": "no-store" } },
    );
  }

  const invitations = store.listInvitations(id).map((inv) => ({
    username: inv.username,
    status: inv.status,
    attempts: inv.attempts,
    next_attempt_at: inv.next_attempt_at,
    message_id: inv.message_id,
    sent_at: inv.sent_at,
    error_message: inv.error_message,
    error_code: inv.error_code,
    error_subcode: inv.error_subcode,
    updated_at: inv.updated_at,
  }));

  return Response.json(
    {
      status: "ok",
      campaign: {
        id: campaign.id,
        created_at: campaign.created_at,
        message_template: campaign.message_template,
      },
      invitations,
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}
