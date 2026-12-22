"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { allergenLabels, destinations, dietLabels, type City, type Viewer } from "../commerce/preferences";

import { PersonalTokens } from "./personal-tokens";

type Account = {
  user: (Viewer & { viewKey: string; publicDemo?: boolean }) | null;
  expired: boolean;
  expire: () => void;
  city: City;
  changeCity: (city: City) => void;
  ready: boolean;
  open: () => void;
};

const AccountContext = createContext<Account | null>(null);

export function useAccount() {
  const state = useContext(AccountContext);
  if (!state) throw new Error("Missing account provider");
  return state;
}

type Mode = "login" | "signup" | "profile";
const titles = { login: "Sign in", signup: "Create account", profile: "Your profile" };

export function AccountProvider({ children }: { children: ReactNode }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [user, setUser] = useState<Account["user"]>(null);
  const [expired, setExpired] = useState(false);
  const [tokensOpen, setTokensOpen] = useState(false);
  const [guestCity, setGuestCity] = useState<City>("Bengaluru");
  const [ready, setReady] = useState(false);
  const [mode, setMode] = useState<Mode>("login");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  const expire = useCallback(() => {
    setExpired(true);
    setTokensOpen(false);
    setUser(null);
    setMode("login");
    setMessage("Your session changed. Please sign in again.");
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/auth/session", { cache: "no-store", signal: controller.signal })
      .then(async response => {
        if (!response.ok) throw new Error();
        const data = await response.json();
        if (!controller.signal.aborted) setUser(data.user);
      })
      .catch(() => {
        if (!controller.signal.aborted) expire();
      })
      .finally(() => { if (!controller.signal.aborted) setReady(true); });
    return () => controller.abort();
  }, [expire]);

  const profile = user?.profile;
  const city = profile?.city ?? guestCity;
  function open() {
    setMode(user ? "profile" : "login");
    setMessage("");
    dialog.current?.showModal();
  }

  async function send(action: Mode | "logout", payload: object) {
    setBusy(true);
    setMessage("");
    try {
      const response = await fetch(action === "profile" ? "/api/profile" : "/api/auth/" + action, {
        method: action === "profile" ? "PUT" : "POST",
        headers: {
          "Content-Type": "application/json",
          ...(user && { "X-Twiggy-View": user.viewKey })
        },
        body: JSON.stringify(payload)
      });
      const data = await response.json();
      if (!response.ok) {
        if (response.status === 401 && user) expire();
        setMessage(data.error.message);
        return;
      }
      setExpired(false);
      setUser(data.user);
      dialog.current?.close();
    } catch {
      setMessage("Could not reach Twiggy. Please retry.");
    } finally {
      setBusy(false);
    }
  }

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    const body = Object.fromEntries(fields);
    void send(mode, mode === "login" ? body : { ...body, allergens: fields.getAll("allergens") });
  }

  return (
    <AccountContext.Provider value={{ user, city, changeCity: setGuestCity, ready, open, expired, expire }}>
      {children}
      <dialog ref={dialog} className="account-dialog" aria-labelledby="account-title"
        onClose={() => {
          setTokensOpen(false);
          dialog.current?.querySelector("form")?.reset();
        }}>
        <div className="account-heading">
          <h2 id="account-title">{tokensOpen ? "Personal API tokens" : titles[mode]}</h2>
          <button type="button" aria-label="Close" onClick={() => dialog.current?.close()}>×</button>
        </div>
        {user?.publicDemo && <p role="note" className="mb-3 text-sm">
          Shared demo account. Use fictional details only. Other visitors can see changes and revoke tokens.
        </p>}
        <form hidden={tokensOpen} key={mode} onSubmit={save}>
          {mode === "signup" && <label>Name<input name="name" required maxLength={80} autoComplete="name" /></label>}
          {mode !== "profile" && <>
            <label>Email<input type="email" name="email" required maxLength={254} autoComplete="email" /></label>
            <label>Password<input name="password" type="password" required minLength={12} maxLength={128}
              autoComplete={mode === "login" ? "current-password" : "new-password"} /></label>
            {mode === "signup" && <small>Use at least 12 characters.</small>}
          </>}
          {mode !== "login" && <>
            <label>Delivery city<select name="city" defaultValue={city}>
              {Object.keys(destinations).map(c => <option key={c}>{c}</option>)}
            </select></label>
            <label>Delivery address<input name="deliveryAddress" required maxLength={300}
              autoComplete="street-address" defaultValue={profile?.deliveryAddress} /></label>
            <small>Demo delivery times use a central point in your city.</small>
            <label>Diet<select name="diet" required defaultValue={profile?.diet ?? ""}>
              <option disabled value="">Select your diet</option>
              {Object.entries(dietLabels).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
            </select></label>
            <label>Default budget (₹)<input name="budget" type="number" min="0" max="21474836.47" step="0.01"
              required defaultValue={profile ? profile.budgetPaise / 100 : 500} /></label>
            <fieldset><legend>Allergens to avoid</legend>
              <div className="account-tags">
                {Object.entries(allergenLabels).map(([tag, label]) =>
                  <label key={tag}><input type="checkbox" name="allergens" value={tag}
                    defaultChecked={profile?.allergens.some(t => t === tag)} /> {label}</label>)}
              </div>
            </fieldset>
          </>}
          {message && <p role="alert">{message}</p>}
          <button className="submit" disabled={busy}>{busy ? "Please wait…" : mode === "profile" ? "Save profile" : titles[mode]}</button>
          {mode === "profile" ? <>
            <button type="button" disabled={busy} onClick={() => setTokensOpen(true)}>Manage API tokens</button>
            <button type="button" disabled={busy} onClick={() => send("logout", {})}>Sign out</button>
          </> :
            <button type="button" disabled={busy} onClick={() => {
              setMode(mode === "login" ? "signup" : "login");
              setMessage("");
            }}>{mode === "login" ? "New to Twiggy? Create account" : "Already registered? Sign in"}</button>}
        </form>
        {tokensOpen && user && <PersonalTokens viewKey={user.viewKey} expire={expire}
          back={() => setTokensOpen(false)} />}
      </dialog>
    </AccountContext.Provider>
  );
}
