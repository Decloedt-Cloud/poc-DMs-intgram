import { randomUUID } from "node:crypto";
import { encryptSecret } from "@/lib/crypto";
import { getStore } from "@/lib/db";
import {
  clearStateCookie,
  readCookie,
  readLoginEnv,
  redirectHome,
  safeEqual,
  STATE_COOKIE,
} from "@/lib/facebook-login";
import {
  checkRequiredPermissions,
  exchangeCodeForLongLivedToken,
  listManagedPages,
} from "@/lib/oauth";

/**
 * Callback Facebook Login. Vérifie le state, échange le code côté serveur,
 * liste les Pages, puis stocke la liste chiffrée en attente de choix.
 * Aucun token n'est mis dans l'URL ni renvoyé au navigateur.
 */
export async function GET(request: Request): Promise<Response> {
  const url = new URL(request.url);
  const origin = url.origin;
  const clear = clearStateCookie();

  const env = readLoginEnv(process.env);
  if (!env.ok) {
    return redirectHome(origin, "?connect_error=config", clear);
  }

  const state = url.searchParams.get("state") ?? "";
  const cookieState = readCookie(request.headers.get("cookie"), STATE_COOKIE) ?? "";
  if (state === "" || cookieState === "" || !safeEqual(state, cookieState)) {
    return redirectHome(origin, "?connect_error=state", clear);
  }

  if (url.searchParams.has("error")) {
    return redirectHome(origin, "?connect_error=denied", clear);
  }

  const code = url.searchParams.get("code");
  if (!code) {
    return redirectHome(origin, "?connect_error=no_code", clear);
  }

  const redirectUri = `${origin}/api/auth/facebook/callback`;
  const token = await exchangeCodeForLongLivedToken({
    appId: env.value.appId,
    appSecret: env.value.appSecret,
    graphVersion: env.value.graphVersion,
    code,
    redirectUri,
  });
  if (!token.ok) {
    return redirectHome(origin, "?connect_error=exchange", clear);
  }

  // Mode scope : toutes les permissions exigées doivent être accordées, sinon rien n'est enregistré.
  if (env.value.login.mode === "scope") {
    const perms = await checkRequiredPermissions(token.value, env.value.graphVersion, env.value.appSecret);
    if (perms.kind === "error") {
      return redirectHome(origin, "?connect_error=exchange", clear);
    }
    if (perms.kind === "missing") {
      const list = encodeURIComponent(perms.missing.join(","));
      return redirectHome(origin, `?connect_error=permissions&missing=${list}`, clear);
    }
  }

  // Nouveaux tokens de Page. Le choix de la Page remplacera le compte connecté (select).
  const pages = await listManagedPages(
    token.value,
    env.value.graphVersion,
    env.value.appSecret,
  );
  if (!pages.ok) {
    return redirectHome(origin, "?connect_error=exchange", clear);
  }
  if (pages.value.length === 0) {
    return redirectHome(origin, "?connect_error=no_pages", clear);
  }

  const pendingId = randomUUID();
  const now = new Date().toISOString();
  getStore().savePending(
    pendingId,
    encryptSecret(JSON.stringify(pages.value), env.value.encryptionKey),
    now,
  );

  return redirectHome(origin, `?pending=${pendingId}`, clear);
}
