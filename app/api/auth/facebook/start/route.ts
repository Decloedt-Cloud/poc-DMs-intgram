import { randomBytes } from "node:crypto";
import { buildLoginUrl } from "@/lib/oauth";
import { readLoginEnv, redirectHome, stateCookie } from "@/lib/facebook-login";

/**
 * Démarre Facebook Login for Business : génère un state aléatoire, le place
 * dans un cookie HttpOnly, puis redirige vers la boîte de connexion Meta.
 */
export async function GET(request: Request): Promise<Response> {
  const origin = new URL(request.url).origin;
  const env = readLoginEnv(process.env);
  if (!env.ok) {
    return redirectHome(origin, `?connect_error=config&missing=${encodeURIComponent(env.missing.join(","))}`);
  }

  const state = randomBytes(24).toString("hex");
  const url = buildLoginUrl({
    appId: env.value.appId,
    appSecret: env.value.appSecret,
    graphVersion: env.value.graphVersion,
    login: env.value.login,
    redirectUri: `${origin}/api/auth/facebook/callback`,
    state,
  });

  return new Response(null, {
    status: 302,
    headers: { Location: url, "Set-Cookie": stateCookie(state), "Cache-Control": "no-store" },
  });
}
