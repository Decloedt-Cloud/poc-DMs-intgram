import { describe, expect, it } from "vitest";
import { normalizeUsername } from "@/lib/username";

describe("normalizeUsername", () => {
  it.each([
    ["nomducompte", "nomducompte"],
    ["  NomDuCompte  ", "nomducompte"],
    ["@NomDuCompte", "nomducompte"],
    ["@@nom", "nom"],
    ["john.doe_99", "john.doe_99"],
    ["https://www.instagram.com/John.Doe/", "john.doe"],
    ["http://instagram.com/johndoe?hl=fr", "johndoe"],
    ["instagram.com/johndoe", "johndoe"],
    ["https://m.instagram.com/johndoe/reels/", "johndoe"],
    ["a".repeat(30), "a".repeat(30)],
  ])("accepte %j -> %j", (input, expected) => {
    expect(normalizeUsername(input)).toEqual({ ok: true, username: expected });
  });

  it.each([
    [""],
    ["   "],
    ["@"],
    ["a".repeat(31)],
    ["nom avec espace"],
    ["nom-tiret"],
    ["nom!"],
    ["café"],
    ["https://example.com/johndoe"],
    ["https://instagram.com/"],
    [null],
    [42],
    [undefined],
  ])("rejette %j", (input) => {
    const result = normalizeUsername(input);
    expect(result.ok).toBe(false);
  });
});
