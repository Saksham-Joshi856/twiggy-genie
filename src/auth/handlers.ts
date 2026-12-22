import { digest, hashPassword, issue, matchesPassword } from "./credentials.ts";
import { parsePreferences, type Viewer } from "../commerce/preferences.ts";
import type { AccountStore, Identity } from "./store.ts";

const cookieName = "twiggy_session";
const profileFields = ["city", "diet", "allergens", "budget", "deliveryAddress"];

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

// undefined means a guest. A presented but invalid credential must never become a guest search.
export async function authenticate(request: Request, store: AccountStore): Promise<Identity | null | undefined> {
  const auth = request.headers.get("authorization");
  if (auth !== null) {
    const token = /^Bearer (eval_[\w-]{43})$/i.exec(auth)?.[1];
    return token ? store.resolve(digest(token), true) : null;
  }
  const token = webToken(request);
  if (token === undefined) return undefined;
  return /^web_[\w-]{43}$/.test(token) ? store.resolve(digest(token), false) : null;
}

function signedIn(request: Request, viewer: Viewer, session: ReturnType<typeof issue>) {
  return json({ user: { name: viewer.name, profile: viewer.profile } }, 200,
    cookie(request, session.token, session.seconds));
}

async function bodyOf(request: Request, allowed: string[]) {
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

const invalidProfile = "Check the city, diet, declared allergens, address and rupee budget.";
const retry = "Too many attempts. Try again in a minute.";

export async function handleAccount(request: Request, action: string, store: AccountStore) {
  try {
    if (action === "eval") {
      const body = await bodyOf(request, ["city", "diet", "allergens", "budget"]);
      const profile = body && typeof body.budget === "number" && parsePreferences(body, true);
      if (!profile) return error(400, invalidProfile);
      if (tooMany("eval", 180)) return error(429, retry);
      const session = issue(true);
      await store.evaluate(profile, session.row);
      return json({ token: session.token });
    }

    if (action === "session") {
      const user = await authenticate(request, store);
      if (!user) return json({ user: null }, 200, user === null && !request.headers.has("authorization")
        ? cookie(request, "", 0) : undefined);
      return json({ user: { name: user.name, profile: user.profile } });
    }

    // Only our browser UI can mutate an account. Evaluation tokens cannot edit profiles.
    // Next may reconstruct request.url with an internal listen address.
    // Compare the browser Origin to the original HTTP Host, including its port.
    const url = new URL(request.url);
    const host = request.headers.get("host") ?? url.host;
    if (request.headers.get("origin") !== url.protocol + "//" + host.toLowerCase() ||
        request.headers.has("authorization")) return error(403, "Use the account page.");

    if (action === "logout") {
      const token = webToken(request);
      if (token) await store.revoke(digest(token));
      return json({ user: null }, 200, cookie(request, "", 0));
    }
    if (action === "profile") {
      const user = await authenticate(request, store);
      if (!user) return error(401, "Sign in again.");
      const body = await bodyOf(request, profileFields);
      const profile = body && parsePreferences(body);
      if (!profile) return error(400, invalidProfile);
      await store.update(user.id, profile);
      return json({ user: { name: user.name, profile } });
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
    const session = issue(false);
    if (action === "signup") {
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
    const valid = await matchesPassword(password, user?.passwordHash);
    if (!user || !valid) return error(401, "Incorrect email or password.");
    await store.addSession(user.id, session.row);
    return signedIn(request, user, session);
  } catch {
    return error(503, "Account service unavailable. Please retry.");
  }
}
