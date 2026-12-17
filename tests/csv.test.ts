import { describe, expect, it } from "vitest";
import { csvCell, toCsv } from "@/lib/csv";

describe("export CSV", () => {
  it("échappe guillemets, séparateurs et sauts de ligne", () => {
    expect(csvCell('dit "oui"; ok')).toBe('"dit ""oui""; ok"');
    expect(csvCell("ligne\nsuivante")).toBe('"ligne\nsuivante"');
  });

  it("neutralise les formules qui commencent par = + - @ ou une tabulation", () => {
    expect(csvCell('=HYPERLINK("x")')).toBe(`"'=HYPERLINK(""x"")"`);
    expect(csvCell("+1")).toBe("'+1");
    expect(csvCell("-2")).toBe("'-2");
    expect(csvCell("@hamza")).toBe("'@hamza");
  });

  it("valeurs vides en cellule vide, BOM et CRLF en tête/fin", () => {
    expect(csvCell(null)).toBe("");
    const csv = toCsv(["a", "b"], [[1, null]]);
    expect(csv).toBe("\uFEFFa;b\r\n1;\r\n");
  });
});
