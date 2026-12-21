import { describe, expect, it } from "vitest";
import { isGreetingOnly, importListText, parseBatch, renderTemplate, validateMessage, MESSAGE_MAX_BYTES } from "@/lib/invitations";
import { normalizeUsername } from "@/lib/username";

describe("normalizeUsername (nom, @nom, URL)", () => {
  it.each([
    ["hamza_dev", "hamza_dev"],
    ["@Hamza_Dev", "hamza_dev"],
    ["  @simo.drati  ", "simo.drati"],
    ["https://www.instagram.com/Morocan_Dev/", "morocan_dev"],
    ["instagram.com/fettah.allam?hl=fr", "fettah.allam"],
  ])("accepte %s -> %s", (input, expected) => {
    expect(normalizeUsername(input)).toEqual({ ok: true, username: expected });
  });

  it.each([
    "ha za",
    "élodie",
    "a".repeat(31),
    "",
    "   ",
    "https://example.com/hamza",
    "https://instagram.com/",
    42,
  ])("refuse %p", (input) => {
    expect(normalizeUsername(input).ok).toBe(false);
  });
});

describe("messages d'invitation", () => {
  it("détecte une salutation seule, avec ou sans le nom du créateur", () => {
    expect(isGreetingOnly("Bonjour", "hamza_dev")).toBe(true);
    expect(isGreetingOnly("Bonjour @hamza_dev !", "hamza_dev")).toBe(true);
    expect(isGreetingOnly("Salut hamza_dev, hello", "hamza_dev")).toBe(true);
    expect(isGreetingOnly("Bonjour hamza_dev, on collabore ?", "hamza_dev")).toBe(false);
  });

  it("valide : vide, trop long, salutation seule, sinon ok", () => {
    expect(validateMessage("   ", "hamza")).toEqual({ ok: false, reason: "empty" });
    expect(validateMessage("Bonjour", "hamza")).toEqual({ ok: false, reason: "greeting_only" });
    expect(validateMessage("é".repeat(MESSAGE_MAX_BYTES), "hamza")).toEqual({ ok: false, reason: "too_long" });
    expect(validateMessage("Bonjour hamza, proposition Wayo Ads ?", "hamza")).toEqual({ ok: true });
  });

  it("remplace {{username}} et {{detail}} sans toucher au reste", () => {
    expect(renderTemplate("Bonjour {{username}}, {{detail}} Voulez-vous ?", { username: "hamza", detail: "Vos reels." })).toBe(
      "Bonjour hamza, Vos reels. Voulez-vous ?",
    );
    expect(renderTemplate("Bonjour {{username}}{{detail}}", { username: "hamza" })).toBe("Bonjour hamza");
  });

  it("lit un lot : une ligne par créateur, « nom | détail » optionnel, lignes vides ignorées", () => {
    expect(parseBatch("hamza_dev | très bon reel\n\n@simo\r\n  morocan_dev  |  ")).toEqual([
      { raw: "hamza_dev", detail: "très bon reel" },
      { raw: "@simo", detail: "" },
      { raw: "morocan_dev", detail: "" },
    ]);
  });

  it("importe un txt ou un csv en lot « nom | détail »", () => {
    expect(importListText("kouchina5\n@wayo.ads | reels\n")).toBe("kouchina5\n@wayo.ads | reels");
    expect(importListText("username,detail\nkouchina5,reels mode\n")).toBe("kouchina5 | reels mode");
    expect(importListText("nom;détail\nsimo;collab")).toBe("simo | collab");
  });
});
