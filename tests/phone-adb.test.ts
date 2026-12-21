import { describe, expect, it, vi, beforeEach, type Mock } from "vitest";
import { spawnSync } from "node:child_process";
import { adbPhoneDriver } from "@/lib/phone-driver";

vi.mock("node:child_process", () => ({
  spawnSync: vi.fn(),
}));

vi.mock("@/lib/phone-config", () => ({
  PHONE_CONFIG: {
    inputX: 300,
    inputY: 2100,
    sendX: 1000,
    sendY: 2100,
    loadDelay: 0,
    typeDelay: 0,
    sendDelay: 0,
  },
}));

describe("adbPhoneDriver", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("renvoie une erreur si aucun appareil n'est détecté", async () => {
    (spawnSync as Mock).mockReturnValue({ stdout: "List of devices attached\n", status: 0 });

    const result = await adbPhoneDriver.sendMessage("testuser", "Hello");
    if (result.ok) throw new Error("aurait dû échouer");
    expect(result.code).toBe("device_error");
  });

  it("simule l'envoi via des commandes adb shell", async () => {
    // 1. Mock adb devices
    (spawnSync as Mock).mockImplementation((_cmd: string, args: string[]) => {
      if (args.includes("devices")) {
        return { stdout: "List of devices attached\nSERIAL\tdevice\n", status: 0 };
      }
      return { stdout: "", status: 0 };
    });

    const result = await adbPhoneDriver.sendMessage("testuser", "Hello world");
    expect(result.ok).toBe(true);

    // Vérifie que les commandes shell ont été appelées
    const calls = (spawnSync as Mock).mock.calls;
    // index 0: devices, index 1: am start, index 2: input tap (champ), index 3: input text, index 4: input tap (envoyer)
    const amCall = calls.some(
      (c: unknown[]) =>
        Array.isArray(c[1]) &&
        c[1].includes("am") &&
        c[1].includes("-n") &&
        c[1].includes("com.instagram.android/com.instagram.url.UrlHandlerLauncherActivity") &&
        c[1].includes("https://ig.me/m/testuser"),
    );
    const tapCall = calls.some((c: unknown[]) => Array.isArray(c[1]) && c[1].some((arg: string) => arg === "tap"));
    const textCall = calls.some((c: unknown[]) =>
      Array.isArray(c[1]) &&
      c[1].some((arg: string) => arg === "text") &&
      c[1].some((arg: string) => typeof arg === "string" && arg.includes("Hello"))
    );

    expect(amCall).toBe(true);
    expect(tapCall).toBe(true);
    expect(textCall).toBe(true);
  }, 15000);
});
