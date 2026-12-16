import { connection } from "next/server";
import { getStore } from "@/lib/db";
import type { DeliveryStatus } from "@/lib/store";

type DeliveryResponse =
  | { status: "ok"; id: number; deliveryStatus: DeliveryStatus }
  | { status: "invalid_input"; message: string }
  | { status: "not_found"; message: string };

function json(body: DeliveryResponse, status: number): Response {
  return Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
}

/**
 * Enregistre à la main la réception d'un envoi unitaire, après vérification
 * sur le téléphone du créateur. Ce n'est jamais déduit de Meta.
 */
export async function POST(request: Request): Promise<Response> {
  await connection();

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return json({ status: "invalid_input", message: "JSON attendu." }, 400);
  }

  const record = (typeof body === "object" && body !== null ? body : {}) as Record<string, unknown>;
  const id = record.id;
  if (typeof id !== "number" || !Number.isSafeInteger(id) || id <= 0) {
    return json({ status: "invalid_input", message: "Identifiant d'envoi invalide." }, 400);
  }

  const status = record.deliveryStatus;
  if (status !== "received" && status !== "not_received") {
    return json({ status: "invalid_input", message: "Choisissez « Réception confirmée » ou « Non reçu »." }, 400);
  }

  const updated = getStore().setDeliveryStatus(id, status, new Date().toISOString());
  if (!updated) {
    return json({ status: "not_found", message: "Envoi introuvable." }, 404);
  }

  return json({ status: "ok", id, deliveryStatus: status }, 200);
}
