import { describe, expect, it, vi } from "vitest";
import { copyText } from "@/lib/copy";
import { buildManualMessage, isGreetingOnly, validateManualMessage } from "@/lib/manual-dm";
import { translate } from "@/lib/i18n";

describe("modèles cold DM", () => {
  it("chaque modèle est valide, rendu avec le compte, et n'est pas une simple salutation", () => {
    for (const lang of ["fr", "en"] as const) {
      for (const id of ["1", "2", "3"]) {
        const template = translate(lang, `manual.tpl.${id}.text`);
        expect(template).toContain("{{username}}");
        const text = buildManualMessage(template, "hamza_dev");
        expect(text).toContain("hamza_dev");
        expect(text).not.toContain("{{username}}");
        expect(validateManualMessage(text).ok).toBe(true);
        expect(isGreetingOnly(text, "hamza_dev")).toBe(false);
      }
    }
  });
});

describe("copyText", () => {
  it("copie via navigator.clipboard quand l'API fonctionne", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    const execCopy = vi.fn().mockReturnValue(true);
    const outcome = await copyText("Bonjour x, merci", { writeText, execCopy });
    expect(outcome).toBe("clipboard");
    expect(writeText).toHaveBeenCalledWith("Bonjour x, merci");
    expect(execCopy).not.toHaveBeenCalled();
  });

  it("passe au secours execCommand quand l'API clipboard échoue", async () => {
    const writeText = vi.fn().mockRejectedValue(new Error("NotAllowedError"));
    const execCopy = vi.fn().mockReturnValue(true);
    const outcome = await copyText("Bonjour x, merci", { writeText, execCopy });
    expect(outcome).toBe("fallback");
    expect(execCopy).toHaveBeenCalledWith("Bonjour x, merci");
  });

  it("renvoie failed quand tout échoue", async () => {
    const writeText = vi.fn().mockRejectedValue(new Error("denied"));
    const execCopy = vi.fn().mockReturnValue(false);
    expect(await copyText("Bonjour x, merci", { writeText, execCopy })).toBe("failed");
  });

  it("renvoie failed sans lever d'erreur quand le secours lève une exception", async () => {
    const writeText = vi.fn().mockRejectedValue(new Error("denied"));
    const execCopy = vi.fn(() => {
      throw new Error("unsupported");
    });
    expect(await copyText("texte", { writeText, execCopy })).toBe("failed");
  });

  it("renvoie failed sans API disponible", async () => {
    expect(await copyText("texte", {})).toBe("failed");
  });
});

describe("isGreetingOnly", () => {
  it("détecte une salutation seule", () => {
    expect(isGreetingOnly("Bonjour fettah, ", "fettah")).toBe(true);
    expect(isGreetingOnly("Bonjour @fettah", "fettah")).toBe(true);
    expect(isGreetingOnly("Bonsoir fettah !", "fettah")).toBe(true);
  });

  it("accepte un message avec du contenu", () => {
    expect(isGreetingOnly("Bonjour fettah, on collabore ?", "fettah")).toBe(false);
  });

  it("ne confond pas un username de type ponctuation avec du vide", () => {
    expect(isGreetingOnly("Bonjour wayo.ads, merci", "wayo.ads")).toBe(false);
  });
});
