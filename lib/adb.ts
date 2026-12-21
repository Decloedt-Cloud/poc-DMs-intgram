import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

export type AdbDevice = { serial: string; state: string };

/**
 * Retourne le chemin vers adb.exe (emplacement connu, puis PATH).
 * Un terminal déjà ouvert ne recharge pas le PATH utilisateur : on teste donc les fichiers directement.
 */
export function getAdbPath(): string {
  const candidates = [
    path.join("D:", "WAYO", "platform-tools", "platform-tools", "adb.exe"),
    process.env.LOCALAPPDATA
      ? path.join(process.env.LOCALAPPDATA, "Android", "platform-tools", "adb.exe")
      : "",
  ];
  for (const candidate of candidates) {
    if (candidate && fs.existsSync(/*turbopackIgnore: true*/ candidate)) return candidate;
  }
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

export type DeviceProblem = Extract<DeviceCheck, { ok: false }>;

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

/** Le journal USB d'adb peut remplir le tampon et bloquer `spawnSync`. */
export function adbSpawnEnv(): NodeJS.ProcessEnv {
  const env = { ...process.env };
  delete env.ADB_TRACE;
  return env;
}

function isEmulator(serial: string): boolean {
  return serial.startsWith("emulator-");
}

/** `checkDevices` peut réussir ; ici on ne garde que l'échec. */
function asProblem(devices: AdbDevice[] | null): DeviceProblem {
  const check = checkDevices(devices);
  if (check.ok) {
    return {
      ok: false,
      code: "multiple_devices",
      message: `${devices?.length ?? 0} appareils connectés. Gardez un seul téléphone branché.`,
    };
  }
  return check;
}

/** Ports TCP écoutés par un processus adb.exe. */
export function listAdbServerPorts(): number[] {
  const tasks = spawnSync("tasklist", ["/FI", "IMAGENAME eq adb.exe", "/FO", "CSV", "/NH"], {
    encoding: "utf8",
    windowsHide: true,
    timeout: 5000,
  });
  const adbPids = new Set<string>();
  for (const line of String(tasks.stdout ?? "").split(/\r?\n/)) {
    const match = line.match(/"adb\.exe","(\d+)"/i);
    if (match) adbPids.add(match[1]);
  }
  const netstat = spawnSync("netstat", ["-ano", "-p", "tcp"], {
    encoding: "utf8",
    windowsHide: true,
    timeout: 5000,
  });
  const ports = new Set<number>();
  for (const line of String(netstat.stdout ?? "").split(/\r?\n/)) {
    const match = line.match(/:(\d+)\s+\S+\s+LISTENING\s+(\d+)/);
    if (match && adbPids.has(match[2])) ports.add(Number(match[1]));
  }
  if (ports.size === 0) ports.add(5037);
  return [...ports];
}

export type ReadyPhone = { port: number; serial: string };

export type PhoneList =
  | { ok: true; phones: ReadyPhone[] }
  | { ok: false; check: DeviceProblem };

/**
 * Tous les téléphones USB autorisés, émulateurs ignorés.
 * Un autre serveur adb peut déjà détenir les téléphones : on interroge chaque serveur.
 */
export function listPhoneConnections(adbBin: string): PhoneList {
  let sawAdb = false;
  const phones: ReadyPhone[] = [];
  const seen = new Set<string>();
  let unauthorized = 0;
  let offline = 0;

  for (const port of listAdbServerPorts()) {
    const result = spawnSync(adbBin, ["-P", String(port), "devices"], {
      encoding: "utf8",
      windowsHide: true,
      timeout: 8000,
      env: adbSpawnEnv(),
    });
    if (result.error && (result.error as NodeJS.ErrnoException).code === "ENOENT") {
      return { ok: false, check: asProblem(null) };
    }
    sawAdb = true;
    for (const device of parseAdbDevices(result.stdout ?? "")) {
      if (isEmulator(device.serial) || seen.has(device.serial)) continue;
      seen.add(device.serial);
      if (device.state === "device") phones.push({ port, serial: device.serial });
      else if (device.state === "unauthorized") unauthorized += 1;
      else offline += 1;
    }
  }

  if (!sawAdb) return { ok: false, check: asProblem(null) };
  if (phones.length > 0) return { ok: true, phones };
  if (unauthorized > 0) {
    return {
      ok: false,
      check: {
        ok: false,
        code: "unauthorized",
        message: "Téléphone non autorisé. Acceptez l'empreinte RSA sur le téléphone, puis relancez le script.",
      },
    };
  }
  if (offline > 0) {
    return {
      ok: false,
      check: { ok: false, code: "offline", message: "Téléphone hors ligne. Débranchez et rebranchez le câble USB." },
    };
  }
  return { ok: false, check: asProblem([]) };
}

export type PhoneConnection =
  | { ok: true; port: number; serial: string }
  | { ok: false; check: DeviceProblem };

/**
 * Un seul téléphone USB. Plusieurs téléphones passent par `listPhoneConnections`.
 */
export function selectPhoneConnection(adbBin: string): PhoneConnection {
  const listed = listPhoneConnections(adbBin);
  if (!listed.ok) return listed;
  if (listed.phones.length !== 1) {
    return {
      ok: false,
      check: asProblem(listed.phones.map((phone) => ({ serial: phone.serial, state: "device" }))),
    };
  }
  return { ok: true, port: listed.phones[0].port, serial: listed.phones[0].serial };
}
