import { describe, expect, it } from "vitest";
import { checkDevices, parseAdbDevices, reverseArgs } from "@/lib/adb";
import { manualPhoneDriver } from "@/lib/phone-driver";
import { copyText } from "@/lib/copy";

const ONE_DEVICE = "List of devices attached\nR58N123ABC\tdevice\n\n";

describe("parseAdbDevices", () => {
  it("lit les appareils et ignore l'en-tête et les messages du démon", () => {
    const out = "* daemon not running; starting now at tcp:5037\n* daemon started successfully\nList of devices attached\nR58N1\tdevice\nABC\tunauthorized\n";
    expect(parseAdbDevices(out)).toEqual([
      { serial: "R58N1", state: "device" },
      { serial: "ABC", state: "unauthorized" },
    ]);
  });

  it("renvoie une liste vide quand rien n'est branché", () => {
    expect(parseAdbDevices("List of devices attached\n\n")).toEqual([]);
  });
});

describe("checkDevices : erreurs de connexion adb", () => {
  it("adb absent", () => {
    expect(checkDevices(null)).toMatchObject({ ok: false, code: "adb_missing" });
  });

  it("aucun appareil", () => {
    expect(checkDevices([])).toMatchObject({ ok: false, code: "no_device" });
  });

  it("plusieurs appareils : refus, aucun n'est choisi au hasard", () => {
    const result = checkDevices(parseAdbDevices("List of devices attached\nA\tdevice\nB\tdevice\n"));
    expect(result).toMatchObject({ ok: false, code: "multiple_devices" });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.message).toContain("2 appareils");
  });

  it("téléphone non autorisé", () => {
    expect(checkDevices(parseAdbDevices("List of devices attached\nA\tunauthorized\n"))).toMatchObject({
      ok: false,
      code: "unauthorized",
    });
  });

  it("téléphone hors ligne", () => {
    expect(checkDevices(parseAdbDevices("List of devices attached\nA\toffline\n"))).toMatchObject({
      ok: false,
      code: "offline",
    });
  });

  it("un seul appareil autorisé : ok avec son numéro de série", () => {
    expect(checkDevices(parseAdbDevices(ONE_DEVICE))).toEqual({ ok: true, serial: "R58N123ABC" });
  });

  it("tunnel adb : expose le port 4000 au téléphone", () => {
    expect(reverseArgs(4000)).toEqual(["reverse", "tcp:4000", "tcp:4000"]);
  });
});

describe("pont téléphone : aucun envoi automatique", () => {
  it("le pilote par défaut refuse l'envoi et renvoie un message clair", async () => {
    const result = await manualPhoneDriver.sendMessage("hamza_dev", "Bonjour");
    expect(result).toMatchObject({ ok: false, code: "not_implemented" });
  });
});

describe("copie du message (3 cas)", () => {
  it("API presse-papiers disponible : copie directe", async () => {
    expect(await copyText("Bonjour", { writeText: async () => {} })).toBe("clipboard");
  });

  it("API refusée : secours execCommand", async () => {
    const outcome = await copyText("Bonjour", {
      writeText: async () => {
        throw new Error("refus");
      },
      execCopy: () => true,
    });
    expect(outcome).toBe("fallback");
  });

  it("tout échoue : échec propre, pas d'exception", async () => {
    const outcome = await copyText("Bonjour", {
      writeText: async () => {
        throw new Error("refus");
      },
      execCopy: () => false,
    });
    expect(outcome).toBe("failed");
  });
});
