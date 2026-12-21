import { spawnSync } from "node:child_process";
import { adbSpawnEnv, getAdbPath, listPhoneConnections, type ReadyPhone } from "./adb";
import { PHONE_CONFIG } from "./phone-config";

const busyPhones = new Set<string>();

/** Vrai si ce téléphone est déjà en train d'envoyer un message. */
export function isPhoneBusy(serial: string): boolean {
  return busyPhones.has(serial);
}

export type PhoneDriverResult =
  | { ok: true }
  | { ok: false; code: "not_implemented" | "device_error" | "adb_error"; message: string };

export interface PhoneDriver {
  sendMessage(username: string, text: string, target?: ReadyPhone): Promise<PhoneDriverResult>;
}

/** Pilote ADB : automatise les clics et la saisie sur Instagram. */
export const adbPhoneDriver: PhoneDriver = {
  async sendMessage(username: string, text: string, target?: ReadyPhone) {
    const adb = getAdbPath();

    let phone = target;
    if (!phone) {
      const listed = listPhoneConnections(adb);
      if (!listed.ok) {
        return { ok: false, code: "device_error", message: listed.check.message };
      }
      phone = listed.phones[0];
    }
    if (busyPhones.has(phone.serial)) {
      return { ok: false, code: "device_error", message: "Ce téléphone envoie déjà un message." };
    }
    busyPhones.add(phone.serial);
    const prefix = ["-P", String(phone.port), "-s", phone.serial];

    const run = (args: string[]) => spawnSync(adb, [...prefix, ...args], { encoding: "utf8", env: adbSpawnEnv() });
    const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

    try {
      const run = (args: string[]) => spawnSync(adb, [...prefix, ...args], { encoding: "utf8", env: adbSpawnEnv() });
      const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

      // 2. Ouvrir la discussion dans Instagram uniquement.
      // Le lien https est aussi pris par Chrome et SnapTube : on vise l'activité Instagram,
      // sinon ColorOS affiche le choix d'application.
      const url = `https://ig.me/m/${username}`;
      run([
        "shell",
        "am",
        "start",
        "-n",
        "com.instagram.android/com.instagram.url.UrlHandlerLauncherActivity",
        "-a",
        "android.intent.action.VIEW",
        "-d",
        url,
      ]);
      await sleep(7000); // On laisse vraiment le temps de charger

      // 3. Récupérer la structure de l'écran pour trouver les boutons
      run(["shell", "uiautomator", "dump", "/sdcard/ui.xml"]);
      const dump = run(["shell", "cat", "/sdcard/ui.xml"]).stdout || "";

      // Fonction pour extraire les coordonnées du centre d'un élément
      const getCoords = (id: string) => {
        const match = dump.match(new RegExp(`resource-id="${id}".*?bounds="\\[(\\d+),(\\d+)\\]\\[(\\d+),(\\d+)\\]"`));
        if (!match) return null;
        const [x1, y1, x2, y2] = [Number(match[1]), Number(match[2]), Number(match[3]), Number(match[4])];
        return { x: Math.floor((x1 + x2) / 2), y: Math.floor((y1 + y2) / 2) };
      };

      // Identifiants Instagram officiels
      const textField = getCoords("com.instagram.android:id/row_thread_composer_edittext");
      const sendBtn = getCoords("com.instagram.android:id/row_thread_composer_send_button_container") || 
                      getCoords("com.instagram.android:id/row_thread_composer_send_button_background");

      let targetX = textField?.x ?? PHONE_CONFIG.inputX;
      let targetY = textField?.y ?? PHONE_CONFIG.inputY;

      // 4. Cliquer sur le champ de texte
      const tap = run(["shell", "input", "tap", String(targetX), String(targetY)]);
      const tapError = `${tap.stderr ?? ""}\n${tap.stdout ?? ""}`;
      if (tap.status !== 0 || tapError.includes("INJECT_EVENTS")) {
        throw new Error(
          "Ce téléphone bloque les clics automatiques. Dans Options pour les développeurs, active « Débogage USB (paramètres de sécurité) », puis relance l'envoi.",
        );
      }
      await sleep(1500);

      // 5. Saisir le texte (on nettoie tout ce qui peut bloquer)
      const cleanText = text
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .replace(/[^a-zA-Z0-9\s.,!?]/g, "") // On ne garde que le strict nécessaire
        .replace(/ /g, "%s");

      run(["shell", "input", "text", cleanText]);
      await sleep(2000);

      // 6. Scanner l'écran APRÈS avoir écrit pour trouver le bouton Envoyer actif
      run(["shell", "uiautomator", "dump", "/sdcard/ui_after.xml"]);
      const dumpAfter = run(["shell", "cat", "/sdcard/ui_after.xml"]).stdout || "";
      
      const getCoordsFromDump = (xml: string, id: string) => {
        const match = xml.match(new RegExp(`resource-id="${id}".*?bounds="\\[(\\d+),(\\d+)\\]\\[(\\d+),(\\d+)\\]"`));
        if (!match) return null;
        const [x1, y1, x2, y2] = [Number(match[1]), Number(match[2]), Number(match[3]), Number(match[4])];
        return { x: Math.floor((x1 + x2) / 2), y: Math.floor((y1 + y2) / 2) };
      };

      const sendBtnActive = getCoordsFromDump(dumpAfter, "com.instagram.android:id/row_thread_composer_send_button_container") || 
                            getCoordsFromDump(dumpAfter, "com.instagram.android:id/row_thread_composer_send_button_background") ||
                            getCoordsFromDump(dumpAfter, "com.instagram.android:id/row_thread_composer_send_button_icon");

      if (sendBtnActive) {
        run(["shell", "input", "tap", String(sendBtnActive.x), String(sendBtnActive.y)]);
      } else {
        // Fallback ultime : clic sur les coordonnées que nous avons vues sur ta capture
        run(["shell", "input", "tap", "964", "1242"]);
      }
      
      // 7. Validation finale (Entrée + D-Pad Center)
      run(["shell", "input", "keyevent", "66"]);
      run(["shell", "input", "keyevent", "23"]);
      
      return { ok: true };
    } catch (err) {
      return {
        ok: false,
        code: "adb_error",
        message: err instanceof Error ? err.message : String(err),
      };
    } finally {
      busyPhones.delete(phone.serial);
    }
  },
};

/** Pilote par défaut (manuel). */
export const manualPhoneDriver: PhoneDriver = {
  async sendMessage() {
    return {
      ok: false,
      code: "not_implemented",
      message: "Envoi automatique non disponible. Copiez le message et envoyez-le depuis Instagram.",
    };
  },
};
