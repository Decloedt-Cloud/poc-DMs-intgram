import { describe, expect, it } from "vitest";
import {
  findTooLongRendering,
  renderMessage,
  validateCampaignInput,
} from "@/lib/campaign";

describe("renderMessage", () => {
  it("remplace toutes les occurrences de {{username}}", () => {
    expect(renderMessage("Hi {{username}}, {{username}}!", "johndoe")).toBe(
      "Hi johndoe, johndoe!",
    );
  });

  it("laisse un texte sans variable inchangé", () => {
    expect(renderMessage("Bonjour", "johndoe")).toBe("Bonjour");
  });
});

describe("validateCampaignInput", () => {
  it("normalise les usernames et supprime les doublons", () => {
    const result = validateCampaignInput({
      text: "  Salut {{username}}  ",
      usernames: ["@JohnDoe", "johndoe", "https://instagram.com/Other"],
    });
    expect(result).toEqual({
      ok: true,
      template: "Salut {{username}}",
      usernames: ["johndoe", "other"],
    });
  });

  it("refuse un message vide", () => {
    expect(validateCampaignInput({ text: "  ", usernames: ["a"] }).ok).toBe(false);
  });

  it("refuse une liste vide", () => {
    expect(validateCampaignInput({ text: "Bonjour", usernames: [] }).ok).toBe(false);
  });

  it("refuse plus de 200 créateurs", () => {
    const usernames = Array.from({ length: 201 }, (_, i) => `user${i}`);
    expect(validateCampaignInput({ text: "Bonjour", usernames }).ok).toBe(false);
  });

  it("refuse un username invalide", () => {
    expect(validateCampaignInput({ text: "Bonjour", usernames: ["pas valide"] }).ok).toBe(false);
  });
});

describe("findTooLongRendering", () => {
  it("compte les octets après remplacement, pas avant", () => {
    // Le modèle fait 11 octets à lui seul, mais 1000 octets après remplacement
    // ne doivent pas être refusés ; 1001 doivent l'être.
    const template = "{{username}}";
    expect(findTooLongRendering(template, ["a".repeat(1000)])).toBeNull();
    expect(findTooLongRendering(template, ["a".repeat(1001)])).toEqual({
      username: "a".repeat(1001),
      bytes: 1001,
    });
  });

  it("détecte le dépassement d'un seul destinataire", () => {
    // "Bonjour " (8) + 995 + " " (1) = 1004 octets : seul ce destinataire dépasse.
    const long = "b".repeat(995);
    const result = findTooLongRendering("Bonjour {{username}} ", ["short", long]);
    expect(result?.username).toBe(long);
  });
});
