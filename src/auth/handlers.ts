import { isDemoAccount, isDemoEmail } from "./demo.ts";
import { digest, hashPassword, issue, verifyPassword } from "./credentials.ts";
import { parsePreferences, type Viewer } from "../commerce/preferences.ts";
import type { AccountStore, Identity } from "./store.ts";

const cookieName = "twiggy_session";
const profileFields = ["city", "diet", "allergens", "budget", "deliveryAddress", "maxDeliveryMinutes"];

function json(data: unknown, status = 200, cookie?: string) {
  const headers = new Headers({ "Cache-Control": "private, no-store" });
  if (cookie) headers.set("Set-Cookie", cookie);
  return Response.json(data, { status, headers });
}

function error(status: number, message: string) {
  return json({ error: { message } }, status);
}

function cookie(request: Request, value: string, seconds: number) {
  const secure = new URL(request.url).protocol === "https:" || process.env.NODE_ENV === "production";
  return cookieName + "=" + value + "; Path=/; HttpOnly; SameSite=Lax; Max-Age=" + seconds + (secure ? "; Secure" : "");
}

function webToken(request: Request) {
  return request.headers.get("cookie")?.split(";").map(v => v.trim())
    .find(v => v.startsWith(cookieName + "="))?.slice(cookieName.length + 1);
}

// The page echoes this marker to detect a missing or replaced cookie between tabs.
// It grants no access and is distinct from the database lookup digest.
function viewKey(token: string) {
  return digest("twiggy-view:" + token).slice(0, 32);
}

// Only a request with no credential and no signed-in view can be a guest.
export async function authenticate(request: Request, store: AccountStore): Promise<Identity | null | undefined> {
  const auth = request.headers.get("authorization");
  const view = request.headers.get("x-twiggy-view");
  if (auth !== null) {
    const token = /^Bearer ((?:eval|pat)_[\w-]{43})$/i.exec(auth)?.[1];
    if (!token || view !== null) return null;
    return store.resolve(digest(token), token.startsWith("eval_") ? "EVALUATION" : "PERSONAL");
  }
  const token = webToken(request);
  if (token === undefined) return view === null ? undefined : null;
  if (!/^web_[\w-]{43}$/.test(token) || (view !== null && view !== viewKey(token))) return null;
  return store.resolve(digest(token), "WEB");
}

export async function requireUser(request: Request, store: AccountStore): Promise<Identity | Response> {
  const user = await authenticate(request, store);
  if (user) return user;
  const response = json({ error: { code: "INVALID_SESSION", message: "Please sign in again." } }, 401);
  response.headers.set("WWW-Authenticate", "Bearer");
  return response;
}

function publicViewer(viewer: Viewer & { id?: string }, token?: string) {
  return {
    name: viewer.name, profile: viewer.profile, viewKey: token && viewKey(token),
    ...(viewer.id && isDemoAccount(viewer.id) && { publicDemo: true })
  };
}

function signedIn(request: Request, viewer: Viewer, session: ReturnType<typeof issue>) {
  return json({ user: publicViewer(viewer, session.token) }, 200,
    cookie(request, session.token, session.seconds));
}

export function sameOrigin(request: Request) {
  // Next may reconstruct the URL with the internal listener instead of the public Host.
  const url = new URL(request.url);
  const host = request.headers.get("host") ?? url.host;
  return request.headers.get("origin") === url.protocol + "//" + host.toLowerCase();
}

