import { spawnSync } from "node:child_process";
import path from "node:path";

export type AdbDevice = { serial: string; state: string };

/**
 * Retourne le chemin vers adb.exe (local au projet ou système).
 */
export function getAdbPath(): string {
  // 1. Chemin local téléchargé par l'agent
  const localAdb = path.join("D:", "WAYO", "platform-tools", "platform-tools", "adb.exe");
  try {
    const res = spawnSync(localAdb, ["--version"]);
    if (res.status === 0) return localAdb;
  } catch {
    /* ignore */
  }
  // 2. Repli vers adb dans le PATH système
  return "adb";
}

/** Analyse la sortie de `adb devices` (ignore l'en-tête et les messages du démon). */
export function parseAdbDevices(output: string): AdbDevice[] {
  return output
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line !== "" && !line.startsWith("List of devices") && !line.startsWith("*"))
    .map((line) => {
      const [serial, state = "unknown"] = line.split(/\s+/);
      return { serial, state };
    });
}

export type DeviceCheck =
  | { ok: true; serial: string }
  | { ok: false; code: "adb_missing" | "no_device" | "multiple_devices" | "unauthorized" | "offline"; message: string };

/**
 * Vérifie qu'exactement un appareil est connecté et autorisé.
 * `devices` vaut null si la commande adb est introuvable.
 */
export function checkDevices(devices: AdbDevice[] | null): DeviceCheck {
  if (devices === null) {
    return {
      ok: false,
      code: "adb_missing",
      message: "adb est introuvable. Installez Android platform-tools et ajoutez-le au PATH.",
    };
  }
  if (devices.length === 0) {
    return {
      ok: false,
      code: "no_device",
      message: "Aucun téléphone détecté. Branchez le téléphone en USB et activez le débogage USB.",
    };
  }
  if (devices.length > 1) {
    return {
      ok: false,
      code: "multiple_devices",
      message: `${devices.length} appareils connectés. Gardez un seul téléphone branché.`,
    };
  }
  const [device] = devices;
  if (device.state === "unauthorized") {
    return {
      ok: false,
      code: "unauthorized",
      message: "Téléphone non autorisé. Acceptez l'empreinte RSA sur le téléphone, puis relancez le script.",
    };
  }
  if (device.state === "offline") {
    return { ok: false, code: "offline", message: "Téléphone hors ligne. Débranchez et rebranchez le câble USB." };
  }
  if (device.state !== "device") {
    return { ok: false, code: "offline", message: `Téléphone dans un état inattendu : ${device.state}.` };
  }
  return { ok: true, serial: device.serial };
}

/** Arguments de `adb reverse` : expose le serveur local (127.0.0.1:4000) au téléphone. */
export function reverseArgs(port: number): string[] {
  return ["reverse", `tcp:${port}`, `tcp:${port}`];
}
