// Formes des réponses de /api/outreach et /api/outreach/resolve (partagées client / serveur, sans accès base).
import type { Routing } from "./outreach";
import type { OutreachStatus } from "./outreach-run";

export type OutreachResolveResponse =
  | { status: "ok"; sandbox: boolean; hasInbound: boolean; routing: Routing }
  | { status: "invalid_input"; message: string };

export type OutreachSendResponse =
  | {
      status: "ok";
      sandbox: boolean;
      attempt: {
        channel: string;
        status: OutreachStatus;
        messageId: string | null;
        errorMessage: string | null;
        createdAt: string;
      };
    }
  | { status: "invalid_input"; message: string };

/** Événement émis après un envoi : la page recharge ACTIVITÉ. */
export const OUTREACH_EVENT = "wayo:outreach";