export async function bodyOf(request: Request, allowed: string[]) {
  if (request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json") return null;
  if (Number(request.headers.get("content-length")) > 8192) return null;
  const raw = await request.text();
  if (raw.length > 8192) return null;
  try {
    const body: unknown = JSON.parse(raw);
    if (!body || typeof body !== "object" || Array.isArray(body) ||
        Object.keys(body).some(k => !allowed.includes(k))) return null;
    return body as Record<string, unknown>;
  } catch {
    return null;
  }
}

// A small per-process backstop. Apply a shared edge limit before public rollout.
const attempts = new Map<string, { until: number; count: number }>();
function tooMany(key: string, limit: number) {
  const now = Date.now();
  const entry = attempts.get(key);
  if (entry && entry.until > now) return ++entry.count > limit;
  if (attempts.size >= 2000) {
    for (const [id, value] of attempts) if (value.until <= now) attempts.delete(id);
    if (attempts.size >= 2000) return true;
  }
  attempts.set(key, { until: now + 60000, count: 1 });
  return false;
}

const invalidProfile = "Check the city, diet, allergens, address, rupee budget and delivery time.";
const retry = "Too many attempts. Try again in a minute.";

export async function handleAccount(request: Request, action: string, store: AccountStore) {
  try {
    if (action === "eval") {
      const body = await bodyOf(request, ["city", "diet", "allergens", "budget"]);
      const profile = body && typeof body.budget === "number" && parsePreferences(body, true);
      if (!profile) return error(400, invalidProfile);
      if (tooMany("eval", 180)) return error(429, retry);
      const session = issue("EVALUATION");
      await store.evaluate(profile, session.row);
      return json({ token: session.token });
    }

    if (action === "session") {
      const user = await authenticate(request, store);
      if (!user) return json({ user: null }, 200, user === null && !request.headers.has("authorization")
        ? cookie(request, "", 0) : undefined);
      const token = request.headers.has("authorization") ? undefined : webToken(request);
      return json({ user: publicViewer(user, token) });
    }

    if (action === "readProfile") {
      const user = await requireUser(request, store);
      if (user instanceof Response) return user;
      if (new URL(request.url).search) return error(400, "Profile requests take no parameters.");
      return json({ profile: user.profile });
    }

    if (action === "listTokens") {
      if (request.headers.has("authorization")) return error(403, "Use the account page.");
      const user = await requireUser(request, store);
      if (user instanceof Response) return user;
      return json({ tokens: await store.listPersonal(user.id) });
    }

    // Only our browser UI can mutate an account. Evaluation tokens cannot edit profiles.
    if (!sameOrigin(request) || request.headers.has("authorization")) return error(403, "Use the account page.");

    if (action === "logout") {
      const token = webToken(request);
      const view = request.headers.get("x-twiggy-view");
      if (view !== null && (!token || viewKey(token) !== view)) return error(401, "Sign in again.");
      if (token) await store.revokeWeb(digest(token));
      return json({ user: null }, 200, cookie(request, "", 0));
    }
    if (action === "createToken" || action === "revokeToken" || action === "profile") {
      const user = await requireUser(request, store);
      if (user instanceof Response) return user;
      if (action === "createToken") {
        const body = await bodyOf(request, ["label"]);
        const label = typeof body?.label === "string" ? body.label.trim() : "";
        if (!label || label.length > 40) return error(400, "Enter a label of 1 to 40 characters.");
        if (tooMany("issue:" + user.id, 10)) return error(429, retry);
        const personal = issue("PERSONAL");
        const info = await store.createPersonal(user.id, personal.row, label);
        return json({ token: personal.token, info }, 201);
      }
      if (action === "revokeToken") {
        const body = await bodyOf(request, ["id"]);
        if (typeof body?.id !== "string" ||
            !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(body.id)) {
          return error(400, "Invalid token ID.");
        }
        if (!await store.revokePersonal(user.id, body.id)) return error(404, "Token unavailable.");
        return json({ revoked: true });
      }
      if (new URL(request.url).search) return error(400, "Profile requests take no parameters.");
      const body = await bodyOf(request, profileFields);
      // Older forms omit the delivery field. Keep the saved limit in that case.
      const profile = body && parsePreferences({ maxDeliveryMinutes: user.profile.maxDeliveryMinutes, ...body });
      if (!profile) return error(400, invalidProfile);
      await store.update(user.id, profile);
      return json({ user: publicViewer({ ...user, profile }, webToken(request)) });
    }
    if (action !== "signup" && action !== "login") return error(404, "Unknown action.");
    const fields = action === "signup" ? ["name", "email", "password", ...profileFields] : ["email", "password"];
    const body = await bodyOf(request, fields);
    if (!body || typeof body.email !== "string" || typeof body.password !== "string") {
      return error(400, "Enter your email and password.");
    }
    const email = body.email.trim().toLowerCase();
    const password = body.password;
    if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return error(400, "Check your email.");
    if (password.length < 12 || password.length > 128) return error(400, "Use 12 to 128 characters for your password.");
    if (tooMany("account:" + email, 10) || tooMany("web", 100)) return error(429, retry);
    const session = issue("WEB");
    if (action === "signup") {
      if (isDemoEmail(email)) return error(409, "This email is reserved for a demo account.");
      const profile = parsePreferences(body);
      const name = typeof body.name === "string" ? body.name.trim() : "";
      if (!profile) return error(400, invalidProfile);
      if (!name || name.length > 80) return error(400, "Enter your name.");
      const created = await store.register({
        name, email, profile, passwordHash: await hashPassword(password)
      }, session.row);
      if (!created) return error(409, "Could not register. Try signing in.");
      return signedIn(request, { name, profile }, session);
    }
    const user = await store.login(email);
    const verified = await verifyPassword(password, user?.passwordHash);
    if (!verified || !user?.passwordHash) return error(401, "Incorrect email or password.");
    const upgrade = verified === "legacy" ? await hashPassword(password) : undefined;
    if (!await store.finishLogin(user.id, user.passwordHash, session.row, upgrade)) {
      return error(409, "Your account changed. Please sign in again.");
    }
    return signedIn(request, user, session);
  } catch {
    return error(503, "Account service unavailable. Please retry.");
  }
}
