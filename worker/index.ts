/**
 * Processus séparé : npm run worker
 * Charge .env.local, utilise le compte Instagram connecté, puis envoie les
 * invitations une à une. Ne journalise jamais de token ni de secret.
 */
import { getStore } from "../lib/db";
import { configErrorMessage, loadConfigFromStore } from "../lib/route-config";
import { sendDm } from "../lib/send-dm";
import { runWorker } from "../lib/worker";

const IDLE_MS = 5_000;

function log(line: string): void {
  console.log(`[worker ${new Date().toISOString()}] ${line}`);
}

async function main(): Promise<void> {
  try {
    process.loadEnvFile(".env.local");
  } catch {
    log("Fichier .env.local introuvable : les variables doivent être dans l'environnement.");
  }

  const configResult = loadConfigFromStore();
  if (!configResult.ok) {
    log(configErrorMessage(configResult.missing));
    process.exitCode = 1;
    return;
  }

  log(`Worker démarré. File surveillée toutes les ${IDLE_MS / 1000} secondes.`);

  const exit = await runWorker({
    store: getStore(),
    config: configResult.config,
    send: (messagingId, text, config) => sendDm(messagingId, text, config),
    idleMs: IDLE_MS,
    log,
  });

  log(exit === "stopped_token" ? "Worker arrêté." : "Worker terminé.");
}

main().catch((error: unknown) => {
  // Message générique : pas de détail pouvant contenir des valeurs sensibles.
  log(`Erreur inattendue du worker (${error instanceof Error ? error.name : "inconnue"}).`);
  process.exitCode = 1;
});
