import { describe, expect, it, vi } from "vitest";
import { readLoginEnv } from "@/lib/facebook-login";
import { buildLoginUrl, checkRequiredPermissions, REQUIRED_SCOPES } from "@/lib/oauth";
import { TEST_KEY_B64 } from "./helpers";

const baseEnv = {
  META_APP_ID: "2827226214346472",
  META_APP_SECRET: "SECRET-XYZ",
  META_GRAPH_VERSION: "v25.0",
  META_TOKEN_ENCRYPTION_KEY: TEST_KEY_B64,
} as unknown as NodeJS.ProcessEnv;

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

describe("readLoginEnv : mode de connexion", () => {
  it("garde le mode config par défaut et exige META_LOGIN_CONFIG_ID", () => {
    const result = readLoginEnv(baseEnv);
    expect(result).toEqual({ ok: false, missing: ["META_LOGIN_CONFIG_ID"] });
  });

  it("mode config : renvoie le configId", () => {
    const result = readLoginEnv({ ...baseEnv, META_LOGIN_MODE: "config", META_LOGIN_CONFIG_ID: "CFG-1" } as unknown as NodeJS.ProcessEnv);
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.value.login).toEqual({ mode: "config", configId: "CFG-1" });
  });

  it("mode scope : META_LOGIN_CONFIG_ID n'est pas requis", () => {
    const result = readLoginEnv({ ...baseEnv, META_LOGIN_MODE: "scope" } as unknown as NodeJS.ProcessEnv);
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.value.login).toEqual({ mode: "scope" });
  });

  it("mode inconnu : erreur de configuration", () => {
    const result = readLoginEnv({ ...baseEnv, META_LOGIN_MODE: "autre" } as unknown as NodeJS.ProcessEnv);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.missing[0]).toContain("META_LOGIN_MODE");
  });
});

describe("buildLoginUrl", () => {
  const common = {
    appId: "2827226214346472",
    appSecret: "SECRET-XYZ",
    graphVersion: "v25.0",
    redirectUri: "http://localhost:4000/api/auth/facebook/callback",
    state: "st-1",
  };

  it("mode config : config_id, sans scope ni auth_type", () => {
    const url = new URL(buildLoginUrl({ ...common, login: { mode: "config", configId: "CFG-1" } }));
    expect(url.searchParams.get("config_id")).toBe("CFG-1");
    expect(url.searchParams.has("scope")).toBe(false);
    expect(url.searchParams.has("auth_type")).toBe(false);
    expect(url.searchParams.get("state")).toBe("st-1");
  });

  it("mode scope : scope complet, auth_type=rerequest, sans config_id", () => {
    const raw = buildLoginUrl({ ...common, login: { mode: "scope" } });
    const url = new URL(raw);
    expect(url.searchParams.has("config_id")).toBe(false);
    expect(url.searchParams.get("auth_type")).toBe("rerequest");
    expect(url.searchParams.get("response_type")).toBe("code");
    expect(url.searchParams.get("scope")!.split(",")).toEqual([...REQUIRED_SCOPES]);
    expect(raw).not.toContain("SECRET-XYZ");
  });
});

describe("checkRequiredPermissions", () => {
  it("accorde si toutes les permissions sont granted", async () => {
    const data = REQUIRED_SCOPES.map((permission) => ({ permission, status: "granted" }));
    const fetchMock = vi.fn<(url: string) => Promise<Response>>(async () => jsonResponse({ data }));
    const result = await checkRequiredPermissions("USER-TOKEN", "v25.0", "SECRET-XYZ", REQUIRED_SCOPES, fetchMock);
    expect(result).toEqual({ kind: "granted" });
    expect(String(fetchMock.mock.calls[0][0])).toContain("/me/permissions");
  });

  it("liste les permissions declined, absentes ou revoked", async () => {
    const fetchMock = vi.fn<(url: string) => Promise<Response>>(async () =>
      jsonResponse({
        data: [
          { permission: "instagram_basic", status: "granted" },
          { permission: "pages_show_list", status: "declined" },
          { permission: "pages_read_user_content", status: "revoked" },
        ],
      }),
    );
    const result = await checkRequiredPermissions("USER-TOKEN", "v25.0", "SECRET-XYZ", REQUIRED_SCOPES, fetchMock);
    expect(result.kind).toBe("missing");
    if (result.kind === "missing") {
      expect(result.missing).toEqual([
        "instagram_creator_marketplace_messaging",
        "instagram_creator_marketplace_discovery",
        "pages_show_list",
        "pages_read_user_content",
        "pages_manage_metadata",
        "business_management",
      ]);
    }
  });

  it("renvoie une erreur propre sans exposer le token ni le secret", async () => {
    const fetchMock = vi.fn<(url: string) => Promise<Response>>(async () => jsonResponse({ error: { message: "bad USER-TOKEN SECRET-XYZ" } }, 400));
    const result = await checkRequiredPermissions("USER-TOKEN", "v25.0", "SECRET-XYZ", REQUIRED_SCOPES, fetchMock);
    expect(result.kind).toBe("error");
    expect(JSON.stringify(result)).not.toContain("USER-TOKEN");
    expect(JSON.stringify(result)).not.toContain("SECRET-XYZ");
  });
});
