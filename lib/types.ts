/** Réponses renvoyées par POST /api/messaging-id (partagées client / serveur). */
export type MessagingIdResponse =
  | { status: "found"; username: string; messagingId: string; sandbox: boolean }
  | { status: "not_available"; username: string; message: string; availableUsernames?: string[] }
  | { status: "invalid_username"; message: string }
  | { status: "config_error"; message: string; missing: string[] }
  | {
      status: "meta_error";
      message: string;
      code: number | null;
      error_subcode: number | null;
      fbtrace_id: string | null;
    };

/** Réponses renvoyées par POST /api/send-dm. Aucun messaging_id n'y figure. */
export type SendDmResponse =
  | {
      status: "sent";
      username: string;
      /** Accepté par Meta : ce n'est pas la preuve de réception. */
      messageId: string;
      historyId: number;
      httpStatus: number;
      recipientIdDiffers: boolean;
      deliveryStatus: "unconfirmed";
    }
  | { status: "invalid_input"; message: string }
  | { status: "config_error"; message: string; missing: string[] }
  | { status: "not_available"; message: string }
  | { status: "quota_reached"; message: string }
  | {
      status: "meta_error";
      message: string;
      code: number | null;
      error_subcode: number | null;
      fbtrace_id: string | null;
    }
  | {
      status: "send_error";
      message: string;
      code: number | null;
      error_subcode: number | null;
      fbtrace_id: string | null;
    }
  | { status: "timeout"; message: string };

/** Suggestions locales (comptes déjà cherchés et testeurs Meta). Aucun messaging_id. */
export type SuggestionItem = { username: string; source: "recent" | "tester" };
export type SuggestionsResponse = { status: "ok"; suggestions: SuggestionItem[] };

/** Réponse de GET /api/profile : profil professionnel et disponibilité du DM automatique. */
export type ProfileResponse =
  | {
      status: "ok";
      username: string;
      profileStatus: "found" | "not_found" | "permission_missing" | "error";
      profile: {
        username: string;
        name: string | null;
        profilePictureUrl: string | null;
        followersCount: number | null;
        mediaCount: number | null;
      } | null;
      permission: string | null;
      dmAvailable: boolean | null;
      rateLimited: boolean;
      cached: boolean;
    }
  | { status: "invalid_input"; message: string }
  | { status: "config_error"; message: string; missing: string[] };