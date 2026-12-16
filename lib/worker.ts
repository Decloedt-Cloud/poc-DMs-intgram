import type { MetaConfig } from "./config";
import type { SendResult } from "./send-dm";
import type { Store } from "./store";

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

export type Sender = (
  messagingId: string,
  text: string,
  config: MetaConfig,
) => Promise<SendResult>;

export type ProcessOutcome =
  | "idle"
  | "sent"
  | "uncertain"
  | "not_eligible"
  | "failed"
  | "retry_scheduled"
  | "stop_token";

/**
 * Traite une seule invitation : réservation atomique, envoi, puis
 * classification du résultat selon le plan de la campagne.
 */
export async function processNext(
  store: Store,
  config: MetaConfig,
  send: Sender,
  clock: () => Date = () => new Date(),
): Promise<ProcessOutcome> {
  const now = clock();
  const nowIso = now.toISOString();
  const inv = store.claimNext(nowIso);
  if (!inv) return "idle";

  const result = await send(inv.messaging_id, inv.text, config);

  switch (result.status) {
    case "sent":
      store.markSent(inv.id, result.messageId, nowIso);
      return "sent";

    case "timeout":
      // Pas de relance : le DM est peut-être parti.
      store.markStatus(inv.id, "uncertain", { message: result.message }, nowIso);
      return "uncertain";

    case "send_error": {
      const err = {
        message: result.message,
        code: result.code,
        error_subcode: result.error_subcode,
        fbtrace_id: result.fbtrace_id,
      };

      if (result.code === 190) {
        // Token invalide ou expiré : on remet en file sans compter d'essai,
        // le worker s'arrête pour que l'opérateur fournisse un nouveau token.
        store.requeue(inv.id, null, err, nowIso, false);
        return "stop_token";
      }

      switch (result.error_subcode) {
        case 2207092:
        case 2207093:
          store.markStatus(inv.id, "not_eligible", err, nowIso);
          return "not_eligible";
        case 2207094:
          store.requeue(inv.id, new Date(now.getTime() + HOUR_MS).toISOString(), err, nowIso, true);
          return "retry_scheduled";
        case 2207096:
          store.requeue(inv.id, new Date(now.getTime() + DAY_MS).toISOString(), err, nowIso, true);
          return "retry_scheduled";
        case 2207095:
          store.markStatus(inv.id, "failed", err, nowIso);
          return "failed";
        default:
          store.markStatus(inv.id, "failed", err, nowIso);
          return "failed";
      }
    }
  }
}

export type WorkerOptions = {
  store: Store;
  config: MetaConfig;
  send: Sender;
  idleMs: number;
  log: (line: string) => void;
  clock?: () => Date;
  sleep?: (ms: number) => Promise<void>;
  /** Pour les tests : nombre maximal d'itérations. Absent = boucle infinie. */
  maxIterations?: number;
};

export type WorkerExit = "stopped_token" | "done";

/**
 * Boucle du worker : d'abord récupération des envois interrompus, puis
 * traitement séquentiel d'une invitation à la fois.
 */
export async function runWorker(options: WorkerOptions): Promise<WorkerExit> {
  const clock = options.clock ?? (() => new Date());
  const sleep =
    options.sleep ?? ((ms: number) => new Promise((resolve) => setTimeout(resolve, ms)));

  const recovered = options.store.recoverSending(clock().toISOString());
  if (recovered > 0) {
    options.log(
      `${recovered} envoi(s) interrompu(s) au démarrage passé(s) en uncertain (le DM a peut-être été envoyé).`,
    );
  }

  for (let i = 0; options.maxIterations === undefined || i < options.maxIterations; i++) {
    const outcome = await processNext(options.store, options.config, options.send, clock);

    if (outcome === "stop_token") {
      options.log(
        "Erreur de token Meta (190) : invitation remise en file, worker arrêté. Reconnectez Instagram depuis l'accueil, puis relancez le worker.",
      );
      return "stopped_token";
    }

    if (outcome === "idle") {
      await sleep(options.idleMs);
    } else {
      options.log(`Invitation traitée : ${outcome}`);
    }
  }

  return "done";
}
