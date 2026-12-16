import { loadMetaConfig, type ConfigResult } from "./config";
import { getStore } from "./db";

/** Configuration Meta pour les routes et le worker : compte connecté + variables d'application. */
export function loadConfigFromStore(env: NodeJS.ProcessEnv = process.env): ConfigResult {
  return loadMetaConfig(env, getStore().getConnection());
}

export function configErrorMessage(missing: string[]): string {
  return `Configuration incomplète : ${missing.join(", ")}. Connectez Instagram et vérifiez le fichier .env.local, puis relancez le serveur.`;
}
