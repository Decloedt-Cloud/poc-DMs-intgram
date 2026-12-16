import { DM_MAX_BYTES } from "./send-dm";
import { normalizeUsername } from "./username";

export const CAMPAIGN_MAX_RECIPIENTS = 200;
export const TEMPLATE_VARIABLE = "{{username}}";

export function byteLength(text: string): number {
  return new TextEncoder().encode(text).length;
}

/** Remplace {{username}} par le username (les autres textes sont inchangés). */
export function renderMessage(template: string, username: string): string {
  return template.split(TEMPLATE_VARIABLE).join(username);
}

export type CampaignInputResult =
  | { ok: true; template: string; usernames: string[] }
  | { ok: false; message: string };

/**
 * Valide le corps d'une campagne : un modèle non vide et une liste de
 * usernames normalisés, sans doublon, dans la limite autorisée.
 */
export function validateCampaignInput(body: unknown): CampaignInputResult {
  const record =
    typeof body === "object" && body !== null
      ? (body as Record<string, unknown>)
      : {};

  if (typeof record.text !== "string" || record.text.trim() === "") {
    return { ok: false, message: "Le message ne peut pas être vide." };
  }
  const template = record.text.trim();

  if (!Array.isArray(record.usernames) || record.usernames.length === 0) {
    return { ok: false, message: "Sélectionnez au moins un créateur." };
  }
  if (record.usernames.length > CAMPAIGN_MAX_RECIPIENTS) {
    return {
      ok: false,
      message: `Une campagne est limitée à ${CAMPAIGN_MAX_RECIPIENTS} créateurs.`,
    };
  }

  const usernames: string[] = [];
  const seen = new Set<string>();
  for (const raw of record.usernames) {
    const normalized = normalizeUsername(raw);
    if (!normalized.ok) return { ok: false, message: normalized.message };
    if (!seen.has(normalized.username)) {
      seen.add(normalized.username);
      usernames.push(normalized.username);
    }
  }

  return { ok: true, template, usernames };
}

/** Premier username dont le message rendu dépasse 1000 octets, sinon null. */
export function findTooLongRendering(
  template: string,
  usernames: string[],
): { username: string; bytes: number } | null {
  for (const username of usernames) {
    const bytes = byteLength(renderMessage(template, username));
    if (bytes > DM_MAX_BYTES) return { username, bytes };
  }
  return null;
}
