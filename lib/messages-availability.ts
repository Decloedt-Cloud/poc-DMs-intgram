import type { ApiFailure } from "./messages";

export const SANDBOX_UNAVAILABLE = {
  reason: "sandbox" as const,
  message:
    "Disponible après validation de l'app. En mode test, Meta n'autorise pas la lecture des conversations.",
  code: null,
  error_subcode: null,
  fbtrace_id: null,
};

/** Message français expliquant un refus de Meta, avec le détail renvoyé par Meta. */
export function unavailableFromMeta(failure: ApiFailure) {
  return {
    reason: "meta" as const,
    message:
      "Meta a refusé l'accès aux conversations. L'application n'a probablement pas encore la permission de lecture des messages (Advanced Access) ou le compte n'est pas validé. Détail Meta : " +
      failure.message,
    code: failure.code,
    error_subcode: failure.error_subcode,
    fbtrace_id: failure.fbtrace_id,
  };
}
