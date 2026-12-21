import { describe, expect, it } from "vitest";
import { parseMatchBody, queuedIds, WAYO_TEMPLATE } from "@/lib/wayo-match";
import { renderTemplate } from "@/lib/invitations";

describe("matching Wayo Ads", () => {
  it("prépare le message depuis le modèle quand le créateur n'en a pas", () => {
    const parsed = parseMatchBody({
      creators: [{ username: "@ziko.atif_ne", detail: "Tes reels." }],
    });
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.request.send).toBe(true);
    expect(parsed.request.campaign).toBe("Wayo Ads");
    expect(parsed.request.items[0]?.message).toBe(
      renderTemplate(WAYO_TEMPLATE, { username: "ziko.atif_ne", detail: "Tes reels." }),
    );
  });

  it("garde le message fourni par le matching", () => {
    const parsed = parseMatchBody({
      send: false,
      campaign: "Test",
      creators: [{ username: "amine.allam49", message: "Bonjour amine.allam49, une collaboration ?" }],
    });
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.request.send).toBe(false);
    expect(parsed.request.items[0]?.message).toContain("collaboration");
  });

  it("refuse un lot vide", () => {
    expect(parseMatchBody({ creators: [] })).toEqual({ ok: false, code: "invalid_creators" });
  });

  it("ne garde que les identifiants acceptés", () => {
    expect(
      queuedIds([
        { ok: true, id: 4, username: "a" },
        { ok: false, input: "??", reason: "invalid_username" },
      ]),
    ).toEqual([4]);
  });
});
